import { describe, expect, it } from "vitest";
import { orderCandlesAscending } from "./candle-date-order";

describe("orderCandlesAscending", () => {
  it("reverses strictly descending filtered rows", () => {
    const source = [{ date: "20260803" }, { date: "20260802" }, { date: "20260801" }];
    const filteredRows = source.filter(() => true);
    expect(orderCandlesAscending(filteredRows)).toEqual([...source].reverse());
    expect(source).toEqual([{ date: "20260803" }, { date: "20260802" }, { date: "20260801" }]);
  });

  it("leaves ascending rows in place", () => {
    const source = [{ date: "20260801" }, { date: "20260802" }];
    expect(orderCandlesAscending(source)).toBe(source);
  });

  it("uses stable sort for duplicate and mixed order rows", () => {
    const duplicate = [{ date: "20260803", id: 1 }, { date: "20260803", id: 2 }, { date: "20260801", id: 3 }];
    const mixed = [{ date: "20260803", id: 1 }, { date: "20260801", id: 2 }, { date: "20260802", id: 3 }];
    expect(orderCandlesAscending(duplicate).map(row => row.id)).toEqual([3, 1, 2]);
    expect(orderCandlesAscending(mixed).map(row => row.id)).toEqual([2, 3, 1]);
  });
});
