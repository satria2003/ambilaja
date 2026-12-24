"""Ambilaja - Media Downloader (FastAPI + yt-dlp + FFmpeg).

Fitur: audio (MP3/M4A/OPUS/WAV/FLAC), video MP4 (pilih resolusi), thumbnail,
subtitle, playlist (ZIP), trim bagian tertentu, dukung 1000+ situs.

Run:  run.bat   (atau: .venv\\Scripts\\python.exe -m uvicorn app:app)
Open: http://127.0.0.1:8000
"""
from __future__ import annotations

import os
import re
import shutil
import tempfile
import threading
import time
import uuid
import zipfile
from pathlib import Path
from typing import Literal

import imageio_ffmpeg
import yt_dlp
from fastapi import BackgroundTasks, FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

BASE_DIR = Path(__file__).parent
DOWNLOAD_DIR = Path(tempfile.gettempdir()) / "music_mp3_jobs"
DOWNLOAD_DIR.mkdir(parents=True, exist_ok=True)
FFMPEG_PATH = imageio_ffmpeg.get_ffmpeg_exe()

# yt-dlp butuh file bernama "ffmpeg.exe" (terutama untuk fitur potong/trim),
# jadi salin binary dari imageio-ffmpeg ke folder bin/ dengan nama standar.
FFMPEG_DIR = BASE_DIR / "bin"
_ffmpeg_target = FFMPEG_DIR / ("ffmpeg.exe" if Path(FFMPEG_PATH).suffix == ".exe" else "ffmpeg")
if not _ffmpeg_target.exists():
    FFMPEG_DIR.mkdir(exist_ok=True)
    shutil.copy2(FFMPEG_PATH, _ffmpeg_target)
FFMPEG_LOCATION = str(FFMPEG_DIR)
# FFmpegFD.available() di yt-dlp hanya mengecek PATH (mengabaikan ffmpeg_location)
os.environ["PATH"] = FFMPEG_LOCATION + os.pathsep + os.environ.get("PATH", "")

MAX_DURATION_SECONDS = 3 * 60 * 60  # 3 jam per video
MAX_PLAYLIST_ITEMS = 50
JOB_TTL_SECONDS = 30 * 60
MAX_CONCURRENT_JOBS = 3

LOSSY_AUDIO = {"mp3", "m4a", "opus"}
TEMP_SUFFIXES = {".part", ".ytdl", ".temp", ".tmp"}

app = FastAPI(title="Ambilaja")


@app.middleware("http")
async def _no_cache_static(request, call_next):
    response = await call_next(request)
    if not request.url.path.startswith("/api/download"):
        response.headers["Cache-Control"] = "no-store"
    return response

JOBS: dict[str, dict] = {}
JOBS_LOCK = threading.Lock()
JOB_SLOTS = threading.Semaphore(MAX_CONCURRENT_JOBS)


# ----------------------------------------------------------------- models
class InfoRequest(BaseModel):
    url: str


class ConvertRequest(BaseModel):
    url: str
    mode: Literal["audio", "video", "thumbnail", "subtitle"] = "audio"
    audio_format: Literal["mp3", "m4a", "opus", "wav", "flac"] = "mp3"
    bitrate: Literal[128, 192, 256, 320] = 192
    video_quality: Literal["360", "480", "720", "1080", "1440", "2160", "best"] = "720"
    start: str | None = None
    end: str | None = None
    playlist: bool = False
    sub_lang: str | None = None


# ---------------------------------------------------------------- helpers
def _validate_url(url: str) -> str:
    url = url.strip()
    if not re.match(r"^https?://\S+$", url, re.IGNORECASE):
        raise HTTPException(400, "URL tidak valid. Harus diawali http:// atau https://")
    return url


def _parse_time(value: str | None, label: str) -> float | None:
    if value is None or not value.strip():
        return None
    parts = value.strip().split(":")
    try:
        nums = [float(p) for p in parts]
    except ValueError:
        raise HTTPException(400, f"Format waktu {label} salah. Contoh: 1:30 atau 90") from None
    if len(nums) > 3 or any(n < 0 for n in nums):
        raise HTTPException(400, f"Format waktu {label} salah. Contoh: 1:30 atau 1:02:30")
    secs = 0.0
    for n in nums:
        secs = secs * 60 + n
    return secs


def _safe_name(name: str) -> str:
    name = re.sub(r'[\\/*?:"<>|\r\n]+', "", name or "").strip()
    return (name or "download")[:120]


def _best_thumbnail(info: dict) -> str | None:
    if info.get("thumbnail"):
        return info["thumbnail"]
    thumbs = info.get("thumbnails") or []
    return thumbs[-1].get("url") if thumbs else None


