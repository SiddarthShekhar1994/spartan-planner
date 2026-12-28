/**
 * The pieces of the plan screen: the "Up next" card, the crunch warning (or the calm note),
 * and the "Your weeks" chart. These only build DOM. Loading, storage and the math are in
 * plan.js and plan/build.js.
 *
 * `classes` is a Map of syllabus id -> {code, name, color}.
 */
import { formatLongDate, formatShortDay, formatWeekWords } from '../format.js';
import { el, icon } from '../icons.js';
import { durationText, hoursText } from '../plan/build.js';

const VERBS = { exam: 'Study for', quiz: 'Study for', essay: 'Write', project: 'Work on', homework: 'Do', reading: 'Read', other: 'Work on' };

const key = (letter) => el('kbd', { class: 'key', 'aria-hidden': 'true' }, letter);

function todayDots(doneCount, total) {
  if (!total) return null;
  return el('span', { class: 'today-dots', role: 'img', 'aria-label': `${doneCount} of ${total} done today` },
    Array.from({ length: total }, (_, index) => el('span', { class: index < doneCount ? 'is-on' : '' })));
}

/**
 * The one thing to do now, under its class tab. With nothing left, a quiet "done for today".
 * @param view {block, doneCount, total, canReset, entering}
 * @param on   {done, notToday, reset}
 */
export function nextCard(view, classes, on) {
  const { block, doneCount, total } = view;
  const cardClass = view.entering ? 'card next is-in' : 'card next';
  const eyebrow = el('p', { class: 'eyebrow' }, el('span', {}, 'Up next · today'), todayDots(doneCount, total));
  if (!block) {
    const line = doneCount ? `${doneCount} ${doneCount === 1 ? 'thing' : 'things'} done. That counts.` : 'Nothing else is planned today.';
    return el('div', { class: 'next-wrap' },
      el('div', { class: 'tab tab-new' }, 'Today'),
      el('div', { class: cardClass, id: 'next-card' }, eyebrow,
        el('h2', { class: 'task', id: 'next-title', tabindex: '-1' }, "You're done for today."),
        el('p', { class: 'next-due' }, line),
        view.canReset ? el('div', { class: 'actions' },
          el('button', { type: 'button', class: 'btn btn-secondary', onclick: on.reset }, 'Bring today back')) : null));
  }
  const { item, hours } = block;
  const klass = classes.get(item.syllabus_id);
  return el('div', { class: 'next-wrap' },
    el('div', { class: 'tab', title: klass?.name, style: klass?.color ? { '--class-color': klass.color } : {} }, klass?.code ?? 'Your class'),
    el('div', { class: cardClass, id: 'next-card' }, eyebrow,
      el('h2', { class: 'task', id: 'next-title', tabindex: '-1' }, `${VERBS[item.type] ?? VERBS.other} ${item.title}`),
      el('p', { class: 'time' }, durationText(hours)),
      el('p', { class: 'next-due' }, `${item.title} is ${formatLongDate(item.due_date)}.`),
      el('div', { class: 'actions' },
        el('button', { type: 'button', class: 'btn btn-primary', id: 'next-done', 'aria-keyshortcuts': 'D', onclick: on.done }, 'Done', key('D')),
        el('button', { type: 'button', class: 'btn btn-secondary', id: 'next-later', 'aria-keyshortcuts': 'N', onclick: on.notToday }, 'Not today', key('N')))));
}

/**
 * "Hey! Dec 7 to 13 is stacked." with the hours against the hours free, that week's days, and
 * one action. The action is "Spread it out for me" when an item can start sooner without
 * pushing another week over. When none can, it says so and points to the hours setting instead.
 * With nothing stacked, a calm note with this week's days. Both end with what was started early.
 * @param on     {spread(item, week), moveBack(item)}
 * @param days   the day view for the stacked week (or this week), from day-view.js
 * @param early  the upcoming items the student started early
 */
export function crunchBox(plan, classes, on, days, early = []) {
  const week = plan.crunch;
  if (!week) {
    return el('section', { class: 'calm', 'aria-labelledby': 'crunch-h' },
      el('p', { id: 'crunch-h', tabindex: '-1' }, el('b', {}, 'No stacked weeks.'), ` Everything fits in your ${hoursText(plan.hours)}.`),
      days, earlyList(early, classes, on));
  }
  const fix = plan.fix;
  const heading = el('h2', { id: 'crunch-h', tabindex: '-1' }, `Hey! ${formatWeekWords(week.start)} is stacked.`);
  const load = el('p', {}, `${hoursText(week.total)} of work, ${hoursText(plan.hours)} free.`);
  if (!fix) {
    return el('section', { class: 'crunch', 'aria-labelledby': 'crunch-h' }, heading, load, days,
      el('p', {}, "Every week before it is full too, so I can't spread this out.",
        ' If you can free up more time that week, update your hours.'),
      el('a', { class: 'btn btn-secondary btn-sm', href: '#/hours' }, 'Change my hours'), earlyList(early, classes, on));
  }
  const code = classes.get(fix.item.syllabus_id)?.code;
  const name = code ? `${code}'s ${fix.item.title}` : fix.item.title;
  return el('section', { class: 'crunch', 'aria-labelledby': 'crunch-h' }, heading, load, days,
    el('p', {}, `Starting ${name} early would help most.`),
    el('button', { type: 'button', class: 'btn btn-secondary btn-sm', id: 'spread', onclick: () => on.spread(fix.item, week) }, 'Spread it out for me'),
    earlyList(early, classes, on));
}

