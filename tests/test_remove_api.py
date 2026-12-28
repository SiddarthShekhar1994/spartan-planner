"""Removing a class, undoing it, and erasing it for good.

DELETE /api/syllabi/{id} only marks a class removed, so POST .../restore can bring it back. Some
minutes later the server erases its items, sentences, class name and file name. The emptied row
stays for the daily upload limit until it leaves the limit's window.
"""

from __future__ import annotations

import asyncio
import random
import re
import sqlite3
import threading
from contextlib import closing

import pytest
from fastapi.testclient import TestClient

from backend import clock, main
from backend.db import repository
from backend.db.connection import MIGRATIONS_DIR, connect, init_db
from backend.errors import ERRORS
from backend.schemas import CleanItem
from backend.services import erasing

SYLLABI = "/api/syllabi"
ITEMS = "/api/items"
GRACE = 10 * 60
WINDOW = 24 * 60 * 60
CLASS_NAME = "CS 101: Introduction to Programming"


def post_text(client, text: str, **kwargs):
    return client.post(SYLLABI, files={"text": (None, text.encode("utf-8"))}, **kwargs)


def upload(client, text: str, **kwargs) -> dict:
    response = post_text(client, text, **kwargs)
    assert response.status_code == 201, response.text
    return response.json()


def remove(client, syllabus_id, **kwargs):
    return client.delete(f"{SYLLABI}/{syllabus_id}", **kwargs)


def restore(client, syllabus_id, **kwargs):
    return client.post(f"{SYLLABI}/{syllabus_id}/restore", **kwargs)


def assert_error(response, status: int, code: str) -> None:
    assert response.status_code == status, response.text[:300]
    assert response.json()["error"]["code"] == code


def assert_not_found(response) -> None:
    assert response.status_code == 404, response.text[:300]
    assert response.json() == {"error": {"code": "not_found", "message": ERRORS["not_found"].message}}


def everything(client, **kwargs) -> tuple[list[dict], list[dict]]:
    return client.get(SYLLABI, **kwargs).json()["syllabi"], client.get(ITEMS, **kwargs).json()["items"]


@pytest.fixture(autouse=True)
def _frozen(frozen_clock):
    """Every upload and removal here uses the frozen clock, so their times can be compared."""


@pytest.fixture
def db_path(tmp_path):
    return tmp_path / "db" / "test.db"


def rows(db_path, sql: str) -> list[tuple]:
    with closing(sqlite3.connect(db_path)) as conn:
        return conn.execute(sql).fetchall()


@pytest.fixture
def uploaded(client, sample_syllabus_text) -> dict:
    return upload(client, sample_syllabus_text)


@pytest.fixture
def class_id(uploaded) -> int:
    return uploaded["syllabus"]["id"]


# ---------------------------------------------------------------------------
# Remove
# ---------------------------------------------------------------------------
def test_a_removed_class_leaves_every_list_and_count(client, sample_syllabus_text):
    first = upload(client, sample_syllabus_text)
    second = upload(client, sample_syllabus_text)
    response = remove(client, first["syllabus"]["id"])
    assert response.status_code == 200, response.text
    assert response.json() == {"removed": True}
    assert everything(client) == ([second["syllabus"]], second["items"])


def test_removing_twice_is_fine_and_keeps_the_first_time(client, class_id, frozen_clock, db_path):
    assert remove(client, class_id).status_code == 200
    first = rows(db_path, "SELECT removed_at FROM syllabi")
    frozen_clock.advance(60)
    again = remove(client, class_id)
    assert (again.status_code, again.json()) == (200, {"removed": True})
    assert rows(db_path, "SELECT removed_at FROM syllabi") == first


def test_a_removed_class_cannot_be_renamed(client, uploaded, class_id):
    remove(client, class_id)
    assert_not_found(client.patch(f"{SYLLABI}/{class_id}", json={"class_name": "New name"}))
    assert restore(client, class_id).json() == {"syllabus": uploaded["syllabus"]}


@pytest.mark.parametrize("body", [{"due_date": "2026-12-08"}, {"type": "exam"}, {"weight": 10}])
def test_an_item_of_a_removed_class_cannot_be_changed(client, uploaded, class_id, body):
    remove(client, class_id)
    assert_not_found(client.patch(f"{ITEMS}/{uploaded['items'][0]['id']}", json=body))
    restore(client, class_id)
    assert client.get(ITEMS).json()["items"] == uploaded["items"]


