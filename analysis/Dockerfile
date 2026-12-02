# 텍스트 마이닝 분석 서버 (Railway, Render, Fly.io, Cloud Run 등)
FROM python:3.12-slim

WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY *.py ./
# Kiwi 모델을 미리 불러 첫 요청 지연을 줄인다
RUN python -c "from kiwipiepy import Kiwi; Kiwi()"

EXPOSE 8000
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000}"]
