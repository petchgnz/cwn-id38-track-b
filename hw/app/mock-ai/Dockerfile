FROM python:3.12-slim

WORKDIR /app

COPY server.py /app/server.py

ENV PORT=8000 \
    INSTANCE_NAME=mock-ai \
    AI_API_KEY=mock-key \
    MOCK_DELAY_MS=200 \
    STUDENT_TAG=hw-38b-efupa7 \
    PYTHONUNBUFFERED=1

EXPOSE 8000

CMD ["python", "/app/server.py"]
