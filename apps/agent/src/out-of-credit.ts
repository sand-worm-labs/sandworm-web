// Word for word the message Sandworm Stocks gives, as both spend the same Sandworm credits.
export const OUT_OF_CREDIT = "You're out of AI credit, so the AI couldn't answer that. Buy credits in Sandworm under Settings > Credits.";

// OpenRouter answers 402 with no credit left, and 403 "key limit exceeded" when the workspace key has spent its credits
// (a workspace's key is provisioned with its credits as the limit).
export function isOutOfCredit(error: unknown): boolean {
  const { statusCode, message = '', cause } = (error ?? {}) as { statusCode?: number; message?: string; cause?: unknown };
  if (statusCode === 402) return true;
  if (statusCode === 403 && /key limit exceeded/i.test(message)) return true;
  return cause !== undefined && isOutOfCredit(cause);
}
