import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { saveItem } from '../../frontend/js/api.js';
import { openEdit, readEdit, reverseOf, setField } from '../../frontend/js/item-edit.js';
import { buildPlan, startedEarly } from '../../frontend/js/plan/build.js';
import { cleanItemHours, ITEM_HOURS_KEY, readItemHours, saveItemHours } from '../../frontend/js/plan/item-hours.js';
import { classRemoval } from '../../frontend/js/screens/class-removal.js';
import { foundText } from '../../frontend/js/screens/upload-rows.js';
import { dayNumber } from '../../frontend/js/weeks.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const source = (...path) => readFileSync(join(ROOT, 'frontend', 'js', ...path), 'utf8');
const TODAY = { year: 2026, month: 11, day: 17 };
const exam = { id: 1, syllabus_id: 1, title: 'Midterm', type: 'exam', due_date: '2026-11-27', weight: 20, status: 'unchecked' };
const sum = (values) => [...values].reduce((total, value) => total + value, 0);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

function fakeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)), data };
}

/* ---------- Hours kept in the browser ---------- */

test('item hours are 0.25 to 60, in quarter hours', () => {
  for (const [value, expected] of [['0.25', 0.25], [1.5, 1.5], ['60', 60], [' 3 ', 3]]) assert.equal(cleanItemHours(value), expected);
  for (const bad of [0, 0.1, 1.1, 60.25, -2, '', '  ', null, undefined, 'two', NaN, Infinity]) assert.equal(cleanItemHours(bad), null);
});

test('item hours come back as a Map, and damaged or blocked storage does not break anything', () => {
  const storage = fakeStorage();
  assert.equal(readItemHours(storage).size, 0);
  saveItemHours(new Map([[4, 2.5], [9, 12]]), storage);
  assert.deepEqual([...readItemHours(storage)], [[4, 2.5], [9, 12]]);
  for (const damaged of ['{', '5', '{"4":2}', '"x"']) assert.equal(readItemHours(fakeStorage({ [ITEM_HOURS_KEY]: damaged })).size, 0);
  const mixed = fakeStorage({ [ITEM_HOURS_KEY]: JSON.stringify([[1, 2], [2, 99], ['3', 1], null, [4]]) });
  assert.deepEqual([...readItemHours(mixed)], [[1, 2]]);
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(readItemHours(broken).size, 0);
  assert.doesNotThrow(() => saveItemHours(new Map([[1, 1]]), broken));
});

/* ---------- The plan with the student's own hours ---------- */

test('the student\'s hours replace the usual ones, with extended time on top', () => {
  const total = (extra) => sum(buildPlan({ items: [exam], hours: 12, multiplier: 1, today: TODAY, ...extra }).weeks.map((week) => week.total));
  near(total({}), 8);
  near(total({ itemHours: new Map([[1, 3]]) }), 3);
  near(total({ itemHours: new Map([[1, 3]]), multiplier: 1.5 }), 4.5);
  near(total({ itemHours: new Map([[99, 3]]) }), 8);
});

test('the fix is worked out from the student\'s hours', () => {
  const big = (id, title, type) => ({ id, syllabus_id: 1, title, type, due_date: '2026-12-13' });
  const items = [big(1, 'Final exam', 'exam'), big(2, 'Portfolio', 'project'), big(3, 'Lab', 'homework')];
  const planFor = (itemHours) => buildPlan({ items, hours: 14, multiplier: 1, today: TODAY, itemHours });
  assert.equal(planFor(new Map()).crunch, null, 'the usual hours fit');
  const lab = planFor(new Map([[3, 20]])).fix;
  assert.equal(lab.item.title, 'Lab');
  near(lab.hours, 5); // 2 of its 8 early days fall before the stacked week
  assert.equal(planFor(new Map([[2, 20]])).fix.item.title, 'Portfolio');
});

test('started early lists only upcoming, dated items that are still there', () => {
  const items = [
    { id: 1, due_date: '2026-12-10' }, { id: 2, due_date: '2026-11-16' }, { id: 3, due_date: null },
    { id: 4, due_date: '2026-11-17' }, { id: 5, due_date: '2026-12-01' },
  ];
  const listed = startedEarly(items, new Set([1, 2, 3, 4, 42]), dayNumber(TODAY));
  assert.deepEqual(listed.map((item) => item.id), [4, 1]);
});

/* ---------- The edit form ---------- */

test('the form starts with the usual hours, which follow the type until the student sets their own', () => {
  const edit = openEdit(exam);
  assert.deepEqual(edit.values, { date: '2026-11-27', type: 'exam', weight: '20', hours: '8' });
  setField(edit, 'type', 'quiz');
  assert.equal(edit.values.hours, '2');
  setField(edit, 'hours', '5');
  setField(edit, 'type', 'essay');
  assert.equal(edit.values.hours, '5', 'typed hours stay');

  const own = openEdit(exam, 3);
  setField(own, 'type', 'quiz');
  assert.equal(own.values.hours, '3', 'hours set before stay');
  assert.equal(openEdit({ ...exam, weight: null }).values.weight, '');
});

