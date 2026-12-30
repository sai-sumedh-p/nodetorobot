"""Local classroom server. Serve only the URLs in the built site manifest."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
import sys
import webbrowser

address = ("127.0.0.1", 4318)
host = "%s:%s" % address
url = "http://" + host + "/"
routes = {}
for line in Path("routes.txt").read_text(encoding="utf8").splitlines():
    path, name, mime = line.split("|")
    routes[path] = Path(name), mime


class LocalServer(ThreadingHTTPServer):
    # The browser can ask for all the module preloads at once.
    request_queue_size = 128


class Page(BaseHTTPRequestHandler):
    timeout = 10

    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.headers.get("Host") != host:
            return self.send_error(403)
        path = self.path.split("?")[0]
        if path not in routes:
            return self.send_error(404)
        file, mime = routes[path]
        if not file.is_file():
            return self.send_error(404)
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(file.stat().st_size))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "connect-src 'self'")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command == "GET":
            try:
                with file.open("rb") as data:
                    shutil.copyfileobj(data, self.wfile)
            except (BrokenPipeError, ConnectionResetError):
                pass

    do_HEAD = do_GET


try:
    server = LocalServer(address, Page)
except OSError:
    sys.exit("Cannot open port 4318. Close any other copy of NodeToRobot and try again.")
with server:
    print("Open " + url + "  Keep this window open. Press Ctrl+C here to stop.", flush=True)
    if "--no-browser" not in sys.argv:
        try:
            webbrowser.open(url)
        except webbrowser.Error:
            print("Open the address above in your browser.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("Stopped.")
