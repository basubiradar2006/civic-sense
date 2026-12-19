FROM python:3.12-slim
WORKDIR /service
ENV POTHOLE_WEIGHTS=/service/best.pt PYTHONDONTWRITEBYTECODE=1 YOLO_CONFIG_DIR=/tmp/yolo
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 && rm -rf /var/lib/apt/lists/*
COPY requirements.txt weights.py ./
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.10.0 torchvision==0.25.0 && pip install --no-cache-dir -r requirements.txt && python weights.py
COPY server.py ./
USER 65534
CMD ["python","-m","uvicorn","server:app","--host","0.0.0.0","--port","8091","--limit-concurrency","8","--no-access-log"]
