import { getAccumulationSourceLoadTimings, loadAccumulationInstruments } from "./accumulation-repository";
import { createAccumulationLoadCache } from "./accumulation-load-cache";

const createLoader = () => ({
  load: createAccumulationLoadCache(loadAccumulationInstruments, process.env.NODE_ENV === "test" ? 0 : 15_000),
  getTimings: getAccumulationSourceLoadTimings,
});
type SharedLoader = ReturnType<typeof createLoader>;
const processState = globalThis as typeof globalThis & { __stockmanAccumulationLoaderV1?: SharedLoader };

// Share the bounded cache across Next.js route bundles in the same process.
const shared = process.env.NODE_ENV === "test"
  ? createLoader()
  : (processState.__stockmanAccumulationLoaderV1 ??= createLoader());

export const loadSharedAccumulationInstruments = shared.load;
export const getSharedAccumulationLoadTimings = shared.getTimings;
