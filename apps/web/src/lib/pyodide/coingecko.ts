import { NEXT_PUBLIC_API_URL } from "@/utils/env";

// =====================================
// ⬢ CoinGecko for browser notebooks
// =====================================
// The sandbox has no session, so a cell asks the page to fetch for it. What it
// asks is its author's word and the fetch carries its reader's session: it can
// only ever be a GET on the CoinGecko route.

const SEGMENT = /^[A-Za-z0-9_\-.,:]+$/;

export function coingeckoUrl(path: string, query: string): string {
  const parts = path.split("/");
  const isSafe = parts.every(
    part => SEGMENT.test(part) && part !== "." && part !== ".."
  );
  if (!isSafe) throw new Error(`Not a CoinGecko path: ${path}`);
  return `${NEXT_PUBLIC_API_URL()}/v1/coingecko/${path}?${new URLSearchParams(query)}`;
}

let refreshing: Promise<unknown> | null = null;

// A live dashboard outlives the session cookie. Its many pollers share one renewal.
function renewSession(): Promise<unknown> {
  refreshing ??= fetch(`${NEXT_PUBLIC_API_URL()}/auth/refresh`, {
    method: "POST",
    credentials: "include",
  }).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

export async function fetchCoinGecko(
  path: string,
  query: string
): Promise<{ ok: boolean; body: string }> {
  try {
    const url = coingeckoUrl(path, query);
    let response = await fetch(url, { credentials: "include" });
    if (response.status === 401) {
      await renewSession();
      response = await fetch(url, { credentials: "include" });
    }
    const text = await response.text();
    if (response.ok) return { ok: true, body: text };
    return {
      ok: false,
      body: `CoinGecko ${response.status}: ${text.slice(0, 300)}`,
    };
  } catch (error) {
    return { ok: false, body: String(error) };
  }
}
