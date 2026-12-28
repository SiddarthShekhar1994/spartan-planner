/**
 * How long the student says an item takes, in regular hours: the plan adds extended time on
 * top. Kept in this browser's localStorage only, as pairs of item id and hours.
 *
 * PRIVACY: hours never go in a request. api.js has no field for them and never imports this.
 */

export const ITEM_HOURS_KEY = 'spartan.itemHours';
export const MIN_ITEM_HOURS = 0.25;
export const MAX_ITEM_HOURS = 60;

/** 0.25 to 60 hours in quarter hours, or null. */
export function cleanItemHours(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const hours = Number(value);
  return hours >= MIN_ITEM_HOURS && hours <= MAX_ITEM_HOURS && Number.isInteger(hours * 4) ? hours : null;
}

/** Map of item id -> regular hours, only for the items the student set. */
export function readItemHours(storage = null) {
  let saved = null;
  try {
    saved = JSON.parse((storage ?? window.localStorage).getItem(ITEM_HOURS_KEY) || 'null');
  } catch {
    // Storage is blocked, or the saved value is damaged.
  }
  return new Map((Array.isArray(saved) ? saved : [])
    .filter((pair) => Array.isArray(pair) && Number.isInteger(pair[0]) && cleanItemHours(pair[1]) !== null)
    .map(([id, hours]) => [id, Number(hours)]));
}

export function saveItemHours(itemHours, storage = null) {
  try {
    (storage ?? window.localStorage).setItem(ITEM_HOURS_KEY, JSON.stringify([...itemHours]));
  } catch {
    // Storage is blocked or full. The choice still holds while this screen is open.
  }
}
