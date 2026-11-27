"""Tiny in-process pub/sub so the dashboard sees bookings the moment they happen.

The voice bot and the HTTP API run in the same process and event loop, so a set
of asyncio queues is enough: each open dashboard tab (SSE connection) gets one.
"""

from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator
from datetime import datetime


class EventBus:
    def __init__(self):
        self._subscribers: set[asyncio.Queue] = set()

    def publish(self, kind: str, data: dict | None = None):
        event = {"type": kind, "data": data or {}, "at": datetime.now().isoformat()}
        for queue in list(self._subscribers):
            queue.put_nowait(event)

    async def stream(self) -> AsyncIterator[str]:
        """Yield Server-Sent Events forever; a comment line every 15s keeps proxies happy."""
        queue: asyncio.Queue = asyncio.Queue()
        self._subscribers.add(queue)
        try:
            yield "retry: 2000\n\n"
            while True:
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=15)
                    yield f"data: {json.dumps(event)}\n\n"
                except TimeoutError:
                    yield ": ping\n\n"
        finally:
            self._subscribers.discard(queue)


bus = EventBus()
