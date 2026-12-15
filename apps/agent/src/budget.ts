/**
 * One request's tokens, counted across the agent and every sub-agent it hands work to. It is the only limit on a run: no
 * step count and no clock. Once it is spent no tool may be called, so each agent answers from what it has.
 */
export function createTokenBudget(limit = Number(process.env.AGENT_MAX_TOKENS || 3_000_000)) {
  let spent = 0;
  const isSpent = () => spent >= limit;
  // Given to every agent of the request as its default options
  const limits = {
    onStepFinish: ({ usage }: { usage?: { totalTokens?: number } }) => void (spent += usage?.totalTokens ?? 0),
    prepareStep: () => (isSpent() ? { toolChoice: 'none' as const } : undefined),
    // Mastra stops after five steps unless given a rule. This one stops only a model that goes on calling tools after it was
    // told to answer, far enough past the budget that work already under way can't reach it.
    stopWhen: () => spent >= limit * 2,
  };
  return { isSpent, spent: () => spent, limits };
}

export type TokenBudget = ReturnType<typeof createTokenBudget>;
