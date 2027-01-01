FROM python:3.12-slim
RUN pip install --no-cache-dir --disable-pip-version-check pywebpush==2.0.3 requests==2.32.5 tzdata==2025.2
COPY push.py /push.py
CMD ["python", "-u", "/push.py"]
