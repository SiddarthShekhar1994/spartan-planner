import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildPlan } from '../../frontend/js/plan/build.js';
import { buildIcs, escapeText, fold, icsDate } from '../../frontend/js/plan/ics.js';
import { dayNumber } from '../../frontend/js/weeks.js';

const TODAY = { year: 2026, month: 11, day: 17 }; // Tuesday
const NOW = new Date(Date.UTC(2026, 10, 17, 18, 30, 5));
const classes = new Map([
  [3, { code: 'BIOL 30', name: 'BIOL 30: Principles of Biology' }],
  [5, { code: 'CS 146', name: 'CS 146: Data Structures' }],
]);
let nextId = 1;
const item = (title, type, due_date, syllabus_id = 3, extra = {}) => ({ id: nextId++, title, type, due_date, syllabus_id, status: 'unchecked', ...extra });

/** The file's events, each as a map of property name -> value (lines unfolded and split on the first colon). */
function events(text) {
  const lines = text.replace(/\r\n /g, '').split('\r\n');
  const found = [];
  let current = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') current = { alarm: {} };
    else if (line === 'END:VEVENT') { found.push(current); current = null; }
    else if (current) {
      const at = line.indexOf(':');
      const name = line.slice(0, at);
      const target = current.inAlarm ? current.alarm : current;
      if (line === 'BEGIN:VALARM') current.inAlarm = true;
      else if (line === 'END:VALARM') current.inAlarm = false;
      else target[name] = line.slice(at + 1);
    }
  }
  return found;
}

test('dates and text are written the way calendar files want them', () => {
  assert.equal(icsDate(dayNumber({ year: 2026, month: 12, day: 3 })), '20261203');
  assert.equal(escapeText('Read ch. 4; then, quiz\\notes\nnext'), 'Read ch. 4\\; then\\, quiz\\\\notes\\nnext');
});

test('long lines fold at 75 octets and never split a character', () => {
  const line = `SUMMARY:${'é'.repeat(60)}`;
  const folded = fold(line);
  const parts = folded.split('\r\n');
  assert.ok(parts.length > 1);
  for (const part of parts) assert.ok(new TextEncoder().encode(part).length <= 75, part);
  assert.equal(folded.replace(/\r\n /g, ''), line);
  assert.equal(fold('SHORT:line'), 'SHORT:line');
});

test('one all-day study event per day and one due event per item, each with a reminder', () => {
  const quiz = item('Quiz 6', 'quiz', '2026-11-20', 5, { weight: 5, source_text: 'Quiz 6 is on Friday, Nov 20.' });
  const lab = item('Lab report 4', 'project', '2026-11-24');
  const plan = buildPlan({ items: [quiz, lab], hours: 12, multiplier: 1.5, today: TODAY });
  const text = buildIcs(plan, classes, NOW);
  assert.ok(text.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(text.endsWith('END:VCALENDAR\r\n'));
  assert.ok(!/[^\r]\n/.test(text), 'every line ends in CRLF');

  const all = events(text);
  const study = all.filter((entry) => entry.SUMMARY.startsWith('Study'));
  const due = all.filter((entry) => entry.SUMMARY.startsWith('Due'));
  assert.equal(due.length, 2);
  // The quiz is studied Nov 17-19, the lab Nov 17-23: seven study days from today.
  assert.equal(study.length, 7);
  assert.equal(study[0]['DTSTART;VALUE=DATE'], '20261117');
  assert.equal(study[0]['DTEND;VALUE=DATE'], '20261118');
  assert.equal(study[0].SUMMARY, 'Study 2 hrs 15 min: CS 146 Quiz 6\\, BIOL 30 Lab report 4', 'soonest due first, hours include the extended time');
  assert.match(study[0].DESCRIPTION, /CS 146 Quiz 6: 1 hr\. Due Friday\\, November 20\./);
  assert.equal(study[0].alarm.TRIGGER, 'PT9H');
  assert.equal(study[0].alarm.ACTION, 'DISPLAY');

  const quizDue = due.find((entry) => entry.SUMMARY === 'Due: CS 146 Quiz 6');
  assert.equal(quizDue['DTSTART;VALUE=DATE'], '20261120');
  assert.equal(quizDue.alarm.TRIGGER, '-PT15H', '9 am the day before');
  assert.equal(quizDue.UID, `due-${quiz.id}@spartan-planner`);
  assert.match(quizDue.DESCRIPTION, /^Quiz\\, 5%\. CS 146: Data Structures\.\\nFrom the syllabus: "Quiz 6 is on Friday\\, Nov 20\."/);
  for (const entry of all) assert.equal(entry.DTSTAMP, '20261117T183005Z');
});

test('event ids stay the same when the plan changes, so a new file updates the old events', () => {
  const exam = item('Midterm', 'exam', '2026-11-27', 5);
  const uids = (hours, multiplier) => events(buildIcs(buildPlan({ items: [exam], hours, multiplier, today: TODAY }), classes, NOW))
    .map((entry) => entry.UID);
  assert.deepEqual(uids(12, 1), uids(20, 2));
  assert.ok(uids(12, 1).every((uid) => /^(study-\d{8}-3|due-\d+)@spartan-planner$/.test(uid)), 'study ids carry the first class id');
});

test('past, undated and nothing-to-plan give no events', () => {
  const plan = buildPlan({ items: [item('Old quiz', 'quiz', '2026-11-10'), item('TBA', 'project', null)], hours: 12, multiplier: 1, today: TODAY });
  const text = buildIcs(plan, classes, NOW);
  assert.equal(events(text).length, 0);
  assert.match(text, /X-WR-CALNAME:Spartan Planner/);
  assert.equal(events(buildIcs(buildPlan({ items: [], hours: 12, multiplier: 1, today: TODAY }), new Map(), NOW)).length, 0);
});

test('an item whose class is gone still gets a plain title', () => {
  const plan = buildPlan({ items: [item('Essay 2', 'essay', '2026-11-19', 99)], hours: 12, multiplier: 1, today: TODAY });
  const due = events(buildIcs(plan, classes, NOW)).find((entry) => entry.SUMMARY.startsWith('Due'));
  assert.equal(due.SUMMARY, 'Due: Essay 2');
  assert.match(due.DESCRIPTION, /^Essay\./);
});
