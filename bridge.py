"""Local static client and narrow reverse proxy for Wave Server 0.4.0."""
import http.client
import http.server
import mimetypes
import re
import select
import socket
from pathlib import Path
from urllib.parse import urlsplit

DIST = Path(__file__).resolve().parent / "client" / "dist"
BACKEND = ("127.0.0.1", 8765)
ROUTES = {
    "GET": r"/health|/v1/(storage|schwab|alpaca|providers|instruments|jobs(/[a-f0-9]{32})?|bars|gaps|chain|events)",
    "POST": r"/v1/(instruments|jobs|storage/delete|alpaca/(connect|test|disconnect|lock|unlock)|schwab/(begin|complete|test|token|disconnect|cancel|lock|unlock))",
    "DELETE": r"/v1/jobs/[a-f0-9]{32}",
}


class Gateway(http.server.BaseHTTPRequestHandler):
    rbufsize = 0

    def reply(self, status, content, mime):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.end_headers()
        self.wfile.write(content)

    def events(self, query):
        key = self.headers.get("Sec-WebSocket-Key", "")
        if not re.fullmatch("[A-Za-z0-9+/]{22}==", key) or not re.fullmatch("after=[0-9]+", query):
            return self.send_error(400)
        with socket.create_connection(BACKEND, timeout=5) as upstream:
            upstream.sendall((f"GET /v1/events/ws?{query} HTTP/1.1\r\nHost: 127.0.0.1:8765\r\n"
                              f"Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\n"
                              f"Sec-WebSocket-Key: {key}\r\n\r\n").encode())
            pair = [upstream, self.connection]
            while True:
                ready, _, _ = select.select(pair, [], [], 90)
                if not ready:
                    return
                for stream in ready:
                    chunk = stream.recv(65536)
                    if not chunk:
                        return
                    pair[1 - pair.index(stream)].sendall(chunk)

    def handle_request(self):
        host = self.headers.get("Host")
        if host not in ("localhost:8770", "127.0.0.1:8770") or self.headers.get("Origin", "http://"+host) != "http://"+host:
            return self.send_error(403)
        url = urlsplit(self.path)
        if url.path.startswith(("/v1/schwab", "/v1/alpaca","/v1/storage/delete")):
            if url.query or (self.command == "POST" and (
                    self.headers.get("Origin") != "http://"+host or
                    self.headers.get("X-Volna-UI") != "1" or
                    self.headers.get("Content-Type") != "application/json")):
                return self.send_error(403)
        if url.netloc or url.scheme or not self.path.startswith("/"):
            return self.send_error(400)
        if self.command == "GET" and (url.path == "/" or re.fullmatch(r"/assets/[a-zA-Z0-9._-]+", url.path)):
            f = DIST / ("index.html" if url.path == "/" else url.path[1:])
            if not f.is_file() or DIST not in f.resolve().parents:
                return self.send_error(404)
            return self.reply(200, f.read_bytes(), mimetypes.guess_type(str(f))[0] or "application/octet-stream")
        try:
            if url.path == "/v1/events/ws" and self.command == "GET":
                return self.events(url.query)
            if not re.fullmatch(ROUTES[self.command], url.path):
                return self.send_error(404)
            length = int(self.headers.get("Content-Length", 0))
            if not 0 <= length <= 16384 or "Transfer-Encoding" in self.headers:
                return self.send_error(413)
            body = bytearray()
            while len(body) < length:
                chunk = self.rfile.read(length-len(body))
                if not chunk:
                    return
                body.extend(chunk)
            conn = http.client.HTTPConnection(*BACKEND, timeout=45)
            try:
                conn.request(self.command, self.path, bytes(body), {"Content-Type":"application/json","X-Volna-UI":self.headers.get("X-Volna-UI","")})
                result = conn.getresponse()
                self.reply(result.status, result.read(), "application/json")
            finally:
                conn.close()
        except (OSError, http.client.HTTPException, ValueError):
            if url.path != "/v1/events/ws":
                self.reply(502, b'{"detail":"Wave Server offline (8765)"}', "application/json")

    do_GET = do_POST = do_DELETE = handle_request


if __name__ == "__main__":
    with http.server.ThreadingHTTPServer(("127.0.0.1",8770), Gateway) as server:
        print("Wave  http://127.0.0.1:8770", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
