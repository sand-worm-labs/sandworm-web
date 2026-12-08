"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";

import { setReferralCode } from "@/utils/referral";

// Sign-up is open. A /signup?ref=CODE link still credits whoever shared it:
// the code is kept for the session and sent with the sign-up.
export const ReferralCapture = () => {
  const searchParams = useSearchParams();

  useEffect(() => {
    const code = searchParams.get("ref");
    if (code) setReferralCode(code);
  }, [searchParams]);

  return null;
};
