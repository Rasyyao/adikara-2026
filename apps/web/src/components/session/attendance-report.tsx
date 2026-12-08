"use client";

import { CheckCircle2, CircleDashed, Clock, Code2, Puzzle, UserMinus, UserX } from "lucide-react";
import { useMemo, useState } from "react";
import { StatGrid } from "@/components/dashboard/stat-grid";
import { Cell, EmptyRow, nextSort, PlainHeader, Primary, SortHeader, TableToolbar, type SortState } from "@/components/dashboard/table-parts";
import type { Attendance, AttendanceStatus, ProblemResults } from "@/lib/api/types";

const STATUS: Record<AttendanceStatus, { label: string; Icon: typeof Clock; tone: string }> = {
  present: { label: "Hadir", Icon: CheckCircle2, tone: "text-success" },
  late: { label: "Terlambat", Icon: Clock, tone: "text-warning" },
  absent: { label: "Tidak hadir", Icon: UserX, tone: "text-danger" },
  kicked: { label: "Dikeluarkan", Icon: UserMinus, tone: "text-muted" },
};

const ORDER: AttendanceStatus[] = ["present", "late", "absent", "kicked"];

// Fixed zone so the server and the browser print the same time.
const TIME = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });

type Sort = "name" | "status";

export function AttendanceReport({ attendance }: { attendance: Attendance }) {
  const { summary, students } = attendance;
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("ALL");
  const [sort, setSort] = useState<SortState<Sort> | null>(null);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = students.filter(
      (s) => (status === "ALL" || s.status === status) && (!needle || (s.name ?? "").toLowerCase().includes(needle) || (s.username ?? "").toLowerCase().includes(needle)),
    );
    if (!sort) return filtered;
    const factor = sort.dir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) =>
      sort.key === "name"
        ? (a.name ?? "").localeCompare(b.name ?? "", "id") * factor
        : (ORDER.indexOf(a.status) - ORDER.indexOf(b.status)) * factor,
    );
  }, [students, query, status, sort]);

  const stats = ORDER.map((key) => ({
    label: STATUS[key].label,
    value: String(summary[key]),
    hint: `dari ${summary.total} siswa`,
    icon: key,
  }));

  return (
    <section aria-label="Laporan kehadiran" className="flex flex-col gap-6">
      <StatGrid stats={stats} />

      <div className="overflow-hidden rounded-lg bg-surface">
        <TableToolbar
          title={`Kehadiran ${summary.total} siswa`}
          query={query}
          onQuery={setQuery}
          placeholder="Cari nama atau nama pengguna…"
          filterLabel="Status kehadiran"
          options={[{ value: "ALL", label: "Semua status" }, ...ORDER.map((key) => ({ value: key, label: STATUS[key].label }))]}
          filter={status}
          onFilter={setStatus}
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse">
            <thead>
              <tr className="bg-bg">
                <SortHeader label="Siswa" sortKey="name" sort={sort} onSort={(key) => setSort((s) => nextSort(s, key))} />
                <PlainHeader>Jam masuk</PlainHeader>
                <SortHeader label="Status" sortKey="status" sort={sort} onSort={(key) => setSort((s) => nextSort(s, key))} />
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                <EmptyRow colSpan={3} query={query} />
              ) : (
                visible.map((student) => {
                  const { label, Icon, tone } = STATUS[student.status];
                  return (
                    <tr key={student.student_id} className="border-t border-border transition-colors duration-150 ease-out hover:bg-bg">
                      <Cell>
                        <Primary title={student.name ?? "Tanpa nama"} subtitle={student.username ?? "—"} />
                      </Cell>
                      <Cell className="whitespace-nowrap text-muted">{student.joined_at ? TIME.format(new Date(student.joined_at)) : "—"}</Cell>
                      <Cell>
                        <span className={`inline-flex items-center gap-1 rounded-sm border border-border bg-surface px-2 py-1 text-small font-semibold ${tone}`}>
                          <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
                          {label}
                        </span>
                      </Cell>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

const PROBLEM_STATUS = {
  solved: { label: "Selesai", Icon: CheckCircle2, tone: "text-success" },
  working: { label: "Mengerjakan", Icon: Clock, tone: "text-primary" },
  waiting: { label: "Belum membuka", Icon: CircleDashed, tone: "text-muted" },
} as const;

function formatSolveDuration(ms: number | null): string {
  if (ms === null) return "—";
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds} dtk` : `${Math.floor(seconds / 60)} mnt ${seconds % 60} dtk`;
}

/** Ended-session Soal Blok results rendered under the attendance report in the same table style. */
export function ProblemResultsReport({ results }: { results: ProblemResults[] }) {
  return (
    <section aria-label="Hasil Soal Blok" className="flex flex-col gap-4">
      <h2 className="text-h2 font-semibold text-ink">Hasil Soal Blok</h2>
      {results.length === 0 ? (
        <div className="rounded-lg border border-border bg-surface p-6 text-center text-body text-muted">Tidak ada Soal Blok di sesi ini.</div>
      ) : (
        <div className="flex flex-col gap-6">
          {results.map((item) => (
            <div key={item.problem.id} className="overflow-hidden rounded-lg bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
                <div className="min-w-0">
                  <h3 className="text-h3 font-semibold text-ink">{item.problem.title}</h3>
                  <p className="mt-0.5 text-small text-muted">
                    {item.summary.solved} dari {item.summary.joined} siswa selesai
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-bg px-2.5 py-1 text-small font-semibold text-ink">
                    <Puzzle size={16} strokeWidth={1.75} className="text-primary" aria-hidden="true" />
                    {item.summary.solved_blocks} Blok
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-bg px-2.5 py-1 text-small font-semibold text-ink">
                    <Code2 size={16} strokeWidth={1.75} className="text-primary" aria-hidden="true" />
                    {item.summary.solved_code} JavaScript
                  </span>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse">
                  <thead>
                    <tr className="bg-bg">
                      <PlainHeader>Siswa</PlainHeader>
                      <PlainHeader>Status</PlainHeader>
                      <PlainHeader>Tes lulus</PlainHeader>
                      <PlainHeader>Cara</PlainHeader>
                      <PlainHeader>Waktu</PlainHeader>
                    </tr>
                  </thead>
                  <tbody>
                    {item.students.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-6 py-12 text-center text-body text-muted">
                          Belum ada siswa di sesi ini.
                        </td>
                      </tr>
                    ) : (
                      item.students.map((student) => {
                        const { label, Icon, tone } = PROBLEM_STATUS[student.status];
                        const allPassed = Boolean(
                          student.last_check &&
                            student.last_check.total > 0 &&
                            student.last_check.passed === student.last_check.total,
                        );
                        return (
                          <tr key={student.student_id} className="border-t border-border transition-colors duration-150 ease-out hover:bg-bg">
                            <Cell>
                              <Primary title={student.name || "Tanpa nama"} subtitle={student.username ?? "—"} />
                            </Cell>
                            <Cell>
                              <span className={`inline-flex items-center gap-1 rounded-sm border border-border bg-surface px-2 py-1 text-small font-semibold ${tone}`}>
                                <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
                                {label}
                              </span>
                            </Cell>
                            <Cell className="whitespace-nowrap tabular-nums">
                              {student.last_check ? (
                                <span className={allPassed ? "font-semibold text-success" : "text-ink"}>
                                  Tes lulus {student.last_check.passed}/{student.last_check.total}
                                </span>
                              ) : (
                                <span className="text-muted">—</span>
                              )}
                            </Cell>
                            <Cell className="whitespace-nowrap">
                              {student.solved_with === "blocks" ? (
                                <span className="inline-flex items-center gap-1.5 text-ink">
                                  <Puzzle size={16} strokeWidth={1.75} className="text-primary" aria-hidden="true" />
                                  Blok
                                </span>
                              ) : student.solved_with === "code" ? (
                                <span className="inline-flex items-center gap-1.5 text-ink">
                                  <Code2 size={16} strokeWidth={1.75} className="text-primary" aria-hidden="true" />
                                  JavaScript
                                </span>
                              ) : (
                                <span className="text-muted">—</span>
                              )}
                            </Cell>
                            <Cell className="whitespace-nowrap tabular-nums text-muted">{formatSolveDuration(student.duration_ms)}</Cell>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