/** "Started early": each upcoming item that starts a week sooner, with a way to move it back. */
function earlyList(items, classes, on) {
  if (!items.length) return null;
  return el('div', { class: 'early' },
    el('h3', {}, 'Started early'),
    el('ul', {}, items.map((item) => {
      const code = classes.get(item.syllabus_id)?.code;
      const name = code ? `${code} ${item.title}` : item.title;
      return el('li', {},
        el('span', {}, `${name} starts a week early`),
        el('button', { type: 'button', class: 'btn btn-link btn-sm', id: `early-${item.id}`, onclick: () => on.moveBack(item) },
          'Move it back', el('span', { class: 'visually-hidden' }, `: ${name}`)));
    })));
}

function stateLabel(week) {
  if (week.state === 'over') return el('span', { class: 'st is-over' }, icon('alert'), `${hoursText(week.over)} over`);
  return el('span', { class: 'st' }, week.state === 'chill' ? 'Chill' : 'Busy');
}

/**
 * Hours per week, stacked by class, with a dashed line at the free hours. Each week also says it
 * in words, and is a button that opens that week's days underneath.
 * @param open  {start: the open week's Monday or null, days: its day view or null}
 * @param on    {pickWeek(start)}
 */
export function weeksChart(plan, classes, open, on) {
  const top = Math.max(plan.hours, ...plan.weeks.map((week) => week.total)) * 1.18;
  const percent = (value, of) => `${((value / of) * 100).toFixed(1)}%`;
  const order = [...classes.keys()].sort((a, b) => a - b);
  const bars = plan.weeks.map((week) => el('div', { class: 'bar', style: { height: percent(week.total, top) } },
    order.filter((id) => (week.byClass.get(id) ?? 0) > 0.05).map((id) => el('span', {
      style: { height: percent(week.byClass.get(id), week.total), background: classes.get(id).color },
    }))));
  const labels = plan.weeks.map((week) => {
    const isOpen = open.start === week.start;
    return el('li', {}, el('button', {
      type: 'button',
      class: `wk${isOpen ? ' is-open' : ''}`,
      id: `week-${week.start}`,
      'aria-expanded': String(isOpen),
      'aria-controls': isOpen ? 'week-days' : null,
      onclick: () => on.pickWeek(week.start),
    },
    el('b', {}, week.index === 0 ? 'This wk' : formatShortDay(week.start)), stateLabel(week),
    el('span', { class: 'muted' }, hoursText(week.total))));
  });
  const used = order.filter((id) => plan.weeks.some((week) => (week.byClass.get(id) ?? 0) > 0.05));
  return el('section', { class: 'card chart', 'aria-labelledby': 'weeks-h' },
    el('h2', { id: 'weeks-h' }, 'Your weeks'),
    el('div', { class: 'bars', 'aria-hidden': 'true' }, bars,
      el('i', { class: 'free-line', style: { bottom: percent(plan.hours, top) } }, el('em', {}, `${hoursText(plan.hours)} free`))),
    el('ul', { class: 'wlabels' }, labels),
    el('p', { class: 'wk-hint' }, 'Pick a week to see its days.'),
    el('ul', { class: 'legend' }, used.map((id) => el('li', {},
      el('span', { class: 'sq', style: { background: classes.get(id).color } }), classes.get(id).code))),
    open.days ? el('div', { class: 'week-days', id: 'week-days' },
      el('h3', { class: 'week-days-h' }, `${formatWeekWords(open.start)}`), open.days) : null);
}

/**
 * "Put it in your calendar": one button that saves the calendar file, and how to import it.
 * @param on  {download}
 */
export function exportBox(on) {
  return el('section', { class: 'card export', 'aria-labelledby': 'export-h' },
    el('h2', { id: 'export-h' }, 'Put it in your calendar'),
    el('p', { class: 'muted' }, 'One event a day with your study time, plus every due date. Each one has a reminder.'),
    el('button', { type: 'button', class: 'btn btn-secondary', id: 'export-ics', onclick: on.download }, 'Download calendar file'),
    el('ol', { class: 'export-steps' },
      el('li', {}, el('b', {}, 'Google Calendar: '), 'add a new calendar called Spartan Planner. Then go to Settings, Import & export, and import the file into it.'),
      el('li', {}, el('b', {}, 'Apple Calendar or Outlook: '), 'open the file and pick a calendar for it.')),
    el('p', { class: 'muted export-note' }, 'Changed your plan? Delete the Spartan Planner calendar and import a new file.'));
}
