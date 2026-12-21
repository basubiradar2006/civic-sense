"""Private CPU inference. Only polygon coordinates and confidence leave this process."""
import os
os.environ["YOLO_AUTOINSTALL"] = "false"
os.environ["YOLO_OFFLINE"] = "true"

import hashlib
import io
import threading
from collections import OrderedDict
from contextlib import asynccontextmanager

import cv2
import numpy as np
import torch
from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from PIL import Image, ImageOps, UnidentifiedImageError
from PIL.Image import open as open_photo
from ultralytics import YOLO, SAM
from weights import PATH, SHA, verify

MAX_BYTES = 25 * 1024 * 1024
MODEL = "YOLOv8s pothole / " + SHA[:8]
lock = threading.Lock()
cache = OrderedDict()


@asynccontextmanager
async def lifespan(app):
    verify()
    torch.set_num_threads(min(4, os.cpu_count() or 1))
    app.state.model = YOLO(str(PATH), task="segment")
    if app.state.model.names != {0: "pothole"}:
        raise RuntimeError("Expected a single pothole class")
    yield


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.get("/health")
def health():
    return {"model": MODEL}


def guided(bgr, width, height, prompts):
    path = PATH.with_name("mobile_sam.pt")
    if not hasattr(app.state, "sam"):
        if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != "6dbb90523a35330fedd7f1d3dfc66f995213d81b29a5ca8108dbcdd4e37d6c2f":
            raise HTTPException(503, "MobileSAM weights missing or invalid")
        app.state.sam = SAM(str(path))
    try:
        points = [list(map(float, p.split(","))) for p in prompts.split(";")]
        if not 1 <= len(points) <= 12 or any(len(p) != 2 or not all(0 <= v <= 1 for v in p) for p in points):
            raise ValueError()
    except ValueError:
        raise HTTPException(422, "Choose points inside the image")
    h, w = bgr.shape[:2]
    clicks = [[x*(w-1), y*(h-1)] for x,y in points]
    model = app.state.sam
    try:
        result = model.predict(bgr, device="cpu", points=[clicks], labels=[[1]*len(points)], verbose=False)[0]
    finally:
        model.predictor = None
    detections = []
    if result.masks is not None:
        contours, _ = cv2.findContours(result.masks.data[0].cpu().numpy().astype(np.uint8),
                                       cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        # Keep a single connected region containing the first click. Never bridge gaps.
        for contour in contours:
            if cv2.pointPolygonTest(contour, tuple(clicks[0]), False) < 0:
                continue
            poly = cv2.approxPolyDP(contour, 1.2, True).reshape(-1,2)
            poly = (poly * [width/w, height/h]).astype(np.float32)
            area = cv2.contourArea(poly)
            if area >= 1:
                detections.append(dict(polygon=poly.tolist(), areaPx=round(area),
                                       fraction=area/(width*height), confidence=None))
            break
    return dict(model="MobileSAM", width=width, height=height, detections=detections)


def segment(model, raw, prompts=""):
    key = hashlib.sha256(raw).digest(), prompts
    with lock:
        if key in cache:
            cache.move_to_end(key)
            return cache[key]
        try:
            with open_photo(io.BytesIO(raw), formats=["JPEG", "PNG", "WEBP"]) as source:
                if source.width * source.height > 40_000_000:
                    raise HTTPException(422, "Image exceeds 40 MP")
                image = ImageOps.exif_transpose(source)
                width, height = image.size
                image.thumbnail((1280, 1280))
                bgr = np.ascontiguousarray(np.asarray(image.convert("RGB"))[:, :, ::-1])
        except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError) as exc:
            raise HTTPException(422, "Choose a readable JPEG, PNG or WebP photo") from exc

        if prompts:
            return guided(bgr, width, height, prompts)
        # Retry missed instances at higher resolution without lowering the confidence cutoff.
        for resolution in (640, 960):
            result = model.predict(bgr, device="cpu", imgsz=resolution, conf=0.35, iou=0.5,
                                   max_det=30, retina_masks=True, verbose=False)[0]
            if result.masks is not None:
                break
        detections = []
        if result.masks is not None:
            for polygon, score in zip(result.masks.xy, result.boxes.conf.tolist()):
                outline = cv2.approxPolyDP(polygon, 1.2, True).reshape(-1, 2)
                if len(outline) < 3:
                    continue
                outline = outline * [width / image.width, height / image.height]
                outline = np.clip(outline, [0, 0], [width, height]).astype(np.float32)
                area = cv2.contourArea(outline)
                if area < 1:
                    continue
                detections.append({"confidence": round(score, 4), "polygon": outline.round(2).tolist(),
                                   "areaPx": round(area), "fraction": round(area / (width * height), 5)})
        # Ultralytics retains the most recent batch in its predictor.
        model.predictor = None
        response = {"model": MODEL, "width": width, "height": height,
                    "detections": sorted(detections, key=lambda d: -d["areaPx"])}
        cache[key] = response
        if len(cache) > 128:
            cache.popitem(last=False)
        return response


@app.post("/segment")
async def analyze(request: Request, points: str = ""):
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > MAX_BYTES:
            raise HTTPException(413, "File exceeds 25 MB")
        raw.extend(chunk)
    return await run_in_threadpool(segment, app.state.model, raw, points)
