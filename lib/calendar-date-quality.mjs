const COMPACT_DATE = /^\d{8}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function parseIsoCalendarDate(value) {
  if (typeof value !== "string" || !ISO_DATE.test(value) || value.startsWith("0000")) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? parsed : null;
}

export function isValidIsoCalendarDate(value) {
  return parseIsoCalendarDate(value) !== null;
}

export function parseCompactCalendarDate(value) {
  if (typeof value !== "string" || !COMPACT_DATE.test(value)) return null;
  return parseIsoCalendarDate(`${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`);
}

export function isValidCompactCalendarDate(value) {
  return parseCompactCalendarDate(value) !== null;
}

export function isValidCompactCalendarDateRange(startDate, endDate) {
  return isValidCompactCalendarDate(startDate) && isValidCompactCalendarDate(endDate) && startDate <= endDate;
}