# ---------------------------------------------------------------------------
# Restore
# ---------------------------------------------------------------------------
def test_restore_brings_everything_back_as_it_was(client, uploaded, class_id):
    client.patch(f"{SYLLABI}/{class_id}", json={"class_name": "My Python class"})
    client.patch(f"{ITEMS}/{uploaded['items'][0]['id']}", json={"due_date": "2026-12-08", "type": "exam", "weight": 9})
    before = everything(client)
    remove(client, class_id)
    response = restore(client, class_id)
    assert response.status_code == 200, response.text
    assert response.json() == {"syllabus": before[0][0]}
    assert everything(client) == before


def test_restoring_a_class_that_is_not_removed_is_fine(client, uploaded, class_id):
    response = restore(client, class_id)
    assert response.status_code == 200, response.text
    assert response.json() == {"syllabus": uploaded["syllabus"]}
    assert client.get(ITEMS).json()["items"] == uploaded["items"]


# ---------------------------------------------------------------------------
# Whose class it is, and ids that aren't classes
# ---------------------------------------------------------------------------
def test_another_browser_cannot_remove_my_class(client, uploaded, class_id, other_client_id, db_path):
    assert_not_found(remove(client, class_id, headers={"X-Client-Id": other_client_id}))
    assert rows(db_path, "SELECT removed_at FROM syllabi") == [(None,)]
    assert everything(client) == ([uploaded["syllabus"]], uploaded["items"])


def test_another_browser_cannot_restore_my_class(client, class_id, other_client_id):
    remove(client, class_id)
    assert_not_found(restore(client, class_id, headers={"X-Client-Id": other_client_id}))
    assert everything(client) == ([], [])


@pytest.mark.parametrize("action", [remove, restore])
@pytest.mark.parametrize("syllabus_id", [0, -1, 999_999, 2**63, 10**30])
def test_a_class_that_does_not_exist(client, uploaded, action, syllabus_id):
    assert_not_found(action(client, syllabus_id))


@pytest.mark.parametrize("action", [remove, restore])
def test_remove_and_restore_need_a_browser_id(client, class_id, action):
    assert_error(action(client, class_id, headers={"X-Client-Id": ""}), 400, "missing_client_id")


# ---------------------------------------------------------------------------
# The daily limit still counts a removed class
# ---------------------------------------------------------------------------
def test_removed_and_erased_classes_count_toward_the_daily_limit(
    make_client, make_settings, frozen_clock, sample_syllabus_text, db_path
):
    client = make_client(daily_uploads_per_client=1)
    first = upload(client, sample_syllabus_text)
    remove(client, first["syllabus"]["id"])
    assert_error(post_text(client, sample_syllabus_text), 429, "daily_limit")

    frozen_clock.advance(GRACE)
    erasing.erase_removed(make_settings())
    assert rows(db_path, "SELECT class_name FROM syllabi") == [("",)]
    assert_error(post_text(client, sample_syllabus_text), 429, "daily_limit")

    frozen_clock.advance(WINDOW - GRACE)  # exactly 24 h after the upload: still inside the window
    erasing.erase_removed(make_settings())
    assert len(rows(db_path, "SELECT id FROM syllabi")) == 1
    assert_error(post_text(client, sample_syllabus_text), 429, "daily_limit")

    frozen_clock.advance(1)
    erasing.erase_removed(make_settings())
    assert rows(db_path, "SELECT id FROM syllabi") == []
    assert post_text(client, sample_syllabus_text).status_code == 201


# ---------------------------------------------------------------------------
# Erasing
# ---------------------------------------------------------------------------
def test_nothing_is_erased_before_ten_minutes(client, uploaded, class_id, frozen_clock, make_settings):
    remove(client, class_id)
    frozen_clock.advance(GRACE - 1)
    erasing.erase_removed(make_settings())
    assert restore(client, class_id).json() == {"syllabus": uploaded["syllabus"]}
    assert client.get(ITEMS).json()["items"] == uploaded["items"]


