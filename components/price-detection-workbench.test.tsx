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

  it("saves multiple symbols and retains only failed symbols with their reasons", async () => {
    const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
      if (options?.method === "POST") {
        const { code } = JSON.parse(String(options.body));
        return code === "MSFT"
          ? { ok: false, json: async () => ({ ok: false, error: "INSTRUMENT_NOT_ELIGIBLE" }) }
          : { ok: true, json: async () => ({ ok: true }) };
      }
      return { ok: true, json: async () => ({ ok: true, rules: [] }) };
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<PriceDetectionWorkbench />);
    fireEvent.change(screen.getByLabelText("종목 코드"), { target: { value: "aapl, msft AAPL" } });
    fireEvent.change(screen.getByLabelText(/기준값/), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "조건 추가" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("MSFT: 선택한 거래소"));
    expect(screen.getByLabelText("종목 코드")).toHaveValue("MSFT");
    expect(fetchMock.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(2);
    expect(screen.getByRole("status")).toHaveTextContent("1개 등록했습니다.");
  });

  it("keeps codes when a request fails and explains the uncertain result", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, options?: RequestInit) => {
      if (options?.method === "POST") throw new Error("network");
      return { ok: true, json: async () => ({ ok: true, rules: [] }) };
    }));
    render(<PriceDetectionWorkbench />);
    fireEvent.change(screen.getByLabelText("종목 코드"), { target: { value: "AAPL" } });
    fireEvent.change(screen.getByLabelText(/기준값/), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "조건 추가" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("AAPL: 응답을 확인하지 못했습니다."));
    expect(screen.getByLabelText("종목 코드")).toHaveValue("AAPL");
  });
});
