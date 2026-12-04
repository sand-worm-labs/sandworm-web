import { useCallback, useState } from "react";
import { DataSourceId } from "@sandworm/types";

import { planBlockMessage } from "@/utils/paid-sources";
import {
  useGetUserWorkspacesQuery,
  useGetWorkspaceComputeQuery,
} from "@/generated/graphql";

// Stops a run before it is enqueued when the workspace's plan doesn't include
// a data source used by the blocks about to run, or when it has no credits
// left to pay for them: base credits pay for Python and DuckDB only, paid
// credits for everything (never for a workspace with no limit). `check` returns true
// when the run may go ahead; otherwise it opens the modal: `message` for a
// plan, `outOfCredits` for credits.
export default function useUpgradeGate(workspaceId: string) {
  const { data } = useGetUserWorkspacesQuery({ fetchPolicy: "cache-first" });
  const plan = data?.getUserWorkspaces?.find(w => w.id === workspaceId)?.plan;
  // Runs spend credits as they go, so the balance is read again every minute
  const { data: computeData } = useGetWorkspaceComputeQuery({
    variables: { workspaceId },
    skip: !workspaceId,
    pollInterval: 60_000,
  });
  const credits = computeData?.workspaceCompute;
  const [message, setMessage] = useState<string | null>(null);
  const [outOfCredits, setOutOfCredits] = useState(false);

  const check = useCallback(
    (dataSourceIds: ReadonlyArray<string | null | undefined>): boolean => {
      const blocked = dataSourceIds
        .map(id => planBlockMessage(plan, id))
        .find(Boolean);
      // Python cells pass no data source; DuckDB is the one query base credits cover
      const onBase = dataSourceIds.every(
        id => !id || id === DataSourceId.duckdb
      );
      const paidLeft =
        !credits ||
        credits.allowanceUsd == null ||
        credits.spentUsd < credits.allowanceUsd;
      const baseLeft =
        !credits ||
        credits.baseUsd == null ||
        credits.baseSpentUsd < credits.baseUsd;
      const spent = !blocked && !(paidLeft || (onBase && baseLeft));
      setMessage(blocked ?? null);
      setOutOfCredits(!!spent);
      return !blocked && !spent;
    },
    [plan, credits]
  );

  return {
    check,
    message,
    outOfCredits,
    visible: message !== null || outOfCredits,
    onHide: () => {
      setMessage(null);
      setOutOfCredits(false);
    },
  };
}