def test_after_ten_minutes_the_class_is_erased(client, uploaded, class_id, frozen_clock, make_settings, db_path):
    remove(client, class_id)
    frozen_clock.advance(GRACE)
    erasing.erase_removed(make_settings())
    assert rows(db_path, "SELECT class_name, filename FROM syllabi") == [("", None)]
    assert rows(db_path, "SELECT COUNT(*) FROM items") == [(0,)]
    assert_not_found(restore(client, class_id))
    assert_not_found(remove(client, class_id))
    assert_not_found(client.patch(f"{SYLLABI}/{class_id}", json={"class_name": "New name"}))
    assert everything(client) == ([], [])


def test_erasing_leaves_other_classes_alone(
    client, sample_syllabus_text, frozen_clock, make_settings, other_client_id
):
    gone = upload(client, sample_syllabus_text)
    kept = upload(client, sample_syllabus_text)
    theirs = upload(client, sample_syllabus_text, headers={"X-Client-Id": other_client_id})
    remove(client, gone["syllabus"]["id"])
    frozen_clock.advance(WINDOW * 3)  # old classes that weren't removed stay for good
    erasing.erase_removed(make_settings())
    erasing.erase_removed(make_settings())
    assert everything(client) == ([kept["syllabus"]], kept["items"])
    assert everything(client, headers={"X-Client-Id": other_client_id}) == ([theirs["syllabus"]], theirs["items"])


def test_an_old_removed_class_is_erased_and_dropped_in_one_pass(client, class_id, frozen_clock, make_settings, db_path):
    frozen_clock.advance(WINDOW + 1)
    remove(client, class_id)
    frozen_clock.advance(GRACE)
    erasing.erase_removed(make_settings())
    assert rows(db_path, "SELECT id FROM syllabi") == []


def test_erased_text_is_not_left_in_the_database_file(
    make_client, make_extractor, make_settings, frozen_clock, sample_syllabus_text, sample_pdf_bytes, db_path
):
    name = "ZZCLASS-9d41 Seminar"
    client = make_client(extractor=make_extractor(class_name=name))
    response = client.post(SYLLABI, files={"file": ("ZZFILE-5c2a.pdf", sample_pdf_bytes, "application/pdf")})
    assert response.status_code == 201, response.text
    body = response.json()
    secrets = [name, "ZZFILE-5c2a", body["items"][0]["source_text"], "Why Programs Fail"]
    held = db_path.read_bytes()
    for secret in secrets:
        assert secret.encode("utf-8") in held, f"{secret!r} should be stored before the erase"

    remove(client, body["syllabus"]["id"])
    frozen_clock.advance(GRACE)
    erasing.erase_removed(make_settings())
    for path in db_path.parent.iterdir():  # the database and any journal left beside it
        data = path.read_bytes()
        for secret in secrets:
            assert secret.encode("utf-8") not in data, f"{secret!r} is still in {path.name}"


def test_nothing_erased_is_left_behind_in_a_large_database(make_settings, frozen_clock):
    """secure_delete alone misses old copies that SQLite leaves when it splits pages during inserts."""
    settings = make_settings()
    init_db(settings.database_path)
    rng = random.Random(2)
    with closing(connect(settings.database_path)) as conn:
        ids = [
            repository.create_syllabus(
                conn,
                client_id="c",
                class_name=f"N{number:03d}Q",
                filename=f"F{number:03d}Q.pdf",
                extraction_model="m",
                prompt_version="v1",
                items=[
                    CleanItem(
                        title=f"T{number:03d}Q title", type="quiz", due_date="2026-09-10", date_text=None, weight=1.0,
                        source_text=f"S{number:03d}Q " + "word " * rng.randint(5, 120),
                        date_was_ambiguous=False, source_verified=True,
                    )
                    for _ in range(rng.randint(3, 40))
                ],
                created_at=clock.to_iso(clock.now_utc()),
            )
            for number in range(40)
        ]
        gone = rng.sample(range(40), 13)
        for number in gone:
            repository.remove_syllabus(
                conn, client_id="c", syllabus_id=ids[number], removed_at=clock.to_iso(clock.now_utc())
            )

    frozen_clock.advance(GRACE)
    erasing.erase_removed(settings)
    data = settings.database_path.read_bytes()
    markers = {int(found) for found in re.findall(rb"[NFTS](\d{3})Q", data)}
    assert markers == set(range(40)) - set(gone)


def test_every_connection_overwrites_deleted_data(tmp_path):
    path = tmp_path / "secure.db"
    init_db(path)
    with closing(connect(path)) as conn:
        assert conn.execute("PRAGMA secure_delete").fetchone()[0] == 1


