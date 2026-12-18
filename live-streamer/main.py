import asyncio
import json
import os
import secrets
import subprocess
import urllib.request
from datetime import datetime, timezone
from typing import Optional
from urllib.parse import urlparse

from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field, HttpUrl

app = FastAPI(title="KBMusik LIVE Streamer", version="0.3.0")
CONTROL_TOKEN = os.environ.get("LIVE_CONTROL_TOKEN", "")
CONTROL_URL = os.environ.get(
    "LIVE_CONTROL_URL",
    "https://ebaicpkefdmkuzdmafib.supabase.co/functions/v1/youtube-live",
)
process: Optional[subprocess.Popen] = None
scheduled_task: Optional[asyncio.Task] = None
state = {"status": "idle", "scheduled_at": None, "started_at": None, "session_id": None, "last_error": None}


class StartRequest(BaseModel):
    video_url: HttpUrl
    video_headers: dict[str, str] = Field(default_factory=dict)
    rtmp_url: str = Field(min_length=10, max_length=500)
    stream_key: str = Field(min_length=5, max_length=300)
    scheduled_at: Optional[datetime] = None


def authorize(token: Optional[str]):
    if not CONTROL_TOKEN:
        raise HTTPException(503, "LIVE_CONTROL_TOKEN belum dikonfigurasi.")
    if not token or not secrets.compare_digest(token, CONTROL_TOKEN):
        raise HTTPException(401, "Unauthorized")


def validate_rtmp(value: str):
    parsed = urlparse(value)
    if parsed.scheme not in ("rtmp", "rtmps") or not parsed.hostname:
        raise HTTPException(400, "RTMP endpoint tidak valid.")
    if parsed.hostname not in ("a.rtmp.youtube.com", "b.rtmp.youtube.com", "x.rtmp.youtube.com"):
        raise HTTPException(400, "Endpoint streaming bukan endpoint YouTube yang diizinkan.")


def validate_video_headers(headers: dict[str, str]):
    if set(headers) - {"Authorization"}:
        raise HTTPException(400, "Header sumber video tidak diizinkan.")
    authorization = headers.get("Authorization", "")
    if authorization and (not authorization.startswith("Bearer ") or len(authorization) > 8192):
        raise HTTPException(400, "Header otorisasi sumber video tidak valid.")


def post_control(payload: dict):
    if not CONTROL_TOKEN:
        raise RuntimeError("LIVE_CONTROL_TOKEN belum dikonfigurasi.")
    request = urllib.request.Request(
        CONTROL_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": "Bearer " + CONTROL_TOKEN,
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=25) as response:
        return json.loads(response.read().decode("utf-8"))


def stop_process():
    global process
    if process and process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=15)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=5)
    process = None


def probe_video(video_url: str, video_headers: dict[str, str]) -> tuple[float, bool]:
    command = ["ffprobe", "-v", "error"]
    if video_headers.get("Authorization"):
        command.extend(["-headers", "Authorization: " + video_headers["Authorization"] + "\r\n"])
    command.extend(["-show_entries", "format=duration:stream=codec_type", "-of", "json", video_url])
    result = subprocess.run(command, capture_output=True, text=True, timeout=90, check=True)
    metadata = json.loads(result.stdout)
    duration = float(metadata.get("format", {}).get("duration") or 0)
    if duration <= 0:
        raise RuntimeError("Durasi video sumber tidak dapat dibaca.")
    has_audio = any(stream.get("codec_type") == "audio" for stream in metadata.get("streams", []))
    return duration, has_audio


def launch_stream(video_url: str, video_headers: dict[str, str], rtmp_url: str, stream_key: str):
    global process
    validate_rtmp(rtmp_url)
    validate_video_headers(video_headers)
    duration, has_audio = probe_video(video_url, video_headers)
    output = rtmp_url.rstrip("/") + "/" + stream_key
    command = ["ffmpeg", "-hide_banner", "-nostdin", "-loglevel", "error", "-re"]
    if video_headers.get("Authorization"):
        command.extend(["-headers", "Authorization: " + video_headers["Authorization"] + "\r\n"])
    command.extend(["-i", video_url])
    if not has_audio:
        command.extend(["-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100"])
        audio_input = "1:a"
    else:
        audio_input = "0:a"
    command.extend([
        "-filter_complex",
        f"[0:v:0]tpad=stop_mode=clone:stop_duration=60[v];"
        f"[{audio_input}]apad=pad_dur=60[a]",
        "-map", "[v]", "-map", "[a]", "-t", str(duration + 60),
        "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
        "-b:v", "4500k", "-maxrate", "4500k", "-bufsize", "9000k",
        "-g", "60", "-c:a", "aac", "-b:a", "192k", "-ar", "44100",
        "-f", "flv", output,
    ])
    process = subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    state.update({"status": "live", "started_at": datetime.now(timezone.utc).isoformat(), "last_error": None})

