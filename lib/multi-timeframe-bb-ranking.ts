/** Collect only qualified scan results before the stable rank sort. */
export function collectRankedResults<Input, Result>(
  inputs: readonly Input[],
  project: (input: Input) => Result | null,
  compare: (left: Result, right: Result) => number,
  limit: number,
): Result[] {
  const results: Result[] = [];
  for (const input of inputs) {
    const result = project(input);
    if (result !== null) results.push(result);
  }
  results.sort(compare);
  return results.slice(0, limit);
}
