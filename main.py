#!/usr/bin/env python3
"""SmartDev Hub - Entry point."""

import logging
import os
import sys

import uvicorn

LOG_DIR = os.environ.get("SMARTDEV_LOG_DIR", "/app/logs")
os.makedirs(LOG_DIR, exist_ok=True)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(name)s] %(levelname)s: %(message)s",
    handlers=[
        logging.StreamHandler(sys.stdout),
        logging.FileHandler(os.path.join(LOG_DIR, "hub.log"), mode="a"),
    ],
)

if __name__ == "__main__":
    port = int(os.environ.get("SMARTDEV_PORT", "8420"))
    host = os.environ.get("SMARTDEV_HOST", "0.0.0.0")

    uvicorn.run(
        "services.api:app",
        host=host,
        port=port,
        reload=False,
        log_level="info",
        ws_ping_interval=20,
        ws_ping_timeout=20,
    )
