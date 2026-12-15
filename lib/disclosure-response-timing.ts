type Phase = "counts" | "rows" | "hydrate" | "render";

export function createDisclosureResponseTiming(now: () => number = () => performance.now()) {
  const started = now();
  let previous = started;
  const phases: string[] = [];
  const duration = (value: number) => Math.max(0, value).toFixed(1);
  return {
    mark(phase: Phase) {
      const current = now();
      phases.push(`${phase};dur=${duration(current - previous)}`);
      previous = current;
    },
    header() { return [...phases, `total;dur=${duration(now() - started)}`].join(", "); },
  };
}
