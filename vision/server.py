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
from ultralytics import YOLO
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


def segment(model, raw):
    key = hashlib.sha256(raw).digest()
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

        result = model.predict(bgr, device="cpu", imgsz=640, conf=0.35, iou=0.5,
                               max_det=30, retina_masks=True, verbose=False)[0]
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
async def analyze(request: Request):
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > MAX_BYTES:
            raise HTTPException(413, "File exceeds 25 MB")
        raw.extend(chunk)
    return await run_in_threadpool(segment, app.state.model, raw)
