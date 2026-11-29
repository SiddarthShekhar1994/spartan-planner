import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  baseHours, buildPlan, countdownText, daysUntilFinals, durationText, hoursText, leadDays, todayBlocks, weekDays,
} from '../../frontend/js/plan/build.js';
import { dayNumber } from '../../frontend/js/weeks.js';

const TODAY = { year: 2026, month: 11, day: 17 }; // Tuesday. This week's Monday is Nov 16.
let nextId = 1;
const item = (title, type, due_date, syllabus_id = 1) => ({ id: nextId++, title, type, due_date, syllabus_id, status: 'unchecked' });
const plan = (items, extra = {}) => buildPlan({ items, hours: 12, multiplier: 1, today: TODAY, ...extra });
const sum = (values) => [...values].reduce((total, value) => total + value, 0);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

test('hours and lead days come from the item type', () => {
  assert.deepEqual(['exam', 'quiz', 'essay', 'project', 'homework', 'reading', 'other'].map(baseHours), [8, 2, 6, 6, 1.5, 1.5, 1.5]);
  assert.deepEqual(['exam', 'quiz', 'essay', 'project', 'homework', 'reading', 'other'].map(leadDays), [10, 3, 7, 7, 1, 1, 1]);
  assert.equal(baseHours('mystery'), 1.5);
  assert.equal(leadDays(undefined), 1);
});

test('an exam is spread over the ten days before it', () => {
  const exam = item('Final exam', 'exam', '2026-12-14');
  const result = plan([exam]);
  const days = [...result.daily.keys()].sort((a, b) => a - b);
  assert.equal(days.length, 10);
  assert.equal(days[0], dayNumber({ year: 2026, month: 12, day: 4 }));
  assert.equal(days[9], dayNumber({ year: 2026, month: 12, day: 13 }));
  near(sum([...result.daily.values()].map((blocks) => blocks[0].hours)), 8);
});

test('the multiplier scales every hour, and never reaches below regular time', () => {
  const quiz = item('Quiz 6', 'quiz', '2026-11-19');
  near(sum(plan([quiz], { multiplier: 1.5 }).weeks.map((week) => week.total)), 3);
  near(sum(plan([quiz], { multiplier: 2 }).weeks.map((week) => week.total)), 4);
  near(sum(plan([quiz], { multiplier: 0.5 }).weeks.map((week) => week.total)), 2);
});

test('work that should have started already is squeezed into the days left', () => {
  const exam = item('Midterm', 'exam', '2026-11-20'); // 10 days back is Nov 10; today is Nov 17
  const result = plan([exam]);
  assert.deepEqual([...result.daily.keys()].sort((a, b) => a - b), [17, 18, 19].map((day) => dayNumber({ year: 2026, month: 11, day })));
  near(todayBlocks(result)[0].hours, 8 / 3);
});

test('something due today is today\'s work; past and undated items are left out', () => {
  const dueToday = item('Homework 9', 'homework', '2026-11-17');
  const result = plan([dueToday, item('Old quiz', 'quiz', '2026-11-10'), item('TBA', 'project', null), item('Bad', 'exam', '2026-02-30')]);
  assert.deepEqual(todayBlocks(result).map((block) => block.item.title), ['Homework 9']);
  near(sum(result.weeks.map((week) => week.total)), 1.5);
});

test('today\'s blocks come soonest due first', () => {
  const result = plan([item('Essay', 'essay', '2026-11-23'), item('Quiz', 'quiz', '2026-11-18')]);
  assert.deepEqual(todayBlocks(result).map((block) => block.item.title), ['Quiz', 'Essay']);
});

test('weeks run Monday to Sunday and split hours by class', () => {
  const result = plan([item('Essay', 'essay', '2026-11-25', 1), item('Quiz', 'quiz', '2026-11-19', 2)]);
  // Essay: 6 hrs over Nov 18..24 = 5 days this week (18-22) and 2 next week (23-24).
  near(result.weeks[0].byClass.get(1), (6 / 7) * 5);
  near(result.weeks[1].byClass.get(1), (6 / 7) * 2);
  near(result.weeks[0].byClass.get(2), 2);
  assert.equal(result.weeks[0].start, dayNumber({ year: 2026, month: 11, day: 16 }));
  assert.equal(result.weeks.length, 2, 'empty weeks at the end are dropped');
});

