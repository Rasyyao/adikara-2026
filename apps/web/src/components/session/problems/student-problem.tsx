"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { checkSessionBlocksAction, playProblemAction, reportSessionCodeAction } from "@/app/actions/session-problems";
import { ProblemDialog } from "@/components/problems/problem-dialog";
import { ProblemSolver } from "@/components/problems/problem-solver";
import type { StudentProblem } from "@/lib/api/types";

/**
 * A problem the teacher sent, in a popup over the class board. Opening it starts the student's attempt; blocks are
 * checked by the API, code runs here and its result is recorded. Minimising keeps the work; the teacher closing the
 * problem leaves it readable but no longer answerable.
 */
const studentProblemCache = new Map<string, StudentProblem>();

export function StudentProblemPopup({ sessionId, problemId, closed, onMinimize }: { sessionId: string; problemId: string; closed: boolean; onMinimize: () => void }) {
  const cacheKey = `${sessionId}:${problemId}`;
  const [data, setData] = useState<StudentProblem | null>(() => studentProblemCache.get(cacheKey) ?? null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    playProblemAction(sessionId, problemId).then((r) => {
      if (!alive) return;
      if (r.ok) {
        studentProblemCache.set(cacheKey, r.data);
        setData(r.data);
      } else {
        setError(r.message);
      }
    });
    return () => {
      alive = false;
    };
  }, [cacheKey, problemId, sessionId]);

  const isClosed = closed || data?.problem.status === "closed";

  return (
    <ProblemDialog eyebrow="Soal Blok dari guru" title={data?.problem.title ?? "Soal"} onClose={onMinimize} closeKind="minimize" fill={!error}>
      {error ? (
        <p role="alert" className="p-5 text-small text-danger">
          {error}
        </p>
      ) : !data ? (
        <p className="flex items-center gap-2 p-5 text-small text-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          Membuka soal…
        </p>
      ) : (
        <ProblemSolver
          title={data.problem.title}
          story={data.problem.story}
          challenge={data.problem.challenge}
          closed={isClosed}
          initial={{ workspace: data.attempt.block_answer, code: data.attempt.code, solved: data.attempt.solved_with ? [data.attempt.solved_with] : [] }}
          checkBlocks={async (workspace) => {
            const result = await checkSessionBlocksAction(sessionId, problemId, workspace);
            return result.ok ? { ok: true, data: result.data.result } : result;
          }}
          onCodeRun={(code, passed, total) => reportSessionCodeAction(sessionId, problemId, { code, passed, total })}
        />
      )}
    </ProblemDialog>
  );
}
