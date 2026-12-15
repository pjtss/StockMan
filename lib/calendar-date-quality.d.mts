export function isValidIsoCalendarDate(value: unknown): value is string;
export function isValidCompactCalendarDate(value: unknown): value is string;
export function isValidCompactCalendarDateRange(startDate: unknown, endDate: unknown): boolean;
export function parseCompactCalendarDate(value: unknown): Date | null;
