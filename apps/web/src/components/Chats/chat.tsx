"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";

import { useStringQuery } from "../Editor/hooks/useQueryArgs";
import { useDocuments } from "../Editor/hooks/useDocuments";

import { MultimodalInput } from "./multimodal-input";
import { ExamplePrompts } from "./example-prompts";

// =====================================
// ⬢ Types
// =====================================
type Attachment = {
  url: string;
  name?: string;
  contentType?: string;
};

type Message = {
  id: string;
  role: string;
  content: string;
};

const NOTEBOOK_CREATE_DEMO_DELAY_MS =
  process.env.NODE_ENV === "development" ? 2500 : 0;

function demoDelay(ms: number) {
  return ms > 0
    ? new Promise<void>(resolve => {
        setTimeout(resolve, ms);
      })
    : null;
}

// =====================================
// ⬢ Chat Main
// =====================================
export function Chat({
  initialMessages,
}: {
  initialMessages?: Array<Message>;
}) {
  const router = useRouter();
  const workspaceId = useStringQuery("workspace");
  const [documentsState, { createDocument }] = useDocuments(workspaceId);
  const [messages] = useState<Array<Message>>(initialMessages || []);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isCreatingNotebook, setIsCreatingNotebook] = useState(false);
  const [attachments, setAttachments] = useState<Array<Attachment>>([]);

  // ⬢ Handle Chat submission and create new Project
  // =====================================
  const handleSubmit = useCallback(
    async (
      event?: { preventDefault?: () => void },
      options?: { body?: { model?: string | null } }
    ) => {
      event?.preventDefault?.();
      const text = input.trim();
      if (!text) return;
      if (documentsState.loading || isCreatingNotebook) return;

      setIsCreatingNotebook(true);
      try {
        const doc = await createDocument({ parentId: null, version: 2 });
        await demoDelay(NOTEBOOK_CREATE_DEMO_DELAY_MS);
        const params = new URLSearchParams({
          prompt: text,
          panel: "ai",
          updateTitle: "true",
        });
        const model = options?.body?.model;
        if (model) params.set("model", model);
        router.push(
          `/workspace/${workspaceId}/documents/${doc.id}/notebook/edit?${params}`
        );
      } catch (err) {
        console.error(err);
        setIsCreatingNotebook(false);
      }
    },
    [
      input,
      documentsState,
      createDocument,
      router,
      workspaceId,
      isCreatingNotebook,
    ]
  );

  // ⬢ Handle Prompt click — just fill the input, don't auto-send
  // =====================================
  const handlePromptSelect = useCallback((prompt: string) => {
    setInput(prompt);
  }, []);

  const append = async () => {
    return null;
  };

  const stop = () => {
    setIsLoading(false);
  };

  return (
    <div className="flex flex-row justify-center pb-4 md:pb-8 h-full bg-page-surface min-h-[90vh] items-center ">
      <div className="flex flex-col items-center gap-1">
        <div className="flex flex-col items-center gap-1 px-4 pb-5 text-center">
          <h1 className="text-2xl lg:text-3xl font-medium tracking-tighter font-body ">
            What do you want to explore onchain today?
          </h1>

          <p className="text-ink-400">Search the blockchain for information</p>
        </div>

        <form className="flex flex-row gap-2 relative items-end w-full md:max-w-[850px] max-w-[calc(100dvw-32px)] md:px-4 px-0">
          <MultimodalInput
            input={input}
            setInput={setInput}
            handleSubmit={handleSubmit}
            isLoading={isLoading}
            isCreatingNotebook={isCreatingNotebook}
            stop={stop}
            attachments={attachments}
            setAttachments={setAttachments}
            messages={messages}
            appendAction={append}
            workspaceId={workspaceId}
          />
        </form>

        <div className="mt-6 hidden lg:block">
          <ExamplePrompts
            onPromptSelect={handlePromptSelect}
            disabled={isCreatingNotebook}
          />
        </div>
      </div>
    </div>
  );
}
