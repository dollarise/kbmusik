# KBMusik LIVE Streamer

Isolated Railway service for YouTube LIVE media transport only. It does not render, store, or publish ordinary videos.

## Runtime

- Python 3.12 + FastAPI
- FFmpeg installed in the container
- One stream process per service instance
- Video is read from an HTTPS URL and looped; no media is persisted locally
- RTMP output is restricted to YouTube ingest hosts

## Required Railway variable

- `LIVE_CONTROL_TOKEN`: long random bearer token used by the KBMusik control plane.
- `PORT`: provided by Railway.

## Endpoints

- `GET /health` public health check
- `GET /status` bearer-authenticated stream status
- `POST /start` bearer-authenticated start or schedule request
- `POST /stop` bearer-authenticated stop/cancel request

The control plane must obtain the YouTube RTMP ingest URL and stream key through the user's authorized YouTube LIVE API connection. Never expose the stream key in browser code or logs.

This service is an initial transport engine. Durable schedules, automatic YouTube broadcast creation/binding, restart recovery, and end-to-end tests must be completed before production LIVE use.