test('a week is chill, busy or over against the free hours', () => {
  const exam = item('Exam', 'exam', '2026-11-23'); // 8 hrs over Nov 17..22: all this week
  assert.equal(plan([exam], { hours: 16 }).weeks[0].state, 'chill');
  assert.equal(plan([exam], { hours: 12 }).weeks[0].state, 'busy');
  assert.equal(plan([exam], { hours: 8 }).weeks[0].state, 'busy', 'exactly the free hours is not over');
  assert.equal(plan([exam], { hours: 7 }).weeks[0].state, 'over');
  assert.equal(plan([exam], { hours: 12 }).crunch, null);
});

test('the crunch is the week furthest over, and the fix is the item that frees the most hours there', () => {
  const items = [
    item('Final exam', 'exam', '2026-12-14', 1), item('Bio final', 'exam', '2026-12-14', 2),
    item('Portfolio', 'project', '2026-12-13', 3), item('Quiz', 'quiz', '2026-12-11', 1),
  ];
  const result = plan(items, { hours: 10 });
  assert.ok(result.crunch, 'a week is over');
  assert.equal(result.crunch.start, dayNumber({ year: 2026, month: 12, day: 7 }));
  assert.equal(result.fix.item.title, 'Portfolio', 'starting it sooner takes the most hours out of that week');

  const spread = plan(items, { hours: 10, early: new Set([result.fix.item.id]) });
  const before = result.weeks.find((week) => week.start === result.crunch.start).total;
  const after = spread.weeks.find((week) => week.start === result.crunch.start).total;
  assert.ok(after < before, 'starting it a week sooner takes hours out of the stacked week');
  near(sum(spread.weeks.map((week) => week.total)), sum(result.weeks.map((week) => week.total)));
});

test('the fix never pushes another week over, and is null when there is no room before the crunch', () => {
  // This week (Nov 16-22) is nearly full with its own work; the stacked week is Nov 30-Dec 6.
  const busyNow = [item('Essay A', 'essay', '2026-11-22'), item('Quiz A', 'quiz', '2026-11-20')];
  const stacked = [item('Exam B', 'exam', '2026-12-06', 2), item('Exam C', 'exam', '2026-12-05', 3), item('Essay D', 'essay', '2026-12-06', 2)];
  const roomy = plan(stacked, { hours: 10 });
  assert.ok(roomy.crunch && roomy.fix, 'with free weeks before it, something can start sooner');

  const full = plan([...busyNow, ...stacked], { hours: 10 });
  assert.ok(full.crunch, 'a week is still over');
  if (full.fix) {
    const after = plan([...busyNow, ...stacked], { hours: 10, early: new Set([full.fix.item.id]) });
    for (const week of after.weeks) {
      const before = full.weeks.find((entry) => entry.start === week.start);
      if (week.start === full.crunch.start) continue;
      assert.ok(before.state === 'over' ? week.total <= before.total + 1e-9 : week.state !== 'over', `week ${week.start} is pushed over`);
    }
  }

  const tight = plan([...busyNow, ...stacked], { hours: 9 });
  assert.ok(tight.crunch);
  assert.equal(tight.fix, null, 'starting any of them sooner would push this week or next week over');

  const tiny = plan([...busyNow, ...stacked], { hours: 4 });
  assert.ok(tiny.crunch);
  assert.equal(tiny.fix, null, 'every week is full, so there is nothing to spread');
});

test('nothing to plan gives one empty week and no crunch', () => {
  const result = plan([]);
  assert.equal(result.weeks.length, 1);
  assert.equal(result.weeks[0].total, 0);
  assert.equal(result.weeks[0].state, 'chill');
  assert.equal(result.crunch, null);
  assert.equal(result.fix, null);
  assert.deepEqual(todayBlocks(result), []);
});

