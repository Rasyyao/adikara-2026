"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { listChatModelsAction } from "@/app/actions/chats";
import type { ChatModelOption } from "@/lib/api/types";

/** Used before the server responds or if fetching the model list fails. */
export const FALLBACK_CHAT_MODELS: ChatModelOption[] = [
  {
    id: "gemini-3.8-flash",
    label: "Gemini 3.8 Flash",
    description: "Seimbang: cepat dan lengkap (bawaan).",
    default: true,
  },
  {
    id: "gemini-3.5-flash-lite",
    label: "Gemini 3.5 Flash Lite",
    description: "Paling cepat dan hemat, untuk pertanyaan singkat.",
    default: false,
  },
  {
    id: "google/gemini-3.1-pro-preview",
    label: "Gemini 3.1 Pro",
    description: "Paling teliti untuk penjelasan mendalam; lebih lambat.",
    default: false,
  },
];

const LAST_MODEL_KEY = "adikara:chat-model:last";
const chatModelKey = (chatId: string) => `adikara:chat-model:${chatId}`;

/** Picks the active model: the chat's saved choice, then the last-used choice, then the default, then the first option. */
export function resolveChatModel(stored: string | null, last: string | null, models: ChatModelOption[]): string {
  const list = models.length > 0 ? models : FALLBACK_CHAT_MODELS;
  if (stored && list.some((m) => m.id === stored)) return stored;
  if (last && list.some((m) => m.id === last)) return last;
  return list.find((m) => m.default)?.id ?? list[0].id;
}

let cachedModels: ChatModelOption[] | null = null;
let modelsPromise: Promise<ChatModelOption[] | null> | null = null;

function loadChatModels(): Promise<ChatModelOption[] | null> {
  if (cachedModels) return Promise.resolve(cachedModels);
  if (!modelsPromise) {
    modelsPromise = listChatModelsAction()
      .then((res) => {
        if (res.ok && Array.isArray(res.models) && res.models.length > 0) {
          cachedModels = res.models;
          return res.models;
        }
        return null;
      })
      .catch(() => null);
  }
  return modelsPromise;
}

const memoryStore = new Map<string, string>();
const listeners = new Set<() => void>();

function readStorage(key: string): string | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const value = window.localStorage.getItem(key);
      if (value !== null) return value;
    }
  } catch {
    // fall back to in-memory store when storage is unavailable
  }
  return memoryStore.get(key) ?? null;
}

function writeStorage(key: string, value: string): void {
  memoryStore.set(key, value);
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // ignore storage errors (SSR, quota, private mode)
  }
}

function subscribeStorage(callback: () => void): () => void {
  listeners.add(callback);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(callback);
    };
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith("adikara:chat-model:")) {
      callback();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(callback);
    window.removeEventListener("storage", onStorage);
  };
}

function notifyStorage(): void {
  for (const listener of listeners) listener();
}

/**
 * Loads available chat models once (shared across both chat UIs) and persists the selected model
 * per chat and as the last-used default in localStorage.
 */
export function useChatModel(chatId: string | null): {
  models: ChatModelOption[];
  model: string;
  setModel: (modelId: string) => void;
  rememberFor: (newChatId: string) => void;
} {
  const [models, setModels] = useState<ChatModelOption[]>(() => cachedModels ?? FALLBACK_CHAT_MODELS);

  useEffect(() => {
    let active = true;
    void loadChatModels().then((loaded) => {
      if (active && loaded) setModels(loaded);
    });
    return () => {
      active = false;
    };
  }, []);

  const model = useSyncExternalStore(
    subscribeStorage,
    () => resolveChatModel(chatId ? readStorage(chatModelKey(chatId)) : null, readStorage(LAST_MODEL_KEY), models),
    () => resolveChatModel(null, null, models),
  );

  const setModel = useCallback(
    (modelId: string) => {
      writeStorage(LAST_MODEL_KEY, modelId);
      if (chatId) writeStorage(chatModelKey(chatId), modelId);
      notifyStorage();
    },
    [chatId],
  );

  const rememberFor = useCallback(
    (newChatId: string) => {
      if (!newChatId) return;
      writeStorage(chatModelKey(newChatId), model);
      notifyStorage();
    },
    [model],
  );

  return { models, model, setModel, rememberFor };
}
