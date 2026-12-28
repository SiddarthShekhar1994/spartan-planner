"""Erase what belongs to removed classes, once there has been time to undo.

``DELETE /api/syllabi/{id}`` only marks a class removed, so that it can be restored. This module
erases the marked ones for good: once at startup, then every few minutes while the app runs.
Log lines carry counts and error types only: never ids, names or text.
"""

from __future__ import annotations

import asyncio
import logging
from contextlib import closing
from datetime import timedelta

from backend import clock
from backend.config import Settings
from backend.db.connection import connect
from backend.db.repository import erase_removed_syllabi, rewrite_database_file

logger = logging.getLogger("spartan.erase")


def erase_removed(settings: Settings) -> None:
    """One pass, on its own connection: erase every class removed long enough ago."""
    now = clock.now_utc()
    removed_until = now - timedelta(seconds=settings.removed_grace_seconds)
    created_before = now - timedelta(seconds=settings.rate_window_seconds)  # the daily limit's window
    with closing(connect(settings.database_path)) as conn:
        erased, dropped = erase_removed_syllabi(
            conn,
            removed_until=clock.to_iso(removed_until),
            created_before=clock.to_iso(created_before),
        )
        if erased or dropped:
            logger.info("removed_classes_erased erased=%d dropped=%d", erased, dropped)
        if erased:
            rewrite_database_file(conn)


async def erase_safely(settings: Settings) -> None:
    """``erase_removed`` off the event loop. A failure is logged and left for the next pass."""
    try:
        await asyncio.to_thread(erase_removed, settings)
    except Exception as exc:  # the type only: a message could quote stored text
        logger.error("erase_failed error=%s", type(exc).__name__)


async def erase_periodically(settings: Settings) -> None:
    """Run a pass every ``erase_interval_seconds`` until the task is cancelled."""
    while True:
        await asyncio.sleep(settings.erase_interval_seconds)
        await erase_safely(settings)
