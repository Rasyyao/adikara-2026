/**
 * Chat models a teacher can pick for AI replies.
 * Keep these ids identical to `llm.CHAT_MODEL_CHOICES` in `adikara-ai`.
 */
export const CHAT_MODELS = [
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", description: "Seimbang: cepat dan lengkap (bawaan).", default: true },
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite", description: "Paling cepat dan hemat, untuk pertanyaan singkat.", default: false },
  { id: "google/gemini-3.1-pro-preview", label: "Gemini 3.1 Pro", description: "Paling teliti untuk penjelasan mendalam; lebih lambat.", default: false },
] as const;

export type ChatModelId = (typeof CHAT_MODELS)[number]["id"];

/** Type guard for known chat model ids. */
export const isChatModelId = (v: string): v is ChatModelId => CHAT_MODELS.some((m) => m.id === v);
