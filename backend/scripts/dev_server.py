"""Run the dev API until the Node launcher closes its private control pipe."""

import os
import sys
import time
from threading import Thread

import uvicorn


def main() -> None:
    server = uvicorn.Server(
        uvicorn.Config("app.main:app", host="0.0.0.0", port=8000, timeout_graceful_shutdown=5)
    )

    def wait_for_launcher() -> None:
        # A blocking CRT read on Windows can deadlock native imports (NumPy/Piper).
        # Poll the private pipe without holding its file descriptor lock.
        fd = sys.stdin.fileno()
        os.set_blocking(fd, False)
        while not server.should_exit:
            try:
                if not os.read(fd, 1):
                    server.should_exit = True
            except BlockingIOError:
                time.sleep(0.25)
            except BrokenPipeError:
                server.should_exit = True

    Thread(target=wait_for_launcher, daemon=True).start()
    server.run()


if __name__ == "__main__":
    main()
