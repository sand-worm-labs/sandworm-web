import { DataSourceId } from "@sandworm/types";

// Mirrors PaidPlanService on the API: only Dune needs a plan (Pro or
// Enterprise); every other source is paid for with credits. The server still
// enforces this; checking here lets us stop before anything is enqueued.
export function planBlockMessage(
  plan: string | null | undefined,
  dataSourceId: string | null | undefined
): string | null {
  // Unknown plan (still loading): let the server decide.
  if (!plan || dataSourceId !== DataSourceId.dune) return null;
  const key = plan.toUpperCase();
  return key === "PRO" || key === "ENTERPRISE"
    ? null
    : "Dune needs the Pro plan. Upgrade this workspace to run it.";
}
