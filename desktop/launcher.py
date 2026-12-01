"""Cross-platform desktop shell. Remote game pages never receive a Python bridge."""
import os, sys, socket, threading, time, urllib.request, urllib.parse, html
from pathlib import Path
if sys.stdout is None: sys.stdout = open(os.devnull, 'w')
if sys.stderr is None: sys.stderr = open(os.devnull, 'w')
import uvicorn
from fastapi import Request
from fastapi.responses import HTMLResponse, RedirectResponse
from app.main import app

# Only the loopback control server exposes this page; LAN game server uses app alone.
from fastapi import FastAPI
from starlette.middleware.trustedhost import TrustedHostMiddleware
control = FastAPI()
control.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])
server = None
thread = None

def start_game(lan=False):
    global server, thread
    sock = socket.socket(); sock.bind(('0.0.0.0' if lan else '127.0.0.1', 0)); sock.listen(128)
    port = sock.getsockname()[1]
    tunnel_sock = socket.socket(); tunnel_sock.bind(('127.0.0.1',0)); tunnel_sock.listen(128)
    app.state.tunnel_port = tunnel_sock.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(tunnel_app, log_config=None, lifespan='on', proxy_headers=False))
    thread = threading.Thread(target=server.run, kwargs={'sockets':[sock,tunnel_sock]}, daemon=True); thread.start()
    url = f'http://127.0.0.1:{port}'
    for _ in range(100):
        try:
            urllib.request.urlopen(url, timeout=.2).close(); return url
        except OSError: time.sleep(.1)
    raise RuntimeError('Game server failed to start')

async def tunnel_app(scope, receive, send):
    scope = dict(scope, worldwide_tunnel=bool(scope.get("server") and scope["server"][1] == app.state.tunnel_port))
    await app(scope, receive, send)

def main():
    import webview
    app.state.desktop = True
    url = start_game(True)
    try:
        webview.create_window('Pentagon Island v1.0.0.6',url,width=1280,height=860,min_size=(760,560))
        webview.start(gui='qt' if sys.platform.startswith('linux') else None)
    finally:
        if server: server.should_exit=True
        if thread: thread.join(timeout=4)
if __name__=='__main__': main()
