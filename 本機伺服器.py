#!/usr/bin/env python3
"""
「反話／校園語音與打字實驗」專用本機靜態＋資料同步＋免金鑰 Whisper STT 伺服器（預設 port 8770）。
功能：
- 提供專案靜態網頁與 JSON 實驗數據同步
- 提供 GET /api/capabilities 與 POST /api/local-stt（純記憶體解碼 16kHz WAV，零落地寫入）
"""
import base64
import json
import re
import socket
import struct
import sys
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "資料"
DATA_DIR.mkdir(exist_ok=True)

ALLOWED_ENDPOINTS = {
    "/api/sync-voice": DATA_DIR / "語音實測紀錄.json",
    "/api/sync-typing": DATA_DIR / "打字實測紀錄.json",
    "/api/sync-prosody": DATA_DIR / "語調剖析紀錄.json",
}

try:
    import numpy as np
    import mlx_whisper
    HAS_LOCAL_STT = True
except Exception:
    np = None
    mlx_whisper = None
    HAS_LOCAL_STT = False

STT_LOCK = threading.Lock()


def resolve_whisper_model():
    hub_snaps = Path.home() / ".cache/huggingface/hub/models--mlx-community--whisper-large-v3-turbo/snapshots"
    if hub_snaps.is_dir():
        for snap in sorted(hub_snaps.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True):
            if (snap / "config.json").exists() and (snap / "weights.safetensors").exists():
                return str(snap)
    return "mlx-community/whisper-large-v3-turbo"


WHISPER_MODEL = resolve_whisper_model() if HAS_LOCAL_STT else ""

_S2T_MAP = str.maketrans(
    "么这说没还帮谢对觉难烦听讲点时间们来过会发现动气欢错实样让给谁为无关系随讨厌骂骗帅烂乱图页报组员课题试师学张备临级轻松",
    "麼這說沒還幫謝對覺難煩聽講點時間們來過會發現動氣歡錯實樣讓給誰為無關係隨討厭罵騙帥爛亂圖頁報組員課題試師學張備臨級輕鬆",
)
_HALLUCINATIONS = ("字幕由", "Amara.org", "請不吝點贊", "请不吝点赞", "訂閱我的頻道", "订阅我的频道")


def normalize_tw_text(text):
    t = (text or "").strip()
    if not t or any(h in t for h in _HALLUCINATIONS):
        return ""
    t = t.translate(_S2T_MAP)
    for sc, tc in (("整周", "整週"), ("这周", "這週"), ("這周", "這週"), ("下周", "下週"), ("上周", "上週"), ("每周", "每週"), ("周遭", "週遭"), ("周末", "週末")):
        t = t.replace(sc, tc)
    if any(k in t for k in ("幫了", "忙", "謝")):
        t = re.sub(r"太[糟躁]了吧", "太罩了吧", t)
    t = re.sub(r"^(?:Oh\s*one|oh\s*one)[，,\s]*", "喔哇，", t)
    t = re.sub(r"\s*,\s*", "，", t)
    t = re.sub(r"\s*\?\s*", "？", t)
    t = re.sub(r"\s*!\s*", "！", t)
    return t.strip()


def warmup_whisper():
    if not HAS_LOCAL_STT:
        return
    try:
        with STT_LOCK:
            mlx_whisper.transcribe(
                np.zeros(6400, dtype=np.float32),
                path_or_hf_repo=WHISPER_MODEL,
                language="zh",
                initial_prompt="繁體中文台灣日常口語逐字稿，使用逗號與句號。",
                condition_on_previous_text=False,
                no_speech_threshold=0.6,
            )
        print(f"Whisper local STT ready ({WHISPER_MODEL})", flush=True)
    except Exception as e:
        print(f"Whisper warmup warning: {e}", file=sys.stderr, flush=True)


def run_local_stt_from_wav_b64(wav_b64):
    raw = base64.b64decode(wav_b64)
    idx = raw.find(b"data")
    if idx < 0 or idx + 8 > len(raw):
        raise ValueError("無效的 WAV 標頭")
    nbytes = struct.unpack_from("<I", raw, idx + 4)[0]
    pcm = raw[idx + 8 : idx + 8 + nbytes]
    audio = np.frombuffer(pcm, dtype=np.int16).astype(np.float32) / 32768.0
    if audio.size < 3200 or float(np.max(np.abs(audio))) < 0.012:
        return "", 0
    t0 = time.time()
    with STT_LOCK:
        res = mlx_whisper.transcribe(
            audio,
            path_or_hf_repo=WHISPER_MODEL,
            language="zh",
            initial_prompt="繁體中文台灣日常口語逐字稿，使用逗號與句號。",
            condition_on_previous_text=False,
            no_speech_threshold=0.6,
        )
    ms = int(round((time.time() - t0) * 1000))
    return normalize_tw_text(res.get("text", "")), ms


class DualStackServer(ThreadingHTTPServer):
    address_family = socket.AF_INET6
    allow_reuse_address = True

    def server_bind(self):
        self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
        super().server_bind()


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        if self.path.split("?", 1)[0] == "/api/capabilities":
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(json.dumps({
                "ok": True,
                "local_stt": HAS_LOCAL_STT,
                "model": "whisper-large-v3-turbo" if HAS_LOCAL_STT else "",
            }).encode("utf-8"))
            return
        super().do_GET()

    def do_POST(self):
        if self.path == "/api/local-stt":
            if not HAS_LOCAL_STT:
                self.send_response(503)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.end_headers()
                self.wfile.write(json.dumps({"ok": False, "error": "本機尚未安裝 mlx_whisper"}).encode("utf-8"))
                return
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if length > 20 * 1024 * 1024:
                    self.send_error(413, "Payload Too Large")
                    return
                body = json.loads(self.rfile.read(length).decode("utf-8"))
                wav_b64 = body.get("wav16k_b64") or ""
                text, ms = run_local_stt_from_wav_b64(wav_b64)
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.end_headers()
                self.wfile.write(json.dumps({"ok": True, "text": text, "ms": ms}, ensure_ascii=False).encode("utf-8"))
            except Exception as e:
                self.send_response(400)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.end_headers()
                self.wfile.write(json.dumps({"ok": False, "error": str(e)}).encode("utf-8"))
            return

        target = ALLOWED_ENDPOINTS.get(self.path)
        if not target:
            self.send_error(404, "Not Found")
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length > 15 * 1024 * 1024:
                self.send_error(413, "Payload Too Large")
                return
            body = self.rfile.read(length)
            parsed = json.loads(body.decode("utf-8"))
            if not isinstance(parsed, list):
                self.send_error(400, "Expected JSON array")
                return
            target.write_text(json.dumps(parsed, ensure_ascii=False, indent=2), encoding="utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(json.dumps({"ok": True, "count": len(parsed)}).encode("utf-8"))
        except Exception as e:
            self.send_response(400)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(json.dumps({"ok": False, "error": str(e)}).encode("utf-8"))

    def log_message(self, fmt, *args):
        sys.stderr.write(f"[{self.server.server_port}] {fmt % args}\n")


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8766
    if HAS_LOCAL_STT:
        threading.Thread(target=warmup_whisper, daemon=True).start()
    server = DualStackServer(("::", port), Handler)
    print(f"Serving {ROOT} on http://localhost:{port}/ (IPv4+IPv6 + sync + local_stt={HAS_LOCAL_STT})", flush=True)
    server.serve_forever()
