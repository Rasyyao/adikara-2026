import { describe, expect, it, vi } from "vitest";
import { FALLBACK_CHAT_MODELS, resolveChatModel } from "@/components/materials/chat-model";
import type { ChatModelOption } from "@/lib/api/types";

vi.mock("@/app/actions/chats", () => ({
  listChatModelsAction: vi.fn(),
}));

const MODELS: ChatModelOption[] = [
  { id: "fast", label: "Fast", description: "Fast model.", default: false },
  { id: "balanced", label: "Balanced", description: "Balanced model.", default: true },
  { id: "deep", label: "Deep", description: "Deep model.", default: false },
];

describe("resolveChatModel", () => {
  it("returns the chat's stored model when it exists in the list", () => {
    expect(resolveChatModel("deep", "fast", MODELS)).toBe("deep");
    expect(resolveChatModel("gemini-3.5-flash-lite", "google/gemini-3.1-pro-preview", FALLBACK_CHAT_MODELS)).toBe(
      "gemini-3.5-flash-lite",
    );
  });

  it("falls back to the last-used model when stored is null or invalid", () => {
    expect(resolveChatModel(null, "fast", MODELS)).toBe("fast");
    expect(resolveChatModel("removed-model", "deep", MODELS)).toBe("deep");
  });

  it("falls back to the default model when both stored and last are invalid", () => {
    expect(resolveChatModel(null, null, MODELS)).toBe("balanced");
    expect(resolveChatModel("old-chat-model", "old-last-model", MODELS)).toBe("balanced");
    expect(resolveChatModel(null, "unknown", FALLBACK_CHAT_MODELS)).toBe("gemini-3.8-flash");
  });

  it("falls back to the first model when no model has default=true", () => {
    const noDefault: ChatModelOption[] = MODELS.map((m) => ({ ...m, default: false }));
    expect(resolveChatModel(null, null, noDefault)).toBe("fast");
    expect(resolveChatModel("missing", "also-missing", noDefault)).toBe("fast");
  });
});
