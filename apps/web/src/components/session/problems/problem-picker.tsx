"use client";

import { AlertTriangle, CheckCircle2, CircleDashed, Code2, ExternalLink, Loader2, Puzzle, Send, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { listProblemsAction, setProblemStatusAction } from "@/app/actions/problems";
import { sendProblemAction } from "@/app/actions/session-problems";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import type { ProblemSummary, SessionProblemView } from "@/lib/api/types";
import { pickerItemState } from "./picker-state";

export interface BoardProblemPayload {
  sessionProblemId: string;
  problemId: string | null;
  title: string;
  modes: { blocks: boolean; code: boolean };
}

interface PickerProps {
  sessionId: string;
  materialId: string | null;
  layout?: "modal" | "panel";
  onPutOnBoard?: (payload: BoardProblemPayload, sent: SessionProblemView) => void;
  onSent?: (sent: SessionProblemView) => void;
  onBusyChange?: (busy: boolean) => void;
}

/**
 * Shared Soal Blok picker used by both the live-session top bar modal and the whiteboard Materi panel.
 * Handles draft readiness, status badges, and a single send flow without silent board-card fallbacks.
 */
export function ProblemPicker({ sessionId, materialId, layout = "modal", onPutOnBoard, onSent, onBusyChange }: PickerProps) {
  const toast = useToast();
  const [items, setItems] = useState<ProblemSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState<{ id: string; withCard: boolean } | null>(null);

  useEffect(() => {
    let alive = true;
    listProblemsAction().then((r) => {
      if (!alive) return;
      if (r.ok) {
        setItems([...r.data].sort((a, b) => Number(b.material?.id === materialId) - Number(a.material?.id === materialId)));
        setError(null);
      } else {
        setError(r.message);
      }
    });
    return () => {
      alive = false;
    };
  }, [materialId]);

  useEffect(() => {
    onBusyChange?.(sending !== null);
  }, [onBusyChange, sending]);

  const send = async (problem: ProblemSummary, withBoardCard: boolean) => {
    const state = pickerItemState(problem);
    if (state.kind === "incomplete-draft" || sending !== null) return;

    setSending({ id: problem.id, withCard: withBoardCard });
    if (state.kind === "complete-draft") {
      const statusResult = await setProblemStatusAction(problem.id, "ready");
      if (!statusResult.ok) {
        setSending(null);
        toast.error(statusResult.message ?? "Soal Blok gagal ditandai siap.");
        return;
      }
      setItems((current) => current?.map((item) => (item.id === problem.id ? { ...item, status: "ready" } : item)) ?? null);
    }

    const result = await sendProblemAction(sessionId, problem.id);
    setSending(null);
    if (!result.ok) {
      toast.error(result.message ?? "Soal Blok gagal dikirim.");
      return;
    }

    const sent = result.data.problem;
    if (withBoardCard && onPutOnBoard) {
      toast.success(`“${sent.title}” dikirim ke kelas dan ditempel di papan.`);
      onPutOnBoard(
        {
          sessionProblemId: sent.id,
          problemId: problem.id,
          title: sent.title,
          modes: sent.modes,
        },
        sent,
      );
      return;
    }

    toast.success(`“${sent.title}” dikirim ke siswa.`);
    onSent?.(sent);
  };

  const cardSurface = layout === "panel" ? "bg-bg" : "bg-surface";

  return (
    <div className="flex flex-col gap-3">
      <p className="text-caption leading-relaxed text-muted">Soal Blok muncul sebagai popup di layar siswa dan sebagai kartu di papan.</p>

      {error ? (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      ) : items === null ? (
        <p className="flex items-center gap-2 text-small text-muted">
          <Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
          Memuat Soal Blok…
        </p>
      ) : items.length === 0 ? (
        <div className={`flex flex-col items-center gap-2.5 rounded-md border border-dashed border-border p-4 text-center ${cardSurface}`}>
          <p className="text-small text-muted">Belum ada Soal Blok. Buat soal dengan AI atau manual di halaman Soal Blok terlebih dahulu.</p>
          <Link
            href="/teacher/problems"
            target="_blank"
            rel="noopener"
            className="inline-flex min-h-11 items-center gap-1.5 text-small font-semibold text-primary hover:underline"
          >
            Buka halaman Soal Blok
            <ExternalLink size={14} strokeWidth={2} aria-hidden="true" />
          </Link>
        </div>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {items.map((p) => {
            const state = pickerItemState(p);
            const incomplete = state.kind === "incomplete-draft";
            const busyThis = sending?.id === p.id;
            const primaryLabel = state.kind === "complete-draft" ? "Tandai siap & kirim" : "Kirim ke kelas";

            return (
              <li key={p.id} className={`flex flex-col gap-2.5 rounded-lg border border-border p-3 ${cardSurface}`}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {p.status === "ready" ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-sm bg-success/10 px-2 py-0.5 text-caption font-semibold text-success">
                        <CheckCircle2 size={14} strokeWidth={2} aria-hidden="true" />
                        Siap
                      </span>
                    ) : (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-border bg-surface px-2 py-0.5 text-caption font-semibold text-muted">
                        <CircleDashed size={14} strokeWidth={2} aria-hidden="true" />
                        Draf
                      </span>
                    )}
                    {p.modes.blocks && (
                      <span className="inline-flex items-center gap-1 rounded-sm bg-primary-tint px-1.5 py-0.5 text-caption font-semibold text-primary">
                        <Puzzle size={12} strokeWidth={2} aria-hidden="true" />
                        Blok
                      </span>
                    )}
                    {p.modes.code && (
                      <span className="inline-flex items-center gap-1 rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-caption font-semibold text-muted">
                        <Code2 size={12} strokeWidth={2} aria-hidden="true" />
                        JS
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 break-words text-small font-semibold text-ink">{p.title}</p>
                  {p.story && <p className="mt-0.5 line-clamp-2 text-caption text-muted">{p.story}</p>}
                  {p.material && <p className="mt-0.5 text-caption text-muted">{p.material.id === materialId ? "Materi sesi ini" : p.material.title}</p>}
                </div>

                {incomplete && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-caption">
                    <span className="inline-flex items-center gap-1.5 font-medium text-warning">
                      <AlertTriangle size={14} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                      {state.reason}
                    </span>
                    <Link
                      href={`/teacher/problems/${p.id}`}
                      target="_blank"
                      rel="noopener"
                      className="inline-flex min-h-8 items-center gap-1 font-semibold text-primary hover:underline"
                    >
                      Lengkapi di editor
                      <ExternalLink size={13} strokeWidth={2} aria-hidden="true" />
                    </Link>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    onClick={() => void send(p, true)}
                    loading={busyThis && sending.withCard}
                    disabled={sending !== null || incomplete}
                    aria-label={`${primaryLabel}: ${p.title}`}
                    className="min-h-11 px-3 text-small"
                  >
                    <Send size={15} strokeWidth={1.75} aria-hidden="true" />
                    {primaryLabel}
                  </Button>
                  <button
                    type="button"
                    onClick={() => void send(p, false)}
                    disabled={sending !== null || incomplete}
                    aria-label={`Kirim tanpa kartu di papan: ${p.title}`}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2.5 text-small font-semibold text-primary transition-colors hover:bg-primary-tint disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busyThis && !sending.withCard && <Loader2 size={15} strokeWidth={2} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                    Kirim tanpa kartu di papan
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Modal wrapper around the shared Soal Blok picker, opened from the live-session top bar. */
export function ProblemPickerModal({
  sessionId,
  materialId,
  onClose,
  onPutOnBoard,
  onSent,
}: {
  sessionId: string;
  materialId: string | null;
  onClose: () => void;
  onPutOnBoard: (payload: BoardProblemPayload, sent: SessionProblemView) => void;
  onSent: (sent: SessionProblemView) => void;
}) {
  const id = useId();
  const [busy, setBusy] = useState(false);

  return (
    <Modal open onClose={() => !busy && onClose()} labelledBy={`${id}-title`} className="max-w-[680px]">
      <div className="flex items-start justify-between gap-3">
        <h2 id={`${id}-title`} className="text-h2 font-semibold text-ink">
          Kirim Soal Blok
        </h2>
        <button
          type="button"
          onClick={() => !busy && onClose()}
          disabled={busy}
          aria-label="Tutup"
          className="flex size-11 shrink-0 items-center justify-center rounded-md text-muted hover:bg-bg hover:text-ink disabled:opacity-50"
        >
          <X size={20} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
      <div className="mt-3 max-h-[65dvh] overflow-y-auto">
        <ProblemPicker sessionId={sessionId} materialId={materialId} layout="modal" onPutOnBoard={onPutOnBoard} onSent={onSent} onBusyChange={setBusy} />
      </div>
    </Modal>
  );
}
