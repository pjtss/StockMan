// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PriceDetectionWorkbench } from "./price-detection-workbench";

describe("PriceDetectionWorkbench", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("defaults new rules to US / NAS and restores that selection after saving", async () => {
    const fetchMock = vi.fn(async (_url: string, options?: RequestInit) => ({ ok: true, json: async () => options?.method === "POST"
      ? { ok: true, results: [{ code: "005930", ok: true }] } : { ok: true, rules: [] } }));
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
        const { items } = JSON.parse(String(options.body));
        return { ok: true, json: async () => ({ ok: true, results: items.map(({ code }: { code: string }) => code === "MSFT"
          ? { code, ok: false, error: "INSTRUMENT_NOT_ELIGIBLE" }
          : { code, ok: true }) }) };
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
    expect(fetchMock.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);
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
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("응답을 확인하지 못했습니다."));
    expect(screen.getByLabelText("종목 코드")).toHaveValue("AAPL");
  });

  it("does not clear symbols when the server omits per-symbol registration results", async () => {
    const fetchMock = vi.fn(async (_url: string, options?: RequestInit) => options?.method === "POST"
      ? { ok: true, json: async () => ({ ok: true, results: [] }) }
      : { ok: true, json: async () => ({ ok: true, rules: [] }) });
    vi.stubGlobal("fetch", fetchMock);
    render(<PriceDetectionWorkbench />);
    fireEvent.change(screen.getByLabelText("종목 코드"), { target: { value: "AAPL, MSFT" } });
    fireEvent.change(screen.getByLabelText(/기준값/), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "조건 추가" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("응답을 확인하지 못했습니다."));
    expect(screen.getByLabelText("종목 코드")).toHaveValue("AAPL, MSFT");
    expect(screen.getByRole("status")).not.toHaveTextContent("가격 조건을 추가했습니다.");
  });

  it("reconciles a lost save response against the refreshed rule list", async () => {
    let committed = false;
    const fetchMock = vi.fn(async (_url: string, options?: RequestInit) => {
      if (options?.method === "POST") {
        committed = true;
        throw new Error("connection dropped after commit");
      }
      return { ok: true, json: async () => ({ ok: true, rules: committed ? [{
        id: "1", market: "US", exchange: "NAS", code: "AAPL", name: "Apple", ruleType: "PRICE_ABOVE", threshold: 100, enabled: true,
        createdAt: "2026-12-16T00:00:00.000Z", updatedAt: "2026-12-16T00:00:00.000Z",
      }] : [] }) };
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<PriceDetectionWorkbench />);
    fireEvent.change(screen.getByLabelText("종목 코드"), { target: { value: "AAPL" } });
    fireEvent.change(screen.getByLabelText(/기준값/), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "조건 추가" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("요청한 조건을 목록에서 확인했습니다."));
    expect(screen.getByLabelText("종목 코드")).toHaveValue("");
    expect(fetchMock.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);
  });

  it("shows the server retry delay when the public write limit is reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, options?: RequestInit) => options?.method === "POST"
      ? { ok: false, headers: new Headers({ "retry-after": "125" }), json: async () => ({ ok: false, error: "RATE_LIMITED" }) }
      : { ok: true, json: async () => ({ ok: true, rules: [] }) }));
    render(<PriceDetectionWorkbench />);
    fireEvent.change(screen.getByLabelText("종목 코드"), { target: { value: "AAPL" } });
    fireEvent.change(screen.getByLabelText(/기준값/), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "조건 추가" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("약 3분 뒤 다시 시도"));
    expect(screen.getByLabelText("종목 코드")).toHaveValue("AAPL");
  });

  it("offers an officially verified exchange when the selected exchange does not match", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, options?: RequestInit) => ({
      ok: true, json: async () => options?.method === "POST"
        ? { ok: true, results: [{ code: "IBM", ok: false, error: "INSTRUMENT_NOT_ELIGIBLE", suggestedExchanges: ["NYS"] }] }
        : { ok: true, rules: [] },
    })));
    render(<PriceDetectionWorkbench />);
    fireEvent.change(screen.getByLabelText("종목 코드"), { target: { value: "IBM" } });
    fireEvent.change(screen.getByLabelText(/기준값/), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "조건 추가" }));
    fireEvent.click(await screen.findByRole("button", { name: "IBM · NYS 선택" }));
    expect(screen.getByLabelText("거래소")).toHaveValue("NYS");
    expect(screen.getByLabelText("종목 코드")).toHaveValue("IBM");
  });
});
