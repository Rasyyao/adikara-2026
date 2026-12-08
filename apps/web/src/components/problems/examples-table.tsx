"use client";

import { CheckCircle2, XCircle } from "lucide-react";
import { Fragment } from "react";
import type { BlockCheck, Json, StudentExample } from "@/lib/api/types";
import { formatValue, type Value } from "@/lib/block-program";

export interface ExamplesTableProps {
  params: string[];
  examples: StudentExample[];
  hiddenCount: number;
  check?: BlockCheck | null;
}

function formatJson(value: Json): string {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return JSON.stringify(value);
  }
  return formatValue(value as Value);
}

/**
 * The problem's worked examples: one column per parameter and one for the right result. After a check each row also
 * says whether the student's program got it right, and what it gave instead.
 */
export function ExamplesTable({ params, examples, hiddenCount, check }: ExamplesTableProps) {
  const hasResults = Boolean(check && check.errors.length === 0 && check.examples.length > 0);
  const hidden = hasResults && check ? check.hidden : null;
  const hiddenOk = hidden !== null && hidden.passed === hidden.total;

  return (
    <section aria-label="Contoh masukan dan keluaran" className="flex flex-col gap-2">
      <h3 className="text-body font-semibold">Contoh</h3>

      {examples.length === 0 ? (
        <p className="text-small text-muted">Belum ada contoh masukan.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-small">
            <thead className="text-muted">
              <tr>
                {params.map((p) => (
                  <th key={p} scope="col" className="py-2 pr-3 font-mono font-medium">
                    {p}
                  </th>
                ))}
                <th scope="col" className="py-2 pr-3 font-medium">
                  Hasil yang benar
                </th>
                {hasResults && (
                  <th scope="col" className="py-2 font-medium">
                    Jawabanmu
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="text-ink">
              {examples.map((ex, i) => {
                const outcome = hasResults ? check?.examples[i] : undefined;
                return (
                  <Fragment key={i}>
                    <tr className="border-t border-border align-top">
                      {params.map((p, j) => (
                        <td key={p} className="break-words py-2 pr-3 font-mono">
                          {formatJson(ex.args[j] ?? null)}
                        </td>
                      ))}
                      <td className="break-words py-2 pr-3 font-mono font-semibold">{formatJson(ex.expected)}</td>
                      {hasResults && (
                        <td className="py-2">
                          {outcome && (
                            <span className={`inline-flex items-center gap-1 font-semibold ${outcome.pass ? "text-success" : "text-danger"}`}>
                              {outcome.pass ? (
                                <CheckCircle2 size={16} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                              ) : (
                                <XCircle size={16} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                              )}
                              {outcome.pass ? "Benar" : "Salah"}
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                    {outcome && !outcome.pass && (
                      <tr>
                        <td colSpan={params.length + 2} className="break-words pb-2 text-danger">
                          {outcome.error ? (
                            outcome.error
                          ) : !outcome.got || outcome.got === "undefined" ? (
                            "Programmu belum mengembalikan nilai."
                          ) : (
                            <>
                              Programmu menghasilkan <code className="font-mono font-semibold">{outcome.got}</code>
                            </>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {hidden && hidden.total > 0 ? (
        <p className={`flex items-center gap-1 text-small font-semibold ${hiddenOk ? "text-success" : "text-danger"}`}>
          {hiddenOk ? (
            <CheckCircle2 size={16} strokeWidth={2} className="shrink-0" aria-hidden="true" />
          ) : (
            <XCircle size={16} strokeWidth={2} className="shrink-0" aria-hidden="true" />
          )}
          {hidden.passed} dari {hidden.total} tes tersembunyi lulus
        </p>
      ) : hiddenCount > 0 ? (
        <p className="text-small text-muted">Ada {hiddenCount} tes lain yang tersembunyi.</p>
      ) : null}
    </section>
  );
}
