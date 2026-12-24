"""Opens Floorlight Studio at http://localhost:8000. Browsers allow the camera on localhost."""
import http.server, os, sys, threading, webbrowser

os.chdir(os.path.dirname(os.path.abspath(__file__)))
H = http.server.SimpleHTTPRequestHandler
H.extensions_map = {**H.extensions_map, ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".wasm": "application/wasm", ".task": "application/octet-stream"}
H.log_message = lambda *a: None
port = next((int(a) for a in sys.argv[1:] if a.isdigit()), 8000)
page = f"http://localhost:{port}/" + ("?input=zed" if "--zed" in sys.argv else "")
print(f"Floorlight Studio is running: open {page}  (Ctrl+C stops it)")
if "--no-open" not in sys.argv:
    threading.Timer(1, webbrowser.open, [page]).start()
http.server.ThreadingHTTPServer(("127.0.0.1", port), H).serve_forever()
