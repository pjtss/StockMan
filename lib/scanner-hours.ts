import { isWithinSchedule } from "./schedule-time";
import { loadFeatureModuleSettings } from "./feature-module-settings";
import { isDaylightSavingTime } from "./market-time";

export async function isDomesticScannerOpen(now = new Date()): Promise<boolean> {
  try { return isWithinSchedule(await loadFeatureModuleSettings("domestic-trade-intensity"), now); } catch { return isWithinSchedule({ startTime: "08:00", endTime: "15:30" }, now); }
}

export async function isUsScannerOpen(now = new Date()): Promise<boolean> {
  try {
    const settings = await loadFeatureModuleSettings("us-scanners");
    return isWithinSchedule(applyUsDstToDefaultWindow(settings, now), now);
  } catch {
    return isWithinSchedule(applyUsDstToDefaultWindow({ startTime: "17:00", endTime: "02:00" }, now), now);
  }
}

function applyUsDstToDefaultWindow<T extends { startTime: string; endTime: string }>(settings: T, now: Date): T {
  // Keep user-defined windows as KST wall-clock settings. Shift only the
  // project's established default window with New York's seasonal offset.
  if (settings.startTime !== "17:00" || settings.endTime !== "02:00") return settings;
  return isDaylightSavingTime(now, "America/New_York")
    ? { ...settings, startTime: "16:00", endTime: "01:00" }
    : settings;
}

export async function isDartOpen(now = new Date()): Promise<boolean> {
  try { return isWithinSchedule(await loadFeatureModuleSettings("dart-realtime"), now); } catch { return isWithinSchedule({ startTime: "00:00", endTime: "23:59" }, now); }
}
