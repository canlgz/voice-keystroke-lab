#!/usr/bin/env python3
"""
「讀不出情緒的客服」與「打字藏著心情嗎？」專用本機靜態＋資料同步伺服器（預設 port 8766）。
功能：
- 提供專案靜態網頁（與 python3 -m http.server 8766 相同）
- 接收網頁自動同步的實驗紀錄，寫入「資料/語音實測紀錄.json」與「資料/打字實測紀錄.json」
  （僅存實驗數據，絕不接收或寫入任何 API Key）
"""
import json
import socket
import sys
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

    def do_POST(self):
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
    server = DualStackServer(("::", port), Handler)
    print(f"Serving {ROOT} on http://localhost:{port}/ (IPv4+IPv6 + CORS sync)", flush=True)
    server.serve_forever()
