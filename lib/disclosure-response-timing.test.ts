import { expect, it } from "vitest";
import { createDisclosureResponseTiming } from "./disclosure-response-timing";

it("reports separate disclosure phases and total without request data", () => {
  const times = [10, 30, 35, 40, 45];
  const timing = createDisclosureResponseTiming(() => times.shift()!);
  timing.mark("counts");
  timing.mark("rows");
  timing.mark("render");
  expect(timing.header()).toBe("counts;dur=20.0, rows;dur=5.0, render;dur=5.0, total;dur=35.0");
});
