/**
 * Conversions between ISO-8601 UTC strings (what the API stores) and the value of an
 * `<input type="datetime-local">`, which has no timezone and always means wall-clock time in
 * the viewer's timezone. Both directions must use local time, otherwise the value shifts by
 * the UTC offset every time it is displayed and edited.
 */

function pad(value: number, length = 2) {
  return String(value).padStart(length, "0");
}

/** ISO string to `YYYY-MM-DDTHH:mm` in the runtime's local timezone. Empty string when unset or invalid. */
export function toDateTimeLocalValue(iso: string | null | undefined) {
  if (!iso) {
    return "";
  }

  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** `YYYY-MM-DDTHH:mm` in local time to an ISO string. Null when empty or incomplete. */
export function fromDateTimeLocalValue(value: string) {
  // A date-only string would be parsed as UTC, so require the time part.
  if (!/^\d{4,}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) {
    return null;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Human label for a timezone at a given moment, e.g. `Asia/Jakarta (GMT+7)`. */
export function describeTimeZone(iso?: string | null) {
  const moment = iso ? new Date(iso) : new Date();
  const at = Number.isNaN(moment.getTime()) ? new Date() : moment;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const offset = new Intl.DateTimeFormat("en-US", { timeZoneName: "shortOffset" })
    .formatToParts(at)
    .find((part) => part.type === "timeZoneName")?.value;

  return offset && offset !== zone ? `${zone} (${offset})` : zone;
}
