-- A student can remove a class and undo it, so removing only marks the row. The data is erased for
-- good a little later (backend/services/erasing.py).
--
-- removed_at  when the class was removed, ISO 8601 UTC (NULL = not removed)
--
-- An erased class needs no column of its own: its items are deleted, filename is NULL and
-- class_name is '', which no upload or rename can produce. A row with class_name '' can't be
-- restored. It is kept only so the daily upload limit still counts it, and is deleted once
-- created_at is outside the limit's window.
--
-- Never add a column for the extended-time multiplier, free hours, or block durations.

ALTER TABLE syllabi ADD COLUMN removed_at TEXT;
