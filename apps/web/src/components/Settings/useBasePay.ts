import { useState } from "react";
import { pay } from "@base-org/account";
import { toast } from "sonner";

import type { PaymentPurpose } from "@/generated/graphql";
import {
  GetUserWorkspacesDocument,
  GetWorkspaceComputeDocument,
  useConfirmCryptoPaymentMutation,
  useGetCryptoPaymentQuery,
} from "@/generated/graphql";

const wait = (ms: number) =>
  new Promise<void>(resolve => {
    setTimeout(resolve, ms);
  });

// Pays in USDC on Base with Base Pay, then has the API check the payment on
// chain and apply it. A payment can take a few seconds to land, so the check is
// retried while the API says it is not on chain yet.
export function useBasePay(workspaceId: string | undefined) {
  const { data } = useGetCryptoPaymentQuery();
  const [confirm] = useConfirmCryptoPaymentMutation({
    refetchQueries: [GetUserWorkspacesDocument, GetWorkspaceComputeDocument],
    awaitRefetchQueries: true,
  });
  const [paying, setPaying] = useState(false);
  const info = data?.cryptoPayment;

  // The API answers "not on chain yet" until the payment lands: ask again, up to ten times
  const confirmOnChain = async (
    variables: {
      workspaceId: string;
      paymentId: string;
      purpose: PaymentPurpose;
    },
    attempt = 0
  ): Promise<void> => {
    try {
      await confirm({ variables });
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      if (!message.includes("not on chain yet") || attempt >= 10) throw err;
      await wait(3000);
      await confirmOnChain(variables, attempt + 1);
    }
  };

  const payNow = async (purpose: PaymentPurpose, amountUsd: number) => {
    if (!workspaceId || !info?.enabled || !info.treasuryAddress) return false;
    setPaying(true);
    try {
      const { id } = await pay({
        amount: amountUsd.toFixed(2),
        to: info.treasuryAddress,
        telemetry: false,
      });
      await confirmOnChain({ workspaceId, paymentId: id, purpose });
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "The payment failed");
      return false;
    } finally {
      setPaying(false);
    }
  };

  return { info, paying, payNow };
}
