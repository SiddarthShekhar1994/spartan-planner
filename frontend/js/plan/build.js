/**
 * The backward plan and the crunch check. Pure functions: no DOM, no storage, no network.
 *
 * PRIVACY: this math uses the extended-time multiplier, so it runs in the browser only.
 * Nothing it returns (hours, blocks, week totals) is ever sent to the server.
 *
 * How it plans:
 * - Each item gets the hours the student gave it, or else a number by its type, times the multiplier.
 * - Work starts a set number of days before the due date and is spread evenly over the
 *   days in between. An item started "early" begins a week sooner.
 * - Days are whole numbers (see weeks.js). Weeks run Monday to Sunday.
 * - A week is "over" when its hours pass the student's free hours by half an hour or more,
 *   "chill" at half the free hours or less, and "busy" in between.
 * - A day's share is a seventh of the free hours. A day is "heavy" when its hours pass that
 *   share by half an hour or more (approved by Sid on 2026-11-28), and its whole hours beat the
 *   share's whole hours, so the numbers on screen always agree with the mark.
 */
import { parseDateOnly } from '../format.js';
import { dayNumber, weekStart } from '../weeks.js';

/** Hours of work per item, before the multiplier. Approved by Sid on 2026-11-17 (from the Build 2 prompt). */
export const BASE_HOURS = Object.freeze({ exam: 8, quiz: 2, essay: 6, project: 6, homework: 1.5, reading: 1.5, other: 1.5 });
/** How many days before the due date work starts. */
export const LEAD_DAYS = Object.freeze({ exam: 10, quiz: 3, essay: 7, project: 7, homework: 1, reading: 1, other: 1 });
export const EARLY_EXTRA_DAYS = 7;
export const WEEKS_SHOWN = 5;
const OVER_BY = 0.5;

export const baseHours = (type) => BASE_HOURS[type] ?? BASE_HOURS.other;
export const leadDays = (type) => LEAD_DAYS[type] ?? LEAD_DAYS.other;

/** The day number an item is due, or null when it has no real date. */
export function dueDay(item) {
  const parsed = parseDateOnly(item?.due_date);
  return parsed ? dayNumber(parsed) : null;
}

/**
 * @param {object} input
 * @param {Array}  input.items       items from the server; undated and past ones are left out
 * @param {number} input.hours       free study hours per week
 * @param {number} input.multiplier  extended time: 1, 1.5, 2 ...
 * @param {{year, month, day}} input.today
 * @param {Set<number>} [input.early]  ids of items the student chose to start a week sooner
 * @param {Map<number, number>} [input.itemHours]  item id -> the student's own regular-time hours
 * @returns {{hours, share, multiplier, today, weeks, daily, dueByDay, crunch, fix}}
 *   weeks: [{index, start, total, over, state, byClass: Map(syllabus_id -> hours), byItem: Map(item id -> hours)}]
 *   share: the hours a day can hold, a seventh of the free hours
 *   daily: Map(day number -> [{item, hours}]), soonest due first
 *   dueByDay: Map(day number -> [item]) for every dated item due today or later
 *   crunch: the week furthest over, or null.
 *   fix: {item, hours freed} that would help most to start early, or null when nothing can start
 *   sooner without pushing another week over.
 */
export function buildPlan({ items, hours, multiplier, today, early = new Set(), itemHours = new Map() }) {
  const todayNumber = dayNumber(today);
  const free = Math.max(1, Number(hours) || 1);
  const times = Math.max(1, Number(multiplier) || 1);
  const { weeks, daily, starts } = layout(items, free, times, todayNumber, early, itemHours);
  for (const blocks of daily.values()) blocks.sort((a, b) => a.due - b.due);

  let last = weeks.length - 1;
  while (last > 0 && weeks[last].total < 0.05) last -= 1;
  const shown = weeks.slice(0, last + 1);

  const crunch = shown.filter((week) => week.state === 'over').sort((a, b) => b.over - a.over)[0] ?? null;
  const fix = crunch ? bestFix(crunch, weeks, { items, free, times, todayNumber, early, itemHours, starts }) : null;
  const dueByDay = new Map();
  for (const item of items ?? []) {
    const due = dueDay(item);
    if (due === null || due < todayNumber) continue;
    if (!dueByDay.has(due)) dueByDay.set(due, []);
    dueByDay.get(due).push(item);
  }
  return { hours: free, share: free / 7, multiplier: times, today: todayNumber, weeks: shown, daily, dueByDay, crunch, fix };
}

/**
 * The seven days (Monday to Sunday) of the week that starts on `start`, for the day view.
 * Each: {day, past, total, heavy, byClass: Map(syllabus_id -> hours), blocks: [{item, hours}], due: [item]}.
 * Days before today are `past`: nothing is planned on them.
 */
export function weekDays(plan, start) {
  return Array.from({ length: 7 }, (_, offset) => {
    const day = start + offset;
    const past = day < plan.today;
    const blocks = past ? [] : (plan.daily.get(day) ?? []);
    const byClass = new Map();
    let total = 0;
    for (const { item, hours } of blocks) {
      total += hours;
      byClass.set(item.syllabus_id, (byClass.get(item.syllabus_id) ?? 0) + hours);
    }
    const due = past ? [] : (plan.dueByDay.get(day) ?? []);
    // Heavy only when the rounded hours on screen also beat the rounded share ("6h" is never heavy next to "6 hrs a day").
    const heavy = !past && total - plan.share >= OVER_BY && Math.round(total) > Math.round(plan.share);
    return { day, past, total, heavy, byClass, blocks, due };
  });
}