# ---------------------------------------------------------------------------
# When it runs
# ---------------------------------------------------------------------------
def test_startup_erases_what_came_due_while_the_app_was_down(
    make_client, frozen_clock, sample_syllabus_text, db_path
):
    first = make_client()
    created = upload(first, sample_syllabus_text)
    remove(first, created["syllabus"]["id"])
    frozen_clock.advance(GRACE)
    restarted = make_client()
    assert rows(db_path, "SELECT class_name FROM syllabi") == [("",)]
    assert_not_found(restore(restarted, created["syllabus"]["id"]))


def test_the_running_app_keeps_erasing_even_after_a_failed_pass(make_client, captured_logs, monkeypatch):
    calls: list[int] = []
    third_call = threading.Event()

    def flaky(settings) -> None:
        calls.append(1)
        if len(calls) >= 3:
            third_call.set()
        if len(calls) == 2:
            raise sqlite3.OperationalError("PRIVATE-DETAIL-61b0")

    monkeypatch.setattr(erasing, "erase_removed", flaky)
    make_client(erase_interval_seconds=0.01)
    assert third_call.wait(timeout=10), "the eraser stopped after a failed pass"
    text = captured_logs.text()
    assert "erase_failed error=OperationalError" in text
    assert "PRIVATE-DETAIL" not in text


def test_shutdown_stops_the_eraser(make_settings, fake_extractor, monkeypatch):
    tasks: list = []
    real = erasing.erase_periodically

    async def recording(settings):
        tasks.append(asyncio.current_task())
        await real(settings)

    monkeypatch.setattr(main, "erase_periodically", recording)
    with TestClient(main.create_app(make_settings(), extractor=fake_extractor)) as client:
        client.get("/health")
    [task] = tasks
    assert task.cancelled()


def test_erase_logs_hold_counts_only(
    client, uploaded, class_id, client_id, frozen_clock, make_settings, captured_logs
):
    remove(client, class_id)
    frozen_clock.advance(GRACE)
    erasing.erase_removed(make_settings())
    [record] = [record for record in captured_logs.ours() if record.name == "spartan.erase"]
    assert record.getMessage() == "removed_classes_erased erased=1 dropped=0"
    for value in (client_id, CLASS_NAME, "Quiz 1"):
        assert value not in captured_logs.text()


# ---------------------------------------------------------------------------
# Migration 003 on a database made before it
# ---------------------------------------------------------------------------
def test_upgrading_a_version_2_database_keeps_its_rows(make_client, client_id, db_path):
    db_path.parent.mkdir(parents=True)
    with closing(sqlite3.connect(db_path)) as conn:
        for name in ("001_initial.sql", "002_item_dates.sql"):
            conn.executescript((MIGRATIONS_DIR / name).read_text(encoding="utf-8"))
        conn.execute(
            "INSERT INTO syllabi (client_id, class_name, filename, extraction_model, prompt_version, created_at) "
            "VALUES (?, 'CS 101', 'cs101.pdf', 'm', 'v1', '2026-11-15T21:30:05Z')",
            (client_id,),
        )
        conn.execute(
            "INSERT INTO items (syllabus_id, title, type, due_date, extracted_due_date, date_text, weight, "
            "source_text, date_was_ambiguous, source_verified, status, created_at) VALUES "
            "(1, 'Quiz 1', 'quiz', '2026-09-11', '2026-09-10', NULL, 5, 's', 0, 1, 'edited', '2026-11-15T21:30:05Z')"
        )
        conn.execute("PRAGMA user_version = 2")
        conn.commit()

    client = make_client()
    init_db(db_path)  # a second start must not run it again
    assert rows(db_path, "PRAGMA user_version") == [(3,)]
    assert rows(db_path, "SELECT removed_at FROM syllabi") == [(None,)]
    syllabi, items = everything(client)
    assert [(s["class_name"], s["filename"], s["item_count"]) for s in syllabi] == [("CS 101", "cs101.pdf", 1)]
    assert [(i["title"], i["due_date"], i["extracted_due_date"], i["status"]) for i in items] == [
        ("Quiz 1", "2026-09-11", "2026-09-10", "edited")
    ]
    assert remove(client, 1).status_code == 200
    assert restore(client, 1).status_code == 200
