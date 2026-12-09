"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PiMagnifyingGlass, PiX } from "react-icons/pi";
import { toast } from "sonner";

import { useModalStore } from "@/store/auth";

import { useSession } from "./hooks/useAuth";
import { useForkDocument } from "./hooks/usePublicDocuments";
import { useCurrentWorkspaceInfo } from "./hooks/useWorkspaces";

// Shown once per visit, after this long reading, and never again once closed twice
const SHOW_AFTER_MS = 20_000;
const MAX_DISMISSALS = 2;
// The question a signed-out reader picked, picked up again once they sign in
const PENDING_KEY = "digDeeper:pending";

const read = (store: Storage, key: string) => {
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
};
const write = (store: Storage, key: string, value: string | null) => {
  try {
    if (value === null) store.removeItem(key);
    else store.setItem(key, value);
  } catch {
    /* private mode: the card just shows again */
  }
};

// =====================================
// ⬢ Dig Deeper Card
// A published notebook offers its reader the investigations it opens up
// (written when it was published). Picking one copies the notebook into the
// reader's workspace and opens the AI on that question; a signed-out reader
// signs up first and lands there after.
// =====================================
export function DigDeeperCard(props: {
  documentId: string;
  questions: readonly string[];
}) {
  const router = useRouter();
  const { isAuthenticated } = useSession({ redirectToLogin: false });
  const { workspaceInfo } = useCurrentWorkspaceInfo(!isAuthenticated);
  const { forkDocument } = useForkDocument();
  const openSignIn = useModalStore(state => state.openSignIn);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);

  const investigate = useCallback(
    async (question: string) => {
      if (!isAuthenticated) {
        write(
          sessionStorage,
          PENDING_KEY,
          JSON.stringify({ documentId: props.documentId, question })
        );
        openSignIn();
        return;
      }
      if (!workspaceInfo?.id) return;
      setBusy(true);
      try {
        const forked = await forkDocument(props.documentId, workspaceInfo.id);
        if (!forked?.id) throw new Error("The notebook could not be copied");
        router.push(
          `/workspace/${workspaceInfo.id}/documents/${forked.id}?prompt=${encodeURIComponent(question)}`
        );
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Something went wrong"
        );
        setBusy(false);
      }
    },
    [
      isAuthenticated,
      workspaceInfo?.id,
      forkDocument,
      props.documentId,
      openSignIn,
      router,
    ]
  );

  // After sign-in, carry on with the question they picked
  useEffect(() => {
    if (!isAuthenticated || !workspaceInfo?.id) return;
    const pending = read(sessionStorage, PENDING_KEY);
    if (!pending) return;
    write(sessionStorage, PENDING_KEY, null);
    const { documentId, question } = JSON.parse(pending) as {
      documentId: string;
      question: string;
    };
    if (documentId === props.documentId) investigate(question);
  }, [isAuthenticated, workspaceInfo?.id, props.documentId, investigate]);

  useEffect(() => {
    const seenKey = `digDeeper:seen:${props.documentId}`;
    if (
      Number(read(localStorage, "digDeeper:dismissals") ?? 0) >= MAX_DISMISSALS
    )
      return undefined;
    if (read(sessionStorage, seenKey)) return undefined;
    const timer = setTimeout(() => {
      write(sessionStorage, seenKey, "1");
      setVisible(true);
    }, SHOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [props.documentId]);

  const dismiss = () => {
    write(
      localStorage,
      "digDeeper:dismissals",
      String(Number(read(localStorage, "digDeeper:dismissals") ?? 0) + 1)
    );
    setVisible(false);
  };

  if (!visible || props.questions.length === 0) return null;

  return (
    <aside
      aria-label="Dig deeper"
      className="fixed bottom-4 right-4 z-50 w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-border-secondary bg-base-100 p-4 shadow-xl dark:border-border-tertiary dark:bg-base-400 font-body animate-in fade-in slide-in-from-bottom-2"
    >
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <span className="flex items-center gap-1.5 text-sm font-semibold text-ink-900 dark:text-ink-100">
            <PiMagnifyingGlass size={16} className="text-primary" />
            Dig deeper
          </span>
          <p className="mt-0.5 text-xs text-ink-400">
            Investigate it yourself, on live onchain data.
          </p>
        </div>
        <button
          type="button"
          aria-label="Close"
          onClick={dismiss}
          className="rounded-md p-1 text-ink-400 hover:bg-hover-bg"
        >
          <PiX size={14} />
        </button>
      </div>
      <ul className="flex flex-col gap-2">
        {props.questions.map(question => (
          <li key={question}>
            <button
              type="button"
              disabled={busy}
              onClick={() => investigate(question)}
              className="w-full rounded-xl border border-border-secondary px-3 py-2 text-left text-sm text-ink-900 transition-colors hover:border-primary disabled:opacity-60 dark:border-border-tertiary dark:text-ink-100"
            >
              {question}
            </button>
          </li>
        ))}
      </ul>
      {!isAuthenticated && (
        <p className="mt-3 text-xs text-ink-400">
          Free to sign up. Your copy runs in your own workspace.
        </p>
      )}
    </aside>
  );
}