test('the countdown goes to the first final, or the first exam when none is called a final', () => {
  const items = [item('Midterm 2', 'exam', '2026-12-03'), item('Final exam', 'exam', '2026-12-14'), item('Final exam', 'exam', '2026-12-16'), item('Final project', 'project', '2026-12-01')];
  assert.equal(daysUntilFinals(items, TODAY), 27);
  assert.equal(daysUntilFinals([items[0]], TODAY), 16);
  assert.equal(daysUntilFinals([item('Old final', 'exam', '2026-05-20')], TODAY), null);
  assert.equal(daysUntilFinals([], TODAY), null);
});

test('the countdown reads in weeks, then days', () => {
  assert.equal(countdownText(27), '4 weeks until finals.');
  assert.equal(countdownText(14), '2 weeks until finals.');
  assert.equal(countdownText(13), '13 days until finals.');
  assert.equal(countdownText(2), '2 days until finals.');
  assert.equal(countdownText(1), 'Finals start tomorrow.');
  assert.equal(countdownText(0), 'Finals are here.');
  assert.equal(countdownText(null), 'Your plan.');
});

test('hours read as short words', () => {
  assert.equal(durationText(1.5), '1 hr 30 min');
  assert.equal(durationText(2), '2 hrs');
  assert.equal(durationText(0.8), '45 min');
  assert.equal(durationText(0.05), '15 min');
  assert.equal(durationText(8 / 3), '2 hrs 45 min');
  assert.equal(hoursText(20.6), '21 hrs');
  assert.equal(hoursText(1), '1 hr');
  assert.equal(hoursText(0.4), 'under 1 hr');
  assert.equal(hoursText(0), '0 hrs');
});

test('a week of days: hours per day add up to the week, past days are empty, heavy days pass the daily share', () => {
  const items = [item('Final exam', 'exam', '2026-11-26'), item('Quiz', 'quiz', '2026-11-20', 2)];
  const result = plan(items, { hours: 7 }); // a share of 1 hr a day
  near(result.share, 1);
  const days = weekDays(result, result.weeks[0].start);
  assert.equal(days.length, 7);
  assert.deepEqual(days.map((day) => day.past), [true, false, false, false, false, false, false], 'Monday Nov 16 is before Tuesday Nov 17');
  near(sum(days.map((day) => day.total)), result.weeks[0].total);
  const friday = days[4];
  assert.deepEqual(friday.due.map((due) => due.title), ['Quiz']);
  assert.ok(days[2].byClass.get(2) > 0, 'Wednesday holds quiz study, counted for its own class');
  for (const day of days) assert.equal(day.heavy, day.total - 1 >= 0.5);
  assert.ok(days.some((day) => day.heavy), 'the exam and the quiz together pass 1.5 hrs on some day');
});

test('a day is never marked heavy when its rounded hours match the rounded share', () => {
  // 40 free hours: a share of 5.7, shown as "6 hrs a day". An exam over 1 day is 8 hrs; a quiz over 3 is about 0.7.
  const result = plan([item('Big quiz', 'essay', '2026-11-19')], { hours: 40 }); // 6 hrs over Nov 17-18: 3 a day
  for (const day of weekDays(result, result.weeks[0].start)) {
    if (day.heavy) assert.ok(Math.round(day.total) > Math.round(result.share));
  }
  const tight = plan([item('Essay', 'essay', '2026-11-18')], { hours: 40, multiplier: 1.05 }); // 6.3 hrs on Nov 17 alone
  const tuesday = weekDays(tight, tight.weeks[0].start)[1];
  near(tuesday.total, 6.3);
  assert.equal(tuesday.heavy, false, '"6h" next to "6 hrs a day" is not heavy, even though 6.3 passes 5.7 by more than half an hour');
});

test('a day that is due today but before today is never shown as due', () => {
  const result = plan([item('Old quiz', 'quiz', '2026-11-16')]);
  const days = weekDays(result, result.weeks[0].start);
  assert.deepEqual(days[0].due, []);
  assert.equal(days[0].total, 0);
});
