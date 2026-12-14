import { beforeEach, describe, expect, it, vi } from "vitest";

const { loadSettings } = vi.hoisted(() => ({ loadSettings: vi.fn() }));
vi.mock("./feature-module-settings", () => ({ loadFeatureModuleSettings: loadSettings }));

import { isUsScannerOpen } from "./scanner-hours";

describe("isUsScannerOpen DST schedule", () => {
  beforeEach(() => loadSettings.mockReset());

  it("shifts the default KST scan window one hour earlier during New York DST", async () => {
    loadSettings.mockResolvedValue({ startTime: "17:00", endTime: "02:00" });
    expect(await isUsScannerOpen(new Date("2026-07-15T07:30:00Z"))).toBe(true); // 16:30 KST
    expect(await isUsScannerOpen(new Date("2026-07-15T06:30:00Z"))).toBe(false); // 15:30 KST
    expect(await isUsScannerOpen(new Date("2026-07-15T16:00:00Z"))).toBe(false); // 01:00 KST, exclusive end
  });

  it("keeps the winter default window unchanged", async () => {
    loadSettings.mockResolvedValue({ startTime: "17:00", endTime: "02:00" });
    expect(await isUsScannerOpen(new Date("2026-01-15T08:30:00Z"))).toBe(true); // 17:30 KST
    expect(await isUsScannerOpen(new Date("2026-01-15T07:30:00Z"))).toBe(false); // 16:30 KST
  });

  it("preserves explicitly customized KST windows across seasons", async () => {
    loadSettings.mockResolvedValue({ startTime: "18:00", endTime: "03:00" });
    expect(await isUsScannerOpen(new Date("2026-07-15T09:30:00Z"))).toBe(true); // 18:30 KST
  });
});
