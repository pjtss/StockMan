import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { discoverEventBatches, validateEventBatches } from "./validate-us-smallcap-event-batches.mjs";

const directories = [];
function fixture() {
  const directory = mkdtempSync(path.join(tmpdir(), "event-batches-"));
  directories.push(directory);
  return directory;
}
function writePair(directory, batchId) {
  writeFileSync(path.join(directory, `us-smallcap-event-review-${batchId}.json`), "{}");
  writeFileSync(path.join(directory, `us-smallcap-filing-review-ledger-${batchId}.json`), "{}");
}
afterEach(() => directories.splice(0).forEach((directory) => rmSync(directory, { recursive: true, force: true })));

describe("US small-cap event batch discovery", () => {
  it("discovers complete base and numbered batches in stable order", () => {
    const directory = fixture();
    writePair(directory, "20261104-b02");
    writePair(directory, "20261031");
    expect(discoverEventBatches(directory).map(({ batchId }) => batchId)).toEqual(["20261031", "20261104-b02"]);
  });

  it("fails closed for missing pairs and malformed batch files", () => {
    const incomplete = fixture();
    writeFileSync(path.join(incomplete, "us-smallcap-event-review-20261104-b02.json"), "{}");
    expect(() => discoverEventBatches(incomplete)).toThrow(/Incomplete event batch 20261104-b02/);

    const malformed = fixture();
    writeFileSync(path.join(malformed, "us-smallcap-event-review-latest.json"), "{}");
    expect(() => discoverEventBatches(malformed)).toThrow(/Invalid event batch filename/);
  });

  it("runs each discovered pair and stops at the first validator failure", () => {
    const directory = fixture();
    writePair(directory, "20261031");
    writePair(directory, "20261104-b02");
    writeFileSync(path.join(directory, "us-smallcap-event-review-20261104-b02.json"), JSON.stringify({ batchId: "20261104-b02" }));
    writeFileSync(path.join(directory, "us-smallcap-filing-review-ledger-20261104-b02.json"), JSON.stringify({ batchId: "20261104-b02" }));
    const run = vi.fn().mockReturnValueOnce({ status: 0 }).mockReturnValueOnce({ status: 1 });
    expect(() => validateEventBatches({ directory, validatorPath: "validator.mjs", eventsPath: "events.json", run }))
      .toThrow(/validation failed for 20261104-b02/);
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[0][1]).not.toContain("--batch=20261031");
    expect(run.mock.calls[1][1]).toContain("--batch=20261104-b02");
  });

  it("preserves the legacy b03 validation mode while enforcing IDs on later batches", () => {
    const directory = fixture();
    writePair(directory, "20261104-b03");
    writePair(directory, "20261104-b04");
    writeFileSync(path.join(directory, "us-smallcap-event-review-20261104-b04.json"), JSON.stringify({ batchId: "20261104-b04" }));
    writeFileSync(path.join(directory, "us-smallcap-filing-review-ledger-20261104-b04.json"), JSON.stringify({ batchId: "20261104-b04" }));
    const run = vi.fn().mockReturnValue({ status: 0 });
    expect(validateEventBatches({ directory, validatorPath: "validator.mjs", eventsPath: "events.json", run })).toBe(2);
    expect(run.mock.calls[0][1]).not.toContain("--batch=20261104-b03");
    expect(run.mock.calls[1][1]).toContain("--batch=20261104-b04");
  });
});
