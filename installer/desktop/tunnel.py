"""One temporary loopback-only forward for the freshly checked service."""

import contextlib
import select
import socket
import socketserver
import threading
import time
from typing import Any

import paramiko


class Tunnel:
    def __init__(self, link: paramiko.Transport, service_port: int):
        self.open = threading.Event()
        self.open.set()
        slots = threading.BoundedSemaphore(12)
        active = self.open

        class Handler(socketserver.BaseRequestHandler):
            def handle(self):
                if not slots.acquire(False):
                    return
                try:
                    remote = link.open_channel(
                        "direct-tcpip", ("127.0.0.1", service_port), self.client_address, timeout=10
                    )
                    with contextlib.closing(remote):
                        local: socket.socket = self.request
                        local.settimeout(10)
                        remote.settimeout(10)
                        last = time.monotonic()
                        sockets: list[Any] = [remote, local]
                        while active.is_set() and link.is_active():
                            ready, _, _ = select.select(sockets, [], [], 0.5)
                            if time.monotonic() - last > 90:
                                return
                            for src in ready:
                                data = src.recv(32768)
                                if not data:
                                    return
                                (remote if src is local else local).sendall(data)
                                last = time.monotonic()
                except (OSError, EOFError, ValueError, paramiko.SSHException):
                    pass
                finally:
                    slots.release()

        self.server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}/"
        self.thread = threading.Thread(target=self.server.serve_forever, args=(0.15,), daemon=True)
        self.thread.start()

    def close(self):
        if self.open.is_set():
            self.open.clear()
            self.server.shutdown()
            self.server.server_close()
            self.thread.join(timeout=2)
