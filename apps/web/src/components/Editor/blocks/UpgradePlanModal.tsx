import { useState } from "react";
import {
  Dialog,
  DialogPanel,
  DialogTitle,
  Transition,
  TransitionChild,
} from "@headlessui/react";
import { toast } from "sonner";

import { socialLinks } from "@/data/socialLinks";
import { PaymentPurpose } from "@/generated/graphql";

import { useBasePay } from "../../Settings/useBasePay";

const DISCORD_URL =
  socialLinks.find(link => link.name === "Discord")?.href ??
  "https://discord.gg/pftQtpcjK2";

type UpgradePlanModalProps = {
  visible: boolean;
  onHide: () => void;
  message: string;
  workspaceId: string;
  // The month's credits are spent: offer to buy more instead of a plan
  outOfCredits?: boolean;
};

// Buy credits with Base Pay; when paying fails, or is not set up, send people
// to Discord instead.
function BuyCredits(props: { workspaceId: string; onHide: () => void }) {
  const { info, paying, payNow } = useBasePay(props.workspaceId);
  const [failed, setFailed] = useState(false);
  const canPay = info?.enabled && !failed;

  return (
    <>
      <DialogTitle className="text-lg font-semibold">
        This workspace is out of credits
      </DialogTitle>
      <p className="mt-2 text-sm text-ink-500 dark:text-ink-300">
        {canPay
          ? "Buy credits in USDC on Base to keep running. They count until the month ends."
          : "Paying didn't go through. Join our Discord and we'll top up your workspace."}
      </p>
      <div className="mt-6 flex justify-end gap-x-2">
        {canPay ? (
          [10, 25, 50].map(amount => (
            <button
              key={amount}
              type="button"
              disabled={paying}
              onClick={async () => {
                if (await payNow(PaymentPurpose.Credits, amount)) {
                  toast.success(
                    `Added $${amount} of credits. Run the block again.`
                  );
                  props.onHide();
                } else {
                  setFailed(true);
                }
              }}
              className="rounded-md bg-amber-500 px-3 py-1.5 text-sm font-medium text-black hover:bg-amber-400 disabled:opacity-60"
            >
              ${amount}
            </button>
          ))
        ) : (
          <a
            href={DISCORD_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-md bg-amber-500 px-3 py-1.5 text-sm font-medium text-black hover:bg-amber-400"
          >
            Join our Discord
          </a>
        )}
      </div>
    </>
  );
}

// Shown when a run is paused because the workspace's plan doesn't include its
// data source (see PaidPlanRequired in SQLResult), or its credits are spent.
export default function UpgradePlanModal(props: UpgradePlanModalProps) {
  return (
    <Transition show={props.visible}>
      <Dialog onClose={props.onHide} className="relative z-[1000]">
        <TransitionChild
          enter="ease-out duration-300"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-200"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div className="fixed inset-0 bg-black/50" />
        </TransitionChild>

        <div className="fixed inset-0 flex items-center justify-center p-4">
          <TransitionChild
            enter="ease-out duration-300"
            enterFrom="opacity-0 scale-95"
            enterTo="opacity-100 scale-100"
            leave="ease-in duration-200"
            leaveFrom="opacity-100 scale-100"
            leaveTo="opacity-0 scale-95"
          >
            <DialogPanel className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl dark:bg-ink-navy">
              {props.outOfCredits ? (
                <BuyCredits
                  workspaceId={props.workspaceId}
                  onHide={props.onHide}
                />
              ) : (
                <>
                  <DialogTitle className="text-lg font-semibold">
                    Upgrade to run this query
                  </DialogTitle>
                  <p className="mt-2 text-sm text-ink-500 dark:text-ink-300">
                    {props.message}
                  </p>
                  <p className="mt-2 text-sm text-ink-500 dark:text-ink-300">
                    Your query is paused. Upgrade, then run the block again.
                  </p>

                  <div className="mt-6 flex justify-end gap-x-3">
                    <button
                      type="button"
                      className="rounded-md px-3 py-1.5 text-sm hover:bg-black/5 dark:hover:bg-white/10"
                      onClick={props.onHide}
                    >
                      Not now
                    </button>
                    <a
                      href={`/workspace/${props.workspaceId}/settings/plan`}
                      className="rounded-md bg-amber-500 px-3 py-1.5 text-sm font-medium text-black hover:bg-amber-400"
                    >
                      Upgrade plan
                    </a>
                  </div>
                </>
              )}
            </DialogPanel>
          </TransitionChild>
        </div>
      </Dialog>
    </Transition>
  );
}
