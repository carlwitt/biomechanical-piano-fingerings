"""Loopback-only JSON endpoint for the optional TypeScript muscle analysis."""
import json
from http.server import BaseHTTPRequestHandler, HTTPServer

from muscle import Hand

ORIGINS = ("http://127.0.0.1:5173", "http://localhost:5173")


class StressHandler(BaseHTTPRequestHandler):
    hand: Hand
    timeout = 10

    def allowed(self):
        origin = self.headers.get("Origin")
        if self.headers.get("Host") != f"127.0.0.1:{self.server.server_port}" or (origin is not None and origin not in ORIGINS):
            self.send_error(403)
            return False
        if self.path != "/stress":
            self.send_error(404)
            return False
        return True

    def end_headers(self):
        if self.headers.get("Origin") in ORIGINS:
            self.send_header("Access-Control-Allow-Origin", self.headers["Origin"])
            self.send_header("Vary", "Origin")
        super().end_headers()

    def do_OPTIONS(self):
        if self.allowed():
            self.send_response(204)
            self.send_header("Access-Control-Allow-Methods", "POST")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.end_headers()

    def do_POST(self):
        if not self.allowed():
            return
        if self.headers.get_content_type() != "application/json":
            self.send_error(415)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 256 * 1024:
                self.send_error(413)
                return
            request = json.loads(self.rfile.read(length))
            result = self.hand.fit(request)
        except (ValueError, RecursionError) as exc:
            self.reply(400, {"error": str(exc)})
            return
        except RuntimeError as exc:
            self.reply(500, {"error": str(exc)})
            return
        self.reply(200, result)

    def reply(self, status, result):
        body = json.dumps(result, allow_nan=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    StressHandler.hand = Hand()
    with HTTPServer(("127.0.0.1", 8765), StressHandler) as server:
        print("Listening at http://127.0.0.1:8765/stress", flush=True)
        server.serve_forever()