def _subtitle_list(info: dict) -> list[dict]:
    subs: list[dict] = []
    seen: set[str] = set()
    for code in (info.get("subtitles") or {}):
        if code == "live_chat" or code in seen:
            continue
        seen.add(code)
        subs.append({"code": code, "label": code, "auto": False})
    auto = info.get("automatic_captions") or {}
    for code in auto:
        if code in seen:
            continue
        if code.endswith("-orig") or code in ("id", "en"):
            seen.add(code)
            subs.append({"code": code, "label": f"{code} (otomatis)", "auto": True})
    return subs


# ------------------------------------------------------------------- info
@app.post("/api/info")
def get_info(req: InfoRequest):
    url = _validate_url(req.url)
    opts = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "noplaylist": True,
        "extract_flat": "in_playlist",
    }
    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(url, download=False)
    except Exception as exc:  # noqa: BLE001
        msg = re.sub(r"\x1b\[[0-9;]*m", "", str(exc))
        raise HTTPException(400, f"Gagal mengambil info: {msg}") from exc

    site = info.get("extractor_key") or info.get("extractor") or "Web"

    if info.get("_type") == "playlist":
        entries = [e for e in (info.get("entries") or []) if e]
        thumb = _best_thumbnail(info) or (entries and _best_thumbnail(entries[0])) or None
        return {
            "is_playlist": True,
            "has_playlist": True,
            "title": info.get("title") or "Playlist",
            "uploader": info.get("uploader") or info.get("channel"),
            "count": len(entries),
            "max_items": MAX_PLAYLIST_ITEMS,
            "thumbnail": thumb,
            "site": site,
            "duration": None,
            "heights": [],
            "subtitles": [],
        }

    heights = sorted(
        {
            f["height"]
            for f in info.get("formats") or []
            if f.get("height") and f.get("vcodec") not in (None, "none")
        }
    )
    return {
        "is_playlist": False,
        "has_playlist": "list=" in url,
        "title": info.get("title"),
        "uploader": info.get("uploader") or info.get("channel"),
        "duration": info.get("duration"),
        "thumbnail": _best_thumbnail(info),
        "site": site,
        "heights": heights,
        "subtitles": _subtitle_list(info),
        "max_items": MAX_PLAYLIST_ITEMS,
    }


# -------------------------------------------------------------- converter
def _build_opts(req: ConvertRequest, job_dir: Path, hooks: dict) -> dict:
    is_pl = req.playlist
    tmpl = "%(playlist_index)03d - %(title).120B.%(ext)s" if is_pl else "%(title).150B.%(ext)s"
    opts: dict = {
        "outtmpl": str(job_dir / tmpl),
        "noplaylist": not is_pl,
        "playlistend": MAX_PLAYLIST_ITEMS,
        "ignoreerrors": is_pl,
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "ffmpeg_location": FFMPEG_LOCATION,
        "progress_hooks": [hooks["progress"]],
        "postprocessor_hooks": [hooks["post"]],
        "match_filter": yt_dlp.utils.match_filter_func(
            f"duration <=? {MAX_DURATION_SECONDS}"
        ),
    }

    if req.mode == "audio":
        pp = {"key": "FFmpegExtractAudio", "preferredcodec": req.audio_format}
        if req.audio_format in LOSSY_AUDIO:
            pp["preferredquality"] = str(req.bitrate)
        opts["format"] = "bestaudio/best"
        opts["postprocessors"] = [pp, {"key": "FFmpegMetadata"}]

    elif req.mode == "video":
        q = req.video_quality
        if q == "best":
            fmt = "bv*+ba/b"
        else:
            fmt = (
                f"bv*[height<={q}][ext=mp4]+ba[ext=m4a]/"
                f"bv*[height<={q}]+ba/b[height<={q}]/b"
            )
        opts["format"] = fmt
        opts["merge_output_format"] = "mp4"
        opts["postprocessors"] = [
            {"key": "FFmpegVideoRemuxer", "preferedformat": "mp4"},
            {"key": "FFmpegMetadata"},
        ]

    elif req.mode == "thumbnail":
        opts["skip_download"] = True
        opts["writethumbnail"] = True
        opts["postprocessors"] = [
            {"key": "FFmpegThumbnailsConvertor", "format": "jpg", "when": "before_dl"}
        ]

    elif req.mode == "subtitle":
        opts["skip_download"] = True
        opts["writesubtitles"] = True
        opts["writeautomaticsub"] = True
        opts["subtitleslangs"] = [req.sub_lang or "en"]
        opts["postprocessors"] = [
            {"key": "FFmpegSubtitlesConvertor", "format": "srt", "when": "before_dl"}
        ]

    # Trim / potong bagian (hanya audio & video, bukan playlist)
    if req.mode in ("audio", "video") and not is_pl:
        start = _parse_time(req.start, "mulai")
        end = _parse_time(req.end, "selesai")
        if start is not None or end is not None:
            s = start or 0.0
            e = end if end is not None else float("inf")
            if e <= s:
                raise HTTPException(400, "Waktu selesai harus lebih besar dari waktu mulai.")
            opts["download_ranges"] = yt_dlp.utils.download_range_func(None, [(s, e)])
            opts["force_keyframes_at_cuts"] = True

    return opts


