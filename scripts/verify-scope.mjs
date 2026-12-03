export function isValidCalendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

export function isValidIsoDateTime(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value;
}

export function isValidVerifyScopeManifest(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && typeof value.changeReason === "string" && value.changeReason.trim() !== ""
    && typeof value.approvedBy === "string" && value.approvedBy.trim() !== ""
    && isValidCalendarDate(value.approvedAt)
    && Array.isArray(value.approvedStages) && value.approvedStages.length > 0
    && value.approvedStages.every((stage) => typeof stage === "string" && stage.trim() !== "")
    && new Set(value.approvedStages).size === value.approvedStages.length;
}
