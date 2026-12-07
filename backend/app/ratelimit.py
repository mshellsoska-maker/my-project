"""Простое ограничение частоты запросов (скользящее окно, в памяти процесса).

Для одного инстанса API этого достаточно. При горизонтальном масштабировании
заменить на Redis (см. README → «Масштабирование»).
"""
from __future__ import annotations

import time
from collections import defaultdict, deque


class RateLimiter:
    def __init__(self, limit: int, window: float = 60.0) -> None:
        self.limit = limit
        self.window = window
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def hit(self, key: str, now: float | None = None) -> bool:
        """True — запрос разрешён."""
        if self.limit <= 0:
            return True
        t = now if now is not None else time.monotonic()
        q = self._hits[key]
        while q and t - q[0] >= self.window:
            q.popleft()
        if len(q) >= self.limit:
            return False
        q.append(t)
        if len(self._hits) > 50_000:  # защита от разрастания памяти
            self._hits = defaultdict(deque, {k: v for k, v in self._hits.items() if v and t - v[-1] < self.window})
        return True

    def reset(self) -> None:
        self._hits.clear()
