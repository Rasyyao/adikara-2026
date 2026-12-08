import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AiFeedback } from "@/components/dashboard/insights/ai-feedback";
import { HardestQuestions, WeakTopics, dateTime } from "@/components/dashboard/insights/insight-panels";
import { BackLink } from "@/components/session/back-link";
import { AttendanceReport, ProblemResultsReport } from "@/components/session/attendance-report";
import { StatusChip } from "@/components/session/status-chip";
import { SessionWhiteboard } from "@/components/session/session-whiteboard";
import type { BoardMaterialInfo } from "@/components/session/board/material-panel";
import { TeacherLiveSession } from "@/components/session/teacher-live-session";
import { CenteredLoader } from "@/components/ui/loaders";
import { ApiError } from "@/lib/api/errors";
import { classesApi, insightsApi, teacherChatsApi, teacherSessionProblemsApi, teacherSessionsApi } from "@/lib/api/endpoints";
import type { ProblemResults } from "@/lib/api/types";
import { requireViewer } from "@/lib/auth/dal";
import { isUuid } from "@/lib/validation/auth";

export const metadata = { title: "Sesi kelas" };

// An AI reply that can hold a mindmap, a test or a visualization; the other replies are not sent to the browser.
const HOLDS_MATERIAL = /```(?:mindmap|assessment|json|visual)|"nodes"|"questions"|"(?:items|columns)"|[├└]──/;

/** The assigned material for the whiteboard: its files and the replies with mindmaps, tests and visualizations. A failure only means an empty panel. */
async function loadMaterialInfo(token: string, material: { id: string; title: string } | null): Promise<BoardMaterialInfo | null> {
  if (!material) return null;
  try {
    const [chat, messages] = await Promise.all([teacherChatsApi.get(token, material.id), teacherChatsApi.messages(token, material.id, { limit: 200 })]);
    return {
      id: material.id,
      title: material.title,
      files: chat.materials.map((m) => ({ id: m.id, title: m.title, file_type: m.file_type })),
      messages: messages.items.filter((m) => m.role === "ASSISTANT" && HOLDS_MATERIAL.test(m.content)).map((m) => ({ id: m.id, content: m.content })),
    };
  } catch {
    return { id: material.id, title: material.title, files: [], messages: [] };
  }
}

async function SessionContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const { token } = await requireViewer("staff");

  let detail;
  try {
    detail = await teacherSessionsApi.get(token, id);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) notFound();
    throw error;
  }
  const [classes, chats] = await Promise.all([
    classesApi.list(token).catch(() => ({ items: [] })),
    teacherChatsApi.list(token).catch(() => ({ items: [] })),
  ]);
  const className = classes.items.find((c) => c.id === detail.session.class_id)?.name ?? "Kelas";

  if (detail.session.status === "ENDED") {
    const [attendance, saved, sessionProblems, insights] = await Promise.all([
      teacherSessionsApi.attendance(token, id),
      teacherSessionsApi.board(token, id).catch(() => ({ board: null, updated_at: null })),
      teacherSessionProblemsApi.list(token, id).catch(() => ({ items: [] })),
      insightsApi.forSession(token, id).catch(() => null),
    ]);
    const problemResults = (
      await Promise.all(sessionProblems.items.map((item) => teacherSessionProblemsApi.results(token, id, item.id).catch(() => null)))
    ).filter((r): r is ProblemResults => r !== null);
    return (
      <div className="flex flex-col gap-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <BackLink href="/teacher/history" label="Kembali ke riwayat sesi" />
            <h1 className="mt-2 text-h1 font-semibold">{className}</h1>
            <p className="mt-1 text-body text-muted">Laporan kehadiran, hasil kuis, dan analisis AI untuk sesi ini.</p>
            {insights && (
              <p className="mt-1 text-small text-muted">
                {dateTime(insights.session.date)}
                {insights.session.material_title ? ` · ${insights.session.material_title}` : ""}
              </p>
            )}
          </div>
          <StatusChip status="ENDED" />
        </header>
        <AttendanceReport attendance={attendance} />
        {insights ? (
          <>
            <AiFeedback key={id} sessionId={id} initial={insights.report} hasResults={insights.totals.submissions > 0} />
            {insights.totals.submissions > 0 && (
              <>
                <HardestQuestions items={insights.hardest_questions} />
                <WeakTopics items={insights.topics} />
              </>
            )}
          </>
        ) : (
          <div className="rounded-xl border border-border bg-surface p-6 text-center text-small text-muted">
            Analisis sesi belum bisa dimuat. Muat ulang halaman untuk mencoba lagi.
          </div>
        )}
        <ProblemResultsReport results={problemResults} />
        {saved.board && saved.board.elements.length > 0 && (
          <section className="flex flex-col gap-3">
            <h2 className="text-h3 font-semibold">Papan tulis sesi</h2>
            <SessionWhiteboard sessionId={id} initial={saved.board} readOnly sessionEnded />
          </section>
        )}
      </div>
    );
  }

  const [saved, materialInfo] = await Promise.all([
    teacherSessionsApi.board(token, id).catch(() => ({ board: null, updated_at: null })),
    loadMaterialInfo(token, detail.material),
  ]);
  return <TeacherLiveSession sessionId={id} className={className} initial={detail} materials={chats.items} board={saved.board} materialInfo={materialInfo} />;
}

export default function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<CenteredLoader label="Memuat sesi…" />}>
      <SessionContent params={params} />
    </Suspense>
  );
}
