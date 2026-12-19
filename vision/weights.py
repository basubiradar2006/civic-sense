"""Only load the pinned publisher checkpoint. PyTorch checkpoints can contain executable code."""
import hashlib
import os
from pathlib import Path
from urllib.request import urlopen

URL = "https://huggingface.co/keremberke/yolov8s-pothole-segmentation/resolve/main/best.pt"
SHA = "0e508c055ce9b1df031207d6fb0b952073a73812d605d8fd60035dc69ac13630"
PATH = Path(os.getenv("POTHOLE_WEIGHTS", Path(__file__).resolve().parents[1] / ".local-data/yolo/best.pt"))


def verify(path=PATH):
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != SHA:
            raise ValueError("Unexpected YOLO weights. Refusing to load.")


if __name__ == "__main__":
    if not PATH.exists():
        PATH.parent.mkdir(parents=True, exist_ok=True)
        tmp = PATH.with_suffix(".part")
        with urlopen(URL, timeout=90) as response:
            tmp.write_bytes(response.read(24_000_000))
        verify(tmp)
        tmp.replace(PATH)
    verify()
    print("Verified", PATH)
