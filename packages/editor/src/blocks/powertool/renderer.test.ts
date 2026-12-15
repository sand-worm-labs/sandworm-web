import { describe, expect, it } from "@jest/globals";
import { renderTool } from "./renderer.js";
import type { ToolDefinition } from "./types.js";

const tool = (params: ToolDefinition["params"]): ToolDefinition => ({
  id: "nansen.netflows",
  templateId: "nansen.netflows",
  categoryId: "nansen",
  name: "Netflows",
  description: "",
  tags: [],
  uiHint: "form",
  params,
});

describe("renderTool", () => {
  it("joins a list sent for a text input plainly, so a Python template reads the bare value", () => {
    const definition = tool([{ key: "chains", label: "Chains", type: "text", required: true }]);
    const { source } = renderTool(definition, 'CHAINS = "{{chains}}"', { chains: ["solana", "base"] });
    expect(source).toBe('CHAINS = "solana,base"');
  });

  it("keeps SQL literals for list inputs", () => {
    const definition = tool([{ key: "wallets", label: "Wallets", type: "address[]", required: true }]);
    const { source } = renderTool(definition, "x = [{{wallets}}]", { wallets: ["0xa", "0xb"] });
    expect(source).toBe("x = ['0xa', '0xb']");
  });
});