async def poll_scheduled_sessions():
    while True:
        try:
            running = process is not None and process.poll() is None
            if CONTROL_TOKEN and not running:
                result = await asyncio.to_thread(post_control, {"action": "claim_due"})
                for item in result.get("sessions", []):
                    request = StartRequest(
                        video_url=item["video_url"],
                        video_headers=item.get("video_headers", {}),
                        rtmp_url=item["rtmp_url"],
                        stream_key=item["stream_key"],
                    )
                    launch_stream(str(request.video_url), request.video_headers, request.rtmp_url, request.stream_key)
                    state.update({"session_id": item["session_id"], "scheduled_at": None})
                    await asyncio.to_thread(post_control, {"action": "mark_live", "session_id": item["session_id"]})
                    break
        except Exception as error:
            state.update({"last_error": str(error)[:300]})
        await asyncio.sleep(10)


async def monitor_stream_process():
    global process
    while True:
        if process is not None and process.poll() is not None:
            exit_code = process.returncode
            session_id = state.get("session_id")
            process = None
            completed = exit_code == 0
            state.update({
                "status": "ended" if completed else "failed",
                "last_error": None if completed else "Proses FFmpeg berhenti sebelum durasi selesai.",
                "session_id": None,
            })
            if session_id and CONTROL_TOKEN:
                try:
                    action = "mark_ended" if completed else "mark_failed"
                    await asyncio.to_thread(post_control, {
                        "action": action,
                        "session_id": session_id,
                        "error": "Proses FFmpeg berhenti sebelum durasi selesai." if not completed else "",
                    })
                except Exception:
                    pass
        await asyncio.sleep(2)

@app.on_event("startup")
async def startup_tasks():
    asyncio.create_task(poll_scheduled_sessions())
    asyncio.create_task(monitor_stream_process())


@app.get("/health")
def health():
    return {
        "ok": True,
        "service": "kbmusik-live-streamer",
        "status": state["status"],
        "control_ready": bool(CONTROL_TOKEN),
    }


@app.get("/status")
def get_status(authorization: Optional[str] = Header(default=None)):
    authorize(authorization.removeprefix("Bearer ") if authorization else None)
    running = process is not None and process.poll() is None
    if state["status"] == "live" and not running:
        state["status"] = "failed"
        state["last_error"] = "Proses FFmpeg berhenti."
    return {**state, "process_running": running}


@app.post("/start")
async def start(request: StartRequest, authorization: Optional[str] = Header(default=None)):
    global scheduled_task
    authorize(authorization.removeprefix("Bearer ") if authorization else None)
    validate_rtmp(request.rtmp_url)
    validate_video_headers(request.video_headers)
    if request.video_url.scheme != "https":
        raise HTTPException(400, "Sumber video harus menggunakan HTTPS.")
    if process is not None and process.poll() is None:
        raise HTTPException(409, "Siaran sedang berjalan.")
    if scheduled_task and not scheduled_task.done():
        raise HTTPException(409, "Siaran sudah dijadwalkan.")
    state.update({"status": "starting", "scheduled_at": request.scheduled_at.isoformat() if request.scheduled_at else None, "last_error": None})
    scheduled_task = asyncio.create_task(wait_and_launch(request))
    scheduled = request.scheduled_at
    if scheduled and scheduled.tzinfo is None:
        scheduled = scheduled.replace(tzinfo=timezone.utc)
    return {"accepted": True, "status": "scheduled" if scheduled and scheduled > datetime.now(timezone.utc) else "starting"}


async def wait_and_launch(request: StartRequest):
    try:
        delay = 0
        if request.scheduled_at:
            scheduled = request.scheduled_at
            if scheduled.tzinfo is None:
                scheduled = scheduled.replace(tzinfo=timezone.utc)
            delay = max(0, (scheduled - datetime.now(timezone.utc)).total_seconds())
        if delay:
            state["status"] = "scheduled"
            await asyncio.sleep(delay)
        launch_stream(str(request.video_url), request.video_headers, request.rtmp_url, request.stream_key)
    except asyncio.CancelledError:
        raise
    except Exception as error:
        state.update({"status": "failed", "last_error": str(error)[:300]})


@app.post("/stop")
async def stop(authorization: Optional[str] = Header(default=None)):
    global scheduled_task
    authorize(authorization.removeprefix("Bearer ") if authorization else None)
    if scheduled_task and not scheduled_task.done():
        scheduled_task.cancel()
        scheduled_task = None
    stop_process()
    state.update({"status": "idle", "scheduled_at": None, "started_at": None, "session_id": None})
    return {"stopped": True, "status": "idle"}
