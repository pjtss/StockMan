// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PriceDetectionWorkbench } from "./price-detection-workbench";

describe("PriceDetectionWorkbench", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("defaults new rules to US / NAS and restores that selection after saving", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true, rules: [] }) });
    vi.stubGlobal("fetch", fetchMock);
    render(<PriceDetectionWorkbench />);

    const market = screen.getByLabelText("시장");
    const exchange = screen.getByLabelText("거래소");
    expect(market).toHaveValue("US");
    expect(exchange).toHaveValue("NAS");

    fireEvent.change(market, { target: { value: "KR" } });
    expect(exchange).toHaveValue("KOSPI");
    fireEvent.change(screen.getByLabelText("종목 코드"), { target: { value: "005930" } });
    fireEvent.change(screen.getByLabelText(/기준값/), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "조건 추가" }));

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("가격 조건을 추가했습니다."));
    expect(market).toHaveValue("US");
    expect(exchange).toHaveValue("NAS");
  });
});
