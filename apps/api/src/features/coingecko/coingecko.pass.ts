import { createHmac, timingSafeEqual } from 'crypto';

// What a cloud kernel shows the CoinGecko route instead of a session. It names the workspace and reads market data,
// nothing else, so code in a notebook can hold it where it could not hold our API key.
export const PASS_HEADER = 'x-sandworm-data-pass';
const LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

const sign = (claim: string, secret: string) => createHmac('sha256', secret).update(`coingecko:${claim}`).digest('base64url');

export function issuePass(workspaceId: string, secret: string, now = Date.now()): string {
  const claim = `${workspaceId}.${now + LIFETIME_MS}`;
  return `${claim}.${sign(claim, secret)}`;
}

export function readPass(pass: string, secret: string, now = Date.now()): string | null {
  const [workspaceId, expires, signature = ''] = pass.split('.');
  const expected = Buffer.from(sign(`${workspaceId}.${expires}`, secret));
  const given = Buffer.from(signature);
  const isOurs = given.length === expected.length && timingSafeEqual(given, expected);
  return isOurs && Number(expires) > now ? workspaceId : null;
}
