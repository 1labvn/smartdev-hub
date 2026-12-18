#!/usr/bin/env python3
"""Claude Code Proxy - Runs on HOST, receives requests from Docker container."""
import asyncio
import json
from http.server import HTTPServer, BaseHTTPRequestHandler
import subprocess
import threading

class ClaudeProxyHandler(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path != "/claude":
            self.send_response(404)
            self.end_headers()
            return
        length = int(self.headers.get("Content-Length", 0))
        body = json.loads(self.rfile.read(length)) if length else {}
        prompt = body.get("prompt", "")
        cwd = body.get("cwd", "/data/workspace")
        try:
            proc = subprocess.run(
                ["claude", "-p", prompt, "--output-format", "text"],
                capture_output=True, text=True, timeout=180, cwd=cwd
            )
            result = {"response": proc.stdout.strip(), "error": proc.stderr.strip() if proc.returncode != 0 else ""}
        except subprocess.TimeoutExpired:
            result = {"response": "", "error": "Claude Code timeout (>3 min)"}
        except Exception as e:
            result = {"response": "", "error": str(e)}
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(result, ensure_ascii=False).encode())

    def log_message(self, format, *args):
        pass

if __name__ == "__main__":
    server = HTTPServer(("0.0.0.0", 8421), ClaudeProxyHandler)
    print("Claude Proxy running on :8421")
    server.serve_forever()