test('save sends only what changed, and keeps hours out of the request', () => {
  const read = (fields, override = null) => {
    const edit = openEdit(exam, override);
    for (const [name, value] of Object.entries(fields)) setField(edit, name, value);
    return readEdit(exam, edit);
  };
  assert.deepEqual(read({}), { change: {}, hours: null, hoursChanged: false });
  assert.deepEqual(read({ date: '2026-12-01' }).change, { dueDate: '2026-12-01' });
  assert.deepEqual(read({ weight: '' }).change, { weight: null });
  assert.deepEqual(read({ weight: '12.555', type: 'quiz' }).change, { type: 'quiz', weight: 12.56 });
  assert.deepEqual(read({ hours: '4' }), { change: {}, hours: 4, hoursChanged: true });
  assert.deepEqual(read({ hours: '8' }, 4), { change: {}, hours: null, hoursChanged: true }, 'the usual number clears the override');
  assert.deepEqual(read({}, 4), { change: {}, hours: 4, hoursChanged: false });
});

test('each bad field gets its own error', () => {
  const edit = openEdit(exam);
  for (const [name, value] of [['date', ''], ['weight', '101'], ['hours', '1.1']]) setField(edit, name, value);
  assert.deepEqual(Object.keys(readEdit(exam, edit).errors), ['date', 'weight', 'hours']);
  for (const weight of ['0', '-5', 'lots']) {
    const other = openEdit(exam);
    setField(other, 'weight', weight);
    assert.equal(readEdit(exam, other).errors.weight, 'Pick a number up to 100, or leave it empty.');
  }
});

test('undo puts back only what the save changed', () => {
  assert.deepEqual(reverseOf(exam, { type: 'quiz', weight: null }), { type: 'exam', weight: 20 });
  assert.deepEqual(reverseOf(exam, { dueDate: '2026-12-01' }), { dueDate: '2026-11-27' });
});

/* ---------- Privacy: hours never go to the server ---------- */

test('no request carries hours: not the one the form builds, and not through api.js', async (t) => {
  const sent = [];
  globalThis.window = { localStorage: fakeStorage() };
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    sent.push({ path, ...options });
    return { ok: true, status: 200, text: async () => JSON.stringify({ item: exam }) };
  });
  t.after(() => delete globalThis.window);

  const edit = openEdit(exam);
  setField(edit, 'type', 'quiz');
  setField(edit, 'hours', '37.25');
  const { change, hours } = readEdit(exam, edit);
  assert.equal(hours, 37.25);
  await saveItem(exam.id, change);
  await saveItem(exam.id, { ...change, hours, itemHours: hours }); // even if a caller passed them
  for (const request of sent) {
    assert.deepEqual(JSON.parse(request.body), { type: 'quiz' });
    assert.equal(/37\.25|hours/i.test(`${request.path} ${request.body} ${JSON.stringify(request.headers)}`), false);
  }
  assert.equal(sent.length, 2);
  assert.equal(/hours/i.test(source('api.js')), false, 'api.js mentions hours');
  for (const path of [['plan', 'item-hours.js'], ['item-edit.js']]) {
    assert.equal(/from\s+['"][^'"]*api\.js|fetch\(|XMLHttpRequest|sendBeacon/.test(source(...path)), false, `${path.join('/')} can reach the server`);
  }
});

/* ---------- Removing a class ---------- */

function removalRig({ removeFails = false } = {}) {
  const calls = [];
  const rows = [{ syllabus: { id: 7, class_name: 'CS 146' } }];
  const toasts = [];
  let finish;
  const removal = classRemoval({
    takeOut: (row) => { rows.splice(rows.indexOf(row), 1); return 0; },
    putBack: (row, index) => rows.splice(index, 0, row),
  }, {
    remove: () => new Promise((resolve, reject) => {
      finish = () => (removeFails ? reject(new Error('down')) : resolve());
    }),
    restore: async (id) => { calls.push(`restore ${id}`); return { id, class_name: 'CS 146' }; },
    notify: (message, undo) => toasts.push({ message, undo }),
  });
  return { removal, rows, toasts, calls, finish: () => finish() };
}

test('undo waits for the removal to finish before it restores the class', async () => {
  const rig = removalRig();
  rig.removal.remove(rig.rows[0]);
  assert.equal(rig.rows.length, 0, 'gone at once');
  assert.equal(rig.removal.isRemoved(7), true, 'a refreshed list must not bring it back');
  assert.equal(rig.toasts[0].message, 'Removed CS 146.');
  const undone = rig.toasts[0].undo();
  await Promise.resolve();
  assert.deepEqual(rig.calls, []);
  rig.finish();
  await undone;
  assert.deepEqual(rig.calls, ['restore 7']);
  assert.equal(rig.rows.length, 1);
  assert.equal(rig.removal.isRemoved(7), false);
});

test('a removal that fails puts the class back and says so', async (t) => {
  t.mock.method(console, 'error', () => {});
  const rig = removalRig({ removeFails: true });
  rig.removal.remove(rig.rows[0]);
  const undone = rig.toasts[0].undo();
  rig.finish();
  await undone;
  assert.equal(rig.rows.length, 1);
  assert.equal(rig.removal.isRemoved(7), false);
  assert.match(rig.toasts[1].message, /^I couldn't remove CS 146\./);
  assert.deepEqual(rig.calls, [], 'nothing to restore');
});

/* ---------- The row's line on the upload screen ---------- */

test('a read class says how many dates it has and how many still need one', () => {
  const text = (dated_count, needs_date_count) => foundText({ item_count: dated_count + needs_date_count, dated_count, needs_date_count });
  assert.equal(text(7, 4), '7 dates found, 4 need one from you');
  assert.equal(text(7, 1), '7 dates found, 1 needs one from you');
  assert.equal(text(1, 0), '1 date found');
  assert.equal(text(7, 0), '7 dates found');
  assert.equal(text(0, 4), '4 need a date from you');
  assert.equal(text(0, 1), '1 needs a date from you');
  assert.match(text(0, 0), /^No dates found/);
});
