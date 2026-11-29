/**
 * The day view: the seven days of one week as small bars against a day's share of the free
 * hours (a dashed line). Each day is a button that opens what is due that day and what to
 * study. It sits in the crunch warning (the stacked week, or this week when nothing is
 * stacked) and under "Your weeks" (any week the student taps).
 *
 * Only builds DOM. The math is weekDays() in plan/build.js, and it never leaves the browser.
 */
import { formatDayLong, formatDayNumberParts } from '../format.js';
import { el, icon } from '../icons.js';
import { durationText, hoursText, weekDays } from '../plan/build.js';

/** Hours under a day's bar, short enough for seven columns on a phone: "Free", "<1h", "4h". */
function dayHours(total) {
  if (total < 0.05) return 'Free';
  const rounded = Math.round(total);
  return rounded < 1 ? '<1h' : `${rounded}h`;
}

function chip(klass) {
  return el('span', { class: 'chip', title: klass?.name, style: klass?.color ? { '--class-color': klass.color } : {} }, klass?.code ?? 'Class');
}

/**
 * @param plan     from buildPlan
 * @param start    the week's Monday (a day number)
 * @param classes  Map of syllabus id -> {code, name, color}
 * @param view     {id: a prefix for element ids, open: the open day number or null, level: heading level of the open day}
 * @param on       {pick(day)}: a day button was pressed (it opens, or closes when it was open)
 */
export function dayView(plan, start, classes, view, on) {
  const days = weekDays(plan, start);
  const top = Math.max(plan.share, ...days.map((day) => day.total)) * 1.18;
  const percent = (value, of) => `${((value / of) * 100).toFixed(1)}%`;
  const order = [...classes.keys()].sort((a, b) => a - b);
  const panelId = `${view.id}-day-detail`;
  const open = days.find((day) => day.day === view.open && !day.past) ?? null;

  const cells = days.map((day) => {
    const parts = formatDayNumberParts(day.day);
    const isOpen = open?.day === day.day;
    const said = day.past
      ? `${formatDayLong(day.day)}, already passed`
      : [`${formatDayLong(day.day)}: ${day.total < 0.05 ? 'nothing planned' : hoursText(day.total)}`,
        day.due.length ? `${day.due.length} due` : '', day.heavy ? 'heavy' : ''].filter(Boolean).join(', ');
    const bar = el('span', { class: 'dbar', style: { height: percent(day.total, top) } },
      order.filter((id) => (day.byClass.get(id) ?? 0) > 0.05).map((id) => el('span', {
        style: { height: percent(day.byClass.get(id), day.total), background: classes.get(id)?.color ?? 'var(--line-strong)' },
      })));
    return el('li', {},
      el('button', {
        type: 'button',
        class: `day${day.heavy ? ' is-heavy' : ''}${isOpen ? ' is-open' : ''}`,
        id: `${view.id}-day-${day.day}`,
        disabled: day.past,
        'aria-expanded': day.past ? null : String(isOpen),
        'aria-controls': isOpen ? panelId : null,
        'aria-label': said,
        onclick: () => on.pick(day.day),
      },
      el('span', { class: 'dname', 'aria-hidden': 'true' }, parts.weekday),
      el('span', { class: 'dnum', 'aria-hidden': 'true' }, parts.day),
      el('span', { class: 'dplot', 'aria-hidden': 'true' }, bar),
      el('span', { class: 'dflag', 'aria-hidden': 'true' }, day.heavy ? icon('alert') : null),
      el('span', { class: 'dhrs', 'aria-hidden': 'true' }, day.past ? '–' : dayHours(day.total)),
      el('span', { class: 'ddue', 'aria-hidden': 'true' }, day.due.length ? `${day.due.length} due` : '')));
  });

  return el('div', { class: 'days-wrap', style: { '--share': percent(plan.share, top) } },
    el('ol', { class: 'days', 'aria-label': 'Hours per day' }, cells),
    el('p', { class: 'days-key' },
      el('span', { class: 'key-line', 'aria-hidden': 'true' }), `${hoursText(plan.share)} a day`,
      el('span', { class: 'key-heavy' }, icon('alert'), `Heavy: more than ${hoursText(plan.share)}`)),
    open ? dayDetail(open, plan, classes, panelId, view.level ?? 3) : null);
}

/** What is due on the open day, and what to study on it. */
function dayDetail(day, plan, classes, panelId, level) {
  const heading = (text) => el(`h${Math.min(level + 1, 6)}`, { class: 'dopen-h' }, text);
  const due = day.due.map((item) => el('li', {}, chip(classes.get(item.syllabus_id)), el('span', { class: 'dopen-title' }, item.title)));
  const study = day.blocks.map(({ item, hours }) => el('li', {},
    chip(classes.get(item.syllabus_id)), el('span', { class: 'dopen-title' }, item.title),
    el('span', { class: 'dopen-time' }, durationText(hours))));
  return el('section', { class: 'dopen', id: panelId, 'aria-labelledby': `${panelId}-h` },
    el(`h${level}`, { id: `${panelId}-h`, class: 'dopen-day' }, formatDayLong(day.day)),
    el('p', { class: 'dopen-sum' }, day.total < 0.05 ? 'Nothing planned. A free day.' : `${hoursText(day.total)} planned.`,
      day.heavy ? el('span', { class: 'key-heavy' }, icon('alert'), `Heavy. Your share is ${hoursText(plan.share)} a day.`) : null),
    due.length ? [heading('Due'), el('ul', { class: 'dopen-list' }, due)] : null,
    study.length ? [heading('Study'), el('ul', { class: 'dopen-list' }, study)] : null);
}
