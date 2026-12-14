import { describe, expect, it, vi } from "vitest";

import { coingeckoUrl } from "@/lib/pyodide/coingecko";

vi.mock("@/utils/env", () => ({
  NEXT_PUBLIC_API_URL: () => "http://api.test",
}));

describe("what a notebook can ask the page to fetch", () => {
  it("is a CoinGecko read", () => {
    expect(coingeckoUrl("coins/markets", "vs_currency=usd")).toBe(
      "http://api.test/v1/coingecko/coins/markets?vs_currency=usd"
    );
  });

  it.each([
    "../users/me",
    "coins/..",
    "coins/%2e%2e/x",
    "a?b=1",
    "a#b",
    "//evil.test",
  ])("cannot be steered elsewhere on the API: %s", path => {
    expect(() => coingeckoUrl(path, "")).toThrow();
  });
});
