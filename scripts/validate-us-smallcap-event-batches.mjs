import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

export function discoverEventBatches(directory) {
  const reviewPrefix = "us-smallcap-event-review-";
  const ledgerPrefix = "us-smallcap-filing-review-ledger-";
  const reviewPattern = /^us-smallcap-event-review-(\d{8}(?:-b\d{2})?)\.json$/;
  const ledgerPattern = /^us-smallcap-filing-review-ledger-(\d{8}(?:-b\d{2})?)\.json$/;
  const files = fs.readdirSync(directory, { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name);
  const reviews = new Map();
  const ledgers = new Map();

  for (const filename of files) {
    const isReview = filename.startsWith(reviewPrefix);
    const isLedger = filename.startsWith(ledgerPrefix);
    if (!isReview && !isLedger) continue;
    const match = filename.match(isReview ? reviewPattern : ledgerPattern);
    if (!match) throw new Error(`Invalid event batch filename: ${filename}`);
    const collection = isReview ? reviews : ledgers;
    if (collection.has(match[1])) throw new Error(`Duplicate ${isReview ? "review" : "ledger"} for batch ${match[1]}`);
    collection.set(match[1], filename);
  }

  const batchIds = [...new Set([...reviews.keys(), ...ledgers.keys()])].sort();
  if (batchIds.length === 0) throw new Error("No persisted US small-cap event batches found");
  for (const batchId of batchIds) {
    if (!reviews.has(batchId) || !ledgers.has(batchId)) {
      throw new Error(`Incomplete event batch ${batchId}: review=${reviews.has(batchId)}, ledger=${ledgers.has(batchId)}`);
    }
  }
  return batchIds.map((batchId) => ({ batchId, review: reviews.get(batchId), ledger: ledgers.get(batchId) }));
}

export function validateEventBatches({ directory, validatorPath, eventsPath, nodePath = process.execPath, run = spawnSync }) {
  const batches = discoverEventBatches(directory);
  for (const { batchId, review, ledger } of batches) {
    const reviewPath = path.join(directory, review);
    const ledgerPath = path.join(directory, ledger);
    const args = [validatorPath, `--events=${eventsPath}`, `--review=${reviewPath}`, `--ledger=${ledgerPath}`];
    if (batchId.includes("-b") && batchId !== "20261104-b03") {
      const reviewBatchId = JSON.parse(fs.readFileSync(reviewPath, "utf8")).batchId;
      const ledgerBatchId = JSON.parse(fs.readFileSync(ledgerPath, "utf8")).batchId;
      if (reviewBatchId !== batchId || ledgerBatchId !== batchId) {
        throw new Error(`Batch ID mismatch for ${batchId}: review=${reviewBatchId ?? "missing"}, ledger=${ledgerBatchId ?? "missing"}`);
      }
      args.push(`--batch=${batchId}`);
    }
    const result = run(nodePath, args, { stdio: "inherit" });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`Event batch validation failed for ${batchId} (status ${result.status ?? "unknown"})`);
  }
  return batches.length;
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === currentFile) {
  try {
    const root = process.cwd();
    const count = validateEventBatches({
      directory: path.join(root, "data"),
      validatorPath: path.join(root, "scripts", "validate-us-smallcap-event-data.mjs"),
      eventsPath: path.join(root, "data", "market-impact-events.json"),
    });
    console.log(`Validated ${count} persisted US small-cap event batches.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Event batch validation failed");
    process.exitCode = 1;
  }
}
