"use client";

import { toast } from "sonner";

import {
  PaymentPurpose,
  useGetWorkspaceComputeQuery,
} from "@/generated/graphql";

import { useStringQuery } from "../Editor/hooks/useQueryArgs";

import { useBasePay } from "./useBasePay";

const usd = (value: number) => `$${value.toFixed(2)}`;

// =====================================
// ⬢ Credit Arc
// =====================================
export function CreditArc({ pct }: { pct: number }) {
  const r = 14;
  const circumference = 2 * Math.PI * r;

  return (
    <svg width="36" height="36" className="-rotate-90">
      <circle
        cx={18}
        cy={18}
        r={r}
        fill="none"
        strokeWidth="3"
        className="stroke-border-secondary dark:stroke-border-tertiary"
      />
      <circle
        cx={18}
        cy={18}
        r={r}
        fill="none"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={`${circumference * Math.min(pct, 1)} ${circumference}`}
        className="stroke-primary transition-all duration-700"
      />
    </svg>
  );
}

// =====================================
// ⬢ Balance
// =====================================
function Balance(props: {
  label: string;
  note: string;
  totalUsd: number | null;
  spentUsd: number;
  resetsAt: string;
}) {
  const { totalUsd, spentUsd } = props;
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border-secondary p-5 dark:border-border-tertiary">
      <CreditArc pct={totalUsd ? spentUsd / totalUsd : 0} />
      <div className="flex flex-1 flex-col leading-tight">
        <span className="text-[13px] font-bold uppercase text-ink-400">
          {props.label}
        </span>
        <span className="text-lg font-semibold text-ink-900 dark:text-ink-100">
          {totalUsd == null ? (
            "No limit"
          ) : (
            <>
              {usd(Math.max(0, totalUsd - spentUsd))}
              <span className="text-sm font-normal text-ink-400">
                {" "}
                / {usd(totalUsd)} left
              </span>
            </>
          )}
        </span>
        <span className="text-xs text-ink-400">
          {props.note} · Renews{" "}
          {new Date(props.resetsAt).toLocaleDateString(undefined, {
            day: "numeric",
            month: "short",
          })}
        </span>
      </div>
    </div>
  );
}

// =====================================
// ⬢ Credits
// =====================================
// Base credits for Python and DuckDB, paid credits for everything else.
export default function CreditsSettings() {
  const workspaceId = useStringQuery("workspace");
  const { info, paying, payNow } = useBasePay(workspaceId);
  const { data, loading } = useGetWorkspaceComputeQuery({
    variables: { workspaceId },
    skip: !workspaceId,
  });
  const credits = data?.workspaceCompute;

  const prices = credits && [
    ["Python", `${usd(credits.prices.pythonPerMinuteUsd)} / minute`],
    ["DuckDB query", usd(credits.prices.duckdbQueryUsd)],
    ["Sandworm Cloud query", usd(credits.prices.sandwormCloudQueryUsd)],
    ["Coinbase query", usd(credits.prices.coinbaseQueryUsd)],
    ["Snowflake query", usd(credits.prices.snowflakeQueryUsd)],
    ["Dune query", usd(credits.prices.duneQueryUsd)],
  ];

  return (
    <div className="w-full h-full font-body">
      <div className="px-4 sm:p-6 lg:p-8">
        <div className="mb-8">
          <h3 className="text-xl font-bold text-ink-100 dark:text-white mb-2">
            Credits
          </h3>
          <p className="text-ink-400 dark:text-ink-400 text-sm xl:text-base">
            Base credits pay for Python and DuckDB. Credits pay for everything
            else: Sandworm Cloud, Coinbase, Snowflake, Dune and AI.
          </p>
        </div>

        {loading || !credits ? (
          <div className="h-28 max-w-xl rounded-xl bg-inputBg dark:bg-base-100 animate-pulse" />
        ) : (
          <div className="flex max-w-xl flex-col gap-5">
            <Balance
              label="Base credits"
              note="Python and DuckDB only"
              totalUsd={credits.baseUsd ?? null}
              spentUsd={credits.baseSpentUsd}
              resetsAt={credits.resetsAt}
            />
            <Balance
              label="Credits"
              note={`Everything else, and Python and DuckDB once the base is spent · Runs ${usd(credits.computeUsd)} · AI ${usd(credits.aiUsd)}`}
              totalUsd={credits.allowanceUsd ?? null}
              spentUsd={credits.spentUsd}
              resetsAt={credits.resetsAt}
            />

            <div className="rounded-xl border border-border-secondary p-5 dark:border-border-tertiary">
              <span className="mb-3 block text-[13px] font-bold uppercase text-ink-400">
                What runs cost
              </span>
              {prices?.map(([label, price]) => (
                <div
                  key={label}
                  className="flex justify-between border-b border-border-secondary py-1.5 text-sm last:border-0 dark:border-border-tertiary"
                >
                  <span className="text-ink-500 dark:text-ink-300">
                    {label}
                  </span>
                  <span className="font-medium text-ink-900 dark:text-ink-100">
                    {price}
                  </span>
                </div>
              ))}
              <p className="mt-3 text-xs text-ink-400">
                AI is charged at the model&apos;s own price.
              </p>
            </div>

            {info?.enabled && credits.allowanceUsd != null && (
              <div className="rounded-xl border border-border-secondary p-5 dark:border-border-tertiary">
                <span className="mb-1 block text-[13px] font-bold uppercase text-ink-400">
                  Buy credits
                </span>
                <p className="mb-3 text-xs text-ink-400">
                  Paid in USDC on Base. Credits you buy count until the month
                  ends.
                </p>
                <div className="flex gap-2">
                  {[10, 25, 50].map(amount => (
                    <button
                      key={amount}
                      type="button"
                      disabled={paying}
                      onClick={async () => {
                        if (await payNow(PaymentPurpose.Credits, amount)) {
                          toast.success(`Added ${usd(amount)} of credits`);
                        }
                      }}
                      className="flex-1 rounded-lg border border-border-secondary py-2 text-sm font-medium text-ink-900 hover:border-primary disabled:opacity-60 dark:border-border-tertiary dark:text-ink-100"
                    >
                      {usd(amount)}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
