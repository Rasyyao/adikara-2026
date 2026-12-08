"use server";

import { ApiError } from "@/lib/api/errors";
import { insightsApi } from "@/lib/api/endpoints";
import type { SessionReport } from "@/lib/api/types";
import { requireActionToken } from "@/lib/auth/dal";
import { isUuid } from "@/lib/validation/auth";
import type { ActionResult } from "./sessions";

// AI feedback on a finished session. Every action re-checks who calls it: Server Actions are public HTTP endpoints.

function describe(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case "network_error":
        return "Tidak bisa terhubung ke server. Periksa koneksi, lalu coba lagi.";
      case "session_not_found":
        return "Sesi tidak ditemukan.";
      case "no_results":
        return "Belum ada kuis yang dikumpulkan di sesi ini, jadi belum ada yang bisa dianalisis.";
      case "session_not_ended":
        return "Analisis baru bisa dibuat setelah sesi selesai.";
      case "unauthorized":
      case "forbidden":
        return "Sesi masuk telah berakhir. Muat ulang halaman.";
    }
  }
  return "Terjadi kesalahan di server. Coba lagi sebentar lagi.";
}

async function call<T>(sessionId: string, run: (token: string) => Promise<T>): Promise<ActionResult<{ data: T }>> {
  if (!isUuid(sessionId)) return { ok: false, message: "Sesi tidak ditemukan." };
  try {
    const token = await requireActionToken("staff");
    return { ok: true, data: await run(token) };
  } catch (error) {
    return { ok: false, message: describe(error) };
  }
}

/** Asks the AI to analyse a finished session's results; the report comes back pending. */
export async function requestSessionFeedbackAction(sessionId: string) {
  return call<SessionReport>(sessionId, async (token) => (await insightsApi.requestFeedback(token, sessionId)).report);
}

/** Fetches the newest AI feedback report for a session, or null when none exists yet. */
export async function getSessionFeedbackAction(sessionId: string) {
  return call<SessionReport | null>(sessionId, async (token) => (await insightsApi.feedback(token, sessionId)).report);
}
