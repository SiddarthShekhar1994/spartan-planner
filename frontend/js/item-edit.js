/**
 * The edit form's values: what it starts with, how typing changes them, and what Save has to
 * do. Pure functions: no DOM, no storage, no network.
 *
 * PRIVACY: hours are answered apart from `change`. Only `change` is ever sent to the server.
 */
import { baseHours } from './plan/build.js';
import { cleanItemHours } from './plan/item-hours.js';

const EDIT_ERRORS = {
  date: 'Pick a date first.',
  weight: 'Pick a number up to 100, or leave it empty.',
  hours: 'Pick 0.25 to 60 hours, in quarter hours like 1.5.',
};

/** A fresh form for one item. `override` is the hours the student set before, or null. */
export function openEdit(item, override = null) {
  return {
    id: item.id,
    override,
    hoursTyped: false,
    errors: {},
    values: {
      date: item.due_date,
      type: item.type,
      weight: String(item.weight ?? ''),
      hours: String(override ?? baseHours(item.type)),
    },
  };
}

/** Keep what was just typed. Hours the student never set or typed follow the type. */
export function setField(edit, name, value) {
  edit.values[name] = value;
  delete edit.errors[name];
  delete edit.errors.form;
  if (name === 'hours') edit.hoursTyped = true;
  if (name === 'type' && !edit.hoursTyped && edit.override === null) {
    edit.values.hours = String(baseHours(value));
    delete edit.errors.hours;
  }
}

/** null for an empty field, undefined for something that isn't a usable percent. */
function cleanWeight(text) {
  if (text.trim() === '') return null;
  const weight = Math.round(Number(text) * 100) / 100;
  return weight > 0 && weight <= 100 ? weight : undefined;
}

/**
 * @returns {{errors: object}} when a field can't be saved, otherwise {change, hours, hoursChanged}.
 *   change: only the date, type and weight that differ, for the server.
 *   hours: the override to keep in this browser, or null when it's the usual number for the type.
 */
export function readEdit(item, edit) {
  const { values } = edit;
  const weight = cleanWeight(values.weight);
  const typed = cleanItemHours(values.hours);
  const errors = {};
  if (!values.date) errors.date = EDIT_ERRORS.date;
  if (weight === undefined) errors.weight = EDIT_ERRORS.weight;
  if (typed === null) errors.hours = EDIT_ERRORS.hours;
  if (Object.keys(errors).length) return { errors };

  const change = {};
  if (values.date !== item.due_date) change.dueDate = values.date;
  if (values.type !== item.type) change.type = values.type;
  if (weight !== (item.weight ?? null)) change.weight = weight;
  const hours = typed === baseHours(values.type) ? null : typed;
  return { change, hours, hoursChanged: hours !== edit.override };
}

/** The change that puts an item back the way it was, for Undo. */
export function reverseOf(item, change) {
  const before = { dueDate: item.due_date, type: item.type, weight: item.weight ?? null };
  return Object.fromEntries(Object.keys(change).map((name) => [name, before[name]]));
}
