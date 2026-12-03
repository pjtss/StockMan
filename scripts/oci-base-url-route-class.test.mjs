import { describe, expect, it } from "vitest";
import { classifyBaseUrlRoute } from "./oci-base-url-route-class.mjs";

describe("classifyBaseUrlRoute", () => {
  it.each([
    "http://127.0.0.1:3000",
    "http://127.0.2.9:3000",
    "http://localhost:3000",
    "https://[::1]:8443",
  ])("classifies loopback URL %s without returning its value", (url) => {
    expect(classifyBaseUrlRoute(url)).toBe("loopback");
  });

  it.each([
    "https://stockman.r-e.kr",
    "http://192.168.1.20:3000",
    "https://user:secret@stockman.example/path?token=private",
  ])("classifies non-loopback URL %s without returning its value", (url) => {
    expect(classifyBaseUrlRoute(url)).toBe("external");
  });

  it.each(["", "/api/cron", "ftp://localhost/file", "http://[bad-host"])(
    "classifies malformed or unsupported URL as invalid: %s",
    (url) => {
      expect(classifyBaseUrlRoute(url)).toBe("invalid");
    },
  );
});
