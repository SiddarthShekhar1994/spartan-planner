/**
 * The calendar file (.ics) for the plan. Pure functions: no DOM, no storage, no network.
 *
 * PRIVACY: the study hours in this file come from the extended-time multiplier, so the file is
 * made in the browser and handed straight to the student. It is never sent to the server.
 *
 * What it holds (approved by Sid on 2026-11-28):
 * - One all-day event for each day that has study planned: "Study 4 hrs: BIOL 30 Lab report 4,
 *   CS 146 Midterm", with each class, item and its time in the notes. Reminder at 9 am that day.
 * - One all-day event for each due date: "Due: BIOL 30 Lab report 4". Reminder at 9 am the day before.
 * - Everything from today on. Each event has a fixed ID, so a calendar that supports it updates
 *   the event in place when a new file is imported.
 *
 * Times are floating (no time zone): an all-day event starts at midnight wherever the student is.
 */
import { formatDayLong, formatWeight, typeLabel } from '../format.js';
import { durationText } from './build.js';

const DAY_MS = 86400000;
const MAX_OCTETS = 75; // RFC 5545 line length, without the line break
const STUDY_REMINDER = 'PT9H'; // 9 am on the day
const DUE_REMINDER = '-PT15H'; // 9 am the day before
const UID_HOST = 'spartan-planner';
const encoder = new TextEncoder();

/** A day number (days since 1970-01-01) -> "20261203". */
export function icsDate(day) {
  const date = new Date(day * DAY_MS);
  return `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, '0')}${String(date.getUTCDate()).padStart(2, '0')}`;
}

/** A moment -> "20261128T183000Z". */
function icsStamp(now) {
  return now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** Text for a TEXT value: backslash, semicolon, comma and line breaks escaped. */
export function escapeText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/** One content line folded to 75 octets, never inside a character. Continuation lines start with a space. */
export function fold(line) {
  const parts = [];
  let current = '';
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    const limit = parts.length ? MAX_OCTETS - 1 : MAX_OCTETS;
    if (size + bytes > limit) {
      parts.push(current);
      current = '';
      size = 0;
    }
    current += char;
    size += bytes;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

/** "BIOL 30 Lab report 4", or just the title when the class has no code. */
function named(item, classes) {
  const code = classes.get(item.syllabus_id)?.code;
  return code ? `${code} ${item.title}` : item.title;
}

function event({ uid, day, summary, description, reminder, stamp }) {
  return [
    'BEGIN:VEVENT',
    `UID:${uid}@${UID_HOST}`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${icsDate(day)}`,
    `DTEND;VALUE=DATE:${icsDate(day + 1)}`,
    `SUMMARY:${escapeText(summary)}`,
    `DESCRIPTION:${escapeText(description)}`,
    'TRANSP:TRANSPARENT',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeText(summary)}`,
    `TRIGGER:${reminder}`,
    'END:VALARM',
    'END:VEVENT',
  ];
}

/**
 * The whole calendar file as text, with CRLF line breaks.
 * @param plan     from buildPlan
 * @param classes  Map of syllabus id -> {code, name}
 * @param now      the time the file is made (for DTSTAMP)
 */
export function buildIcs(plan, classes, now = new Date()) {
  const stamp = icsStamp(now);
  // Study days are one per student per day. The student's first class id keeps their IDs apart
  // from anyone else's in the same calendar, and stays the same when the plan changes.
  const owner = Math.min(...classes.keys(), Infinity);
  const ownerTag = Number.isFinite(owner) ? `-${owner}` : '';
  const lines = [];

  const studyDays = [...plan.daily.keys()].filter((day) => day >= plan.today).sort((a, b) => a - b);
  for (const day of studyDays) {
    const blocks = plan.daily.get(day);
    const total = blocks.reduce((sum, block) => sum + block.hours, 0);
    if (total < 0.05) continue;
    const summary = `Study ${durationText(total)}: ${blocks.map(({ item }) => named(item, classes)).join(', ')}`;
    const notes = blocks.map(({ item, hours, due }) => `${named(item, classes)}: ${durationText(hours)}. Due ${formatDayLong(due)}.`);
    lines.push(...event({
      uid: `study-${icsDate(day)}${ownerTag}`, day, summary, reminder: STUDY_REMINDER, stamp,
      description: [...notes, '', 'From Spartan Planner.'].join('\n'),
    }));
  }

  const dueDays = [...plan.dueByDay.keys()].filter((day) => day >= plan.today).sort((a, b) => a - b);
  for (const day of dueDays) {
    for (const item of plan.dueByDay.get(day)) {
      const kind = [typeLabel(item.type), formatWeight(item.weight)].filter(Boolean).join(', ');
      const className = classes.get(item.syllabus_id)?.name;
      const notes = [className ? `${kind}. ${className}.` : `${kind}.`];
      if (item.source_text) notes.push(`From the syllabus: "${item.source_text}"`);
      lines.push(...event({
        uid: `due-${item.id}`, day, summary: `Due: ${named(item, classes)}`, reminder: DUE_REMINDER, stamp,
        description: [...notes, '', 'From Spartan Planner.'].join('\n'),
      }));
    }
  }

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Spartan Planner//Study plan//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Spartan Planner',
    ...lines,
    'END:VCALENDAR',
  ].map(fold).join('\r\n') + '\r\n';
}