def _update(job_id: str, **kw) -> None:
    with JOBS_LOCK:
        if job_id in JOBS:
            JOBS[job_id].update(kw)


def _run_job(job_id: str, req: ConvertRequest, opts: dict, job_dir: Path) -> None:
    with JOB_SLOTS:
        _update(job_id, status="downloading" if req.mode in ("audio", "video") else "processing")
        try:
            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(req.url, download=True)

            files = sorted(
                f for f in job_dir.iterdir()
                if f.is_file() and f.suffix.lower() not in TEMP_SUFFIXES
            )
            if not files:
                reason = {
                    "subtitle": "Subtitle untuk bahasa ini tidak tersedia.",
                    "thumbnail": "Thumbnail tidak tersedia.",
                }.get(req.mode, "Tidak ada file yang dihasilkan (mungkin durasi terlalu panjang).")
                raise RuntimeError(reason)

            title = _safe_name((info or {}).get("title", "download"))
            if len(files) == 1:
                result = files[0]
            else:
                _update(job_id, status="zipping", detail=f"Membuat ZIP ({len(files)} file)")
                result = DOWNLOAD_DIR / f"{job_id}.zip"
                with zipfile.ZipFile(result, "w", zipfile.ZIP_STORED) as zf:
                    for f in files:
                        zf.write(f, arcname=f.name)
                result = result.rename(job_dir / f"{title}.zip")

            _update(
                job_id,
                status="done",
                progress=100,
                file=str(result),
                filename=result.name,
                title=title,
                detail=f"{len(files)} file" if len(files) > 1 else "",
            )
        except Exception as exc:  # noqa: BLE001
            msg = re.sub(r"\x1b\[[0-9;]*m", "", str(exc)).replace("ERROR: ", "")
            _update(job_id, status="error", error=msg)


@app.post("/api/convert")
def convert(req: ConvertRequest, background: BackgroundTasks):
    req.url = _validate_url(req.url)
    job_id = uuid.uuid4().hex
    job_dir = DOWNLOAD_DIR / job_id
    is_pl = req.playlist

    def progress_hook(d):
        info = d.get("info_dict") or {}
        idx, total_items = info.get("playlist_index"), info.get("n_entries")
        with JOBS_LOCK:
            job = JOBS.get(job_id)
            if not job:
                return
            if d["status"] == "downloading":
                total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
                frac = (d.get("downloaded_bytes") or 0) / total if total else 0
                if is_pl and idx and total_items:
                    job["progress"] = round(((idx - 1) + frac) / total_items * 95, 1)
                    job["detail"] = f"Item {idx}/{total_items}"
                elif total:
                    job["progress"] = round(frac * 90, 1)
                job["status"] = "downloading"

    def post_hook(d):
        if d["status"] == "started" and not is_pl:
            with JOBS_LOCK:
                job = JOBS.get(job_id)
                if job and job["status"] != "processing":
                    job["status"] = "converting"
                    job["progress"] = max(job["progress"], 92)

    opts = _build_opts(req, job_dir, {"progress": progress_hook, "post": post_hook})
    job_dir.mkdir(parents=True, exist_ok=True)

    with JOBS_LOCK:
        JOBS[job_id] = {
            "status": "queued",
            "progress": 0,
            "title": None,
            "file": None,
            "filename": None,
            "error": None,
            "detail": "",
            "created": time.time(),
        }
    background.add_task(_run_job, job_id, req, opts, job_dir)
    return {"job_id": job_id}


@app.get("/api/status/{job_id}")
def status(job_id: str):
    job = JOBS.get(job_id)
    if not job:
        raise HTTPException(404, "Job tidak ditemukan atau sudah kedaluwarsa.")
    return {k: job[k] for k in ("status", "progress", "title", "error", "detail", "filename")}


@app.get("/api/download/{job_id}")
def download(job_id: str):
    job = JOBS.get(job_id)
    if not job or job["status"] != "done" or not job["file"] or not Path(job["file"]).exists():
        raise HTTPException(404, "File tidak ada atau sudah kedaluwarsa (lebih dari 30 menit).")
    return FileResponse(job["file"], filename=job["filename"])


def _cleanup_loop():
    while True:
        time.sleep(300)
        now = time.time()
        with JOBS_LOCK:
            expired = [j for j, v in JOBS.items() if now - v["created"] > JOB_TTL_SECONDS]
            for j in expired:
                JOBS.pop(j, None)
        for j in expired:
            shutil.rmtree(DOWNLOAD_DIR / j, ignore_errors=True)


threading.Thread(target=_cleanup_loop, daemon=True).start()

app.mount("/", StaticFiles(directory=BASE_DIR / "static", html=True), name="static")