/** Each item's hours laid out over the days before it, and the totals per week. */
function layout(items, free, times, todayNumber, early, itemHours) {
  const monday = weekStart(todayNumber);
  const weeks = Array.from({ length: WEEKS_SHOWN }, (_, index) => (
    { index, start: monday + index * 7, total: 0, byClass: new Map(), byItem: new Map() }));
  const daily = new Map();
  const starts = new Map();

  for (const item of items ?? []) {
    const due = dueDay(item);
    if (due === null || due < todayNumber) continue;
    const wanted = due - leadDays(item.type) - (early.has(item.id) ? EARLY_EXTRA_DAYS : 0);
    const start = Math.max(wanted, todayNumber);
    starts.set(item.id, { wanted, start, due });
    const days = Math.max(1, due - start); // the days before the due date; the day itself when it is due today
    const perDay = ((itemHours.get(item.id) ?? baseHours(item.type)) * times) / days;
    for (let offset = 0; offset < days; offset += 1) {
      const day = start + offset;
      if (!daily.has(day)) daily.set(day, []);
      daily.get(day).push({ item, hours: perDay, due });
      const week = weeks[Math.floor((day - monday) / 7)];
      if (!week) continue;
      week.total += perDay;
      week.byClass.set(item.syllabus_id, (week.byClass.get(item.syllabus_id) ?? 0) + perDay);
      week.byItem.set(item.id, (week.byItem.get(item.id) ?? 0) + perDay);
    }
  }
  for (const week of weeks) {
    week.over = week.total - free;
    week.state = week.over >= OVER_BY ? 'over' : week.total <= free / 2 ? 'chill' : 'busy';
  }
  return { weeks, daily, starts };
}

/**
 * The item in a stacked week that frees the most hours there when started a week sooner, or null.
 * An item only counts when starting it sooner takes at least half an hour out of the stacked week
 * and pushes no other week over (a week that was already over may not grow). Null means there is
 * no room before the stacked week, and the plan screen says so instead of offering to spread.
 */
function bestFix(week, weeks, { items, free, times, todayNumber, early, itemHours, starts }) {
  const byId = new Map((items ?? []).map((item) => [item.id, item]));
  let best = null;
  for (const id of week.byItem.keys()) {
    const item = byId.get(id);
    // "Can still start sooner" means its usual start day hasn't arrived yet.
    if (!item || early.has(id) || !(starts.get(id)?.wanted > todayNumber)) continue;
    const after = layout(items, free, times, todayNumber, new Set([...early, id]), itemHours).weeks;
    const freed = week.total - after[week.index].total;
    if (freed < OVER_BY) continue;
    const pushesOver = after.some((entry, index) => index !== week.index && (weeks[index].state === 'over'
      ? entry.total > weeks[index].total + 1e-9
      : entry.state === 'over'));
    if (pushesOver) continue;
    if (!best || freed > best.hours) best = { item, hours: freed };
  }
  return best;
}

/** Items the student chose to start early that are still ahead, soonest due first. */
export function startedEarly(items, early, todayNumber) {
  return (items ?? []).filter((item) => early.has(item.id) && dueDay(item) !== null && dueDay(item) >= todayNumber)
    .sort((a, b) => dueDay(a) - dueDay(b));
}

/** Today's blocks, soonest due first. */
export function todayBlocks(plan) {
  return plan.daily.get(plan.today) ?? [];
}

/** Days until the first final (an exam with "final" in its title), else the first exam. Null when there is none ahead. */
export function daysUntilFinals(items, today) {
  const todayNumber = dayNumber(today);
  const exams = (items ?? []).filter((item) => item.type === 'exam').map((item) => ({ item, due: dueDay(item) }))
    .filter(({ due }) => due !== null && due >= todayNumber);
  const finals = exams.filter(({ item }) => /final/i.test(item.title));
  const pool = finals.length ? finals : exams;
  return pool.length ? Math.min(...pool.map(({ due }) => due)) - todayNumber : null;
}

/** "4 weeks until finals." / "9 days until finals." / "Finals start tomorrow." / "Finals are here." / "Your plan." */
export function countdownText(days) {
  if (days === null || days === undefined) return 'Your plan.';
  if (days > 13) return `${Math.round(days / 7)} weeks until finals.`;
  if (days > 1) return `${days} days until finals.`;
  return days === 1 ? 'Finals start tomorrow.' : 'Finals are here.';
}

/** 1.5 -> "1 hr 30 min". Rounded to 15 minutes, never less than 15. */
export function durationText(hours) {
  const minutes = Math.max(15, Math.round(((Number(hours) || 0) * 60) / 15) * 15);
  const whole = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [whole ? `${whole} ${whole === 1 ? 'hr' : 'hrs'}` : '', rest ? `${rest} min` : ''].filter(Boolean).join(' ');
}

/** 20.6 -> "21 hrs", 0.4 -> "under 1 hr". */
export function hoursText(hours) {
  const rounded = Math.round(hours);
  if (hours > 0 && rounded < 1) return 'under 1 hr';
  return `${rounded} ${rounded === 1 ? 'hr' : 'hrs'}`;
}
