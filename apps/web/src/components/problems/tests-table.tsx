"use client";

import { AlertTriangle, Plus, Trash2, Wand2 } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { CodeTest, Json } from "@/lib/api/types";
import { formatLiteral, parseLiteral } from "./test-literal";

const MAX_TESTS = 20;

export interface TestsTableProps {
  params: string[];
  tests: CodeTest[];
  onChange: (tests: CodeTest[]) => void;
  /** Callback opsional untuk mengisi kolom hasil dari kunci jawaban. */
  onFillExpected?: () => void | Promise<void>;
  /** Status sedang menjalankan kunci untuk mengisi kolom hasil. */
  filling?: boolean;
  /** Nilai kunci yang dinaikkan pemanggil saat isi baris diperbarui dari luar. */
  syncKey?: number;
}

interface RowProps {
  index: number;
  params: string[];
  test: CodeTest;
  onChange: (next: CodeTest) => void;
  onRemove: () => void;
}

/** Satu baris kasus uji yang dapat disunting per parameter beserta keluaran dan penanda contoh. */
function TestRow({ index, params, test, onChange, onRemove }: RowProps) {
  const [argTexts, setArgTexts] = useState<string[]>(() =>
    params.map((_, i) => formatLiteral((test.args[i] ?? 0) as Json)),
  );
  const [expectedText, setExpectedText] = useState<string>(() => formatLiteral(test.expected));

  const updateArg = (paramIndex: number, raw: string) => {
    const nextTexts = argTexts.map((val, i) => (i === paramIndex ? raw : val));
    setArgTexts(nextTexts);
    const nextArgs = params.map((_, i) => parseLiteral(nextTexts[i] ?? ""));
    onChange({ ...test, args: nextArgs });
  };

  const updateExpected = (raw: string) => {
    setExpectedText(raw);
    onChange({ ...test, expected: parseLiteral(raw) });
  };

  return (
    <tr className="border-t border-border">
      <td className="px-3 py-2 text-caption font-semibold tabular-nums text-muted">{index + 1}</td>
      {params.length === 0 ? (
        <td className="px-3 py-2 text-caption text-muted">Tanpa parameter</td>
      ) : (
        params.map((param, paramIndex) => (
          <td key={param} className="px-2 py-2">
            <input
              value={argTexts[paramIndex] ?? ""}
              onChange={(e) => updateArg(paramIndex, e.target.value)}
              aria-label={`Kasus ${index + 1}: masukan ${param}`}
              placeholder="0"
              className="h-11 w-full min-w-[84px] rounded-md border border-border bg-bg px-2.5 font-mono text-small text-ink outline-none placeholder:text-muted focus:border-primary"
            />
          </td>
        ))
      )}
      <td className="px-2 py-2">
        <input
          value={expectedText}
          onChange={(e) => updateExpected(e.target.value)}
          aria-label={`Kasus ${index + 1}: keluaran yang benar`}
          placeholder="hasil"
          className="h-11 w-full min-w-[110px] rounded-md border border-border bg-bg px-2.5 font-mono text-small text-ink outline-none placeholder:text-muted focus:border-primary"
        />
      </td>
      <td className="px-2 py-2 text-center">
        <label className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md hover:bg-bg">
          <input
            type="checkbox"
            checked={Boolean(test.example)}
            onChange={(e) => onChange({ ...test, example: e.target.checked })}
            aria-label={`Tampilkan kasus ${index + 1} sebagai contoh siswa`}
            className="size-4 accent-[var(--primary)]"
          />
        </label>
      </td>
      <td className="px-2 py-2 text-right">
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Hapus kasus uji ${index + 1}`}
          className="inline-flex size-11 items-center justify-center rounded-md text-muted transition-colors hover:bg-danger/10 hover:text-danger"
        >
          <Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </td>
    </tr>
  );
}

/** Tabel kasus uji untuk editor soal guru: masukan per parameter, keluaran, penanda contoh, dan peringatan kelengkapan. */
export function TestsTable({
  params,
  tests,
  onChange,
  onFillExpected,
  filling = false,
  syncKey = 0,
}: TestsTableProps) {
  const [rowIds, setRowIds] = useState<number[]>(() => tests.map((_, i) => i));
  const nextIdRef = useRef(tests.length);

  const exampleCount = tests.filter((t) => t.example === true).length;
  const hiddenCount = tests.length - exampleCount;
  const paramsKey = params.join("\u0000");

  const warning =
    tests.length < 2
      ? "Tambahkan minimal 2 kasus uji."
      : exampleCount === 0
        ? "Tandai minimal 1 kasus sebagai contoh agar siswa melihat ilustrasi masukan dan keluaran."
        : hiddenCount === 0
          ? "Sisakan minimal 1 kasus sebagai tes tersembunyi (hapus centang Contoh)."
          : null;

  const handleAdd = () => {
    if (tests.length >= MAX_TESTS) return;
    const id = nextIdRef.current++;
    setRowIds((prev) => [...prev.slice(0, tests.length), id]);
    // Dua kasus pertama otomatis dijadikan contoh; kasus berikutnya menjadi tes tersembunyi.
    const defaultExample = exampleCount < 2;
    onChange([...tests, { args: params.map(() => 0), expected: 0, example: defaultExample }]);
  };

  const handleRemove = (index: number) => {
    setRowIds((prev) => prev.filter((_, i) => i !== index));
    onChange(tests.filter((_, i) => i !== index));
  };

  const handleUpdate = (index: number, next: CodeTest) => {
    onChange(tests.map((item, i) => (i === index ? next : item)));
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-small font-semibold text-ink">Kasus uji ({tests.length})</h3>
          <p className="text-caption text-muted">
            Tulis angka langsung (mis. <code className="font-mono">80</code>), teks biasa (mis.{" "}
            <code className="font-mono">tuntas</code>), <code className="font-mono">true</code>/
            <code className="font-mono">false</code>, atau daftar (<code className="font-mono">[1, 2]</code>).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {onFillExpected && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => void onFillExpected()}
              loading={filling}
              disabled={tests.length === 0 || filling}
              title="Jalankan kunci jawaban untuk mengisi kolom keluaran secara otomatis"
            >
              <Wand2 size={18} strokeWidth={1.75} aria-hidden="true" />
              Isi hasil dari kunci
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={handleAdd} disabled={tests.length >= MAX_TESTS}>
            <Plus size={18} strokeWidth={1.75} aria-hidden="true" />
            Tambah kasus uji
          </Button>
        </div>
      </div>

      {tests.length === 0 ? (
        <p className="rounded-md border border-dashed border-border bg-bg px-4 py-6 text-center text-small text-muted">
          Belum ada kasus uji. Tambahkan minimal 2 kasus: sebagian untuk contoh siswa dan sebagian sebagai tes tersembunyi.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full text-left text-small">
            <thead className="bg-bg text-caption font-semibold text-muted">
              <tr>
                <th className="w-10 px-3 py-2">#</th>
                {params.length === 0 ? (
                  <th className="px-3 py-2">Masukan</th>
                ) : (
                  params.map((param) => (
                    <th key={param} className="px-2 py-2 font-mono">
                      {param}
                    </th>
                  ))
                )}
                <th className="px-2 py-2">Hasil yang benar</th>
                <th className="w-20 px-2 py-2 text-center">Contoh</th>
                <th className="w-14 px-2 py-2 text-right">
                  <span className="sr-only">Hapus</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {tests.map((test, index) => (
                <TestRow
                  key={`${syncKey}-${paramsKey}-${rowIds[index] ?? index}`}
                  index={index}
                  params={params}
                  test={test}
                  onChange={(next) => handleUpdate(index, next)}
                  onRemove={() => handleRemove(index)}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-caption">
        <p className="font-medium text-muted">
          {exampleCount} contoh · {hiddenCount} tes tersembunyi
        </p>
        {warning && (
          <p role="alert" className="inline-flex items-center gap-1.5 font-semibold text-warning">
            <AlertTriangle size={15} strokeWidth={2} className="shrink-0" aria-hidden="true" />
            <span>{warning}</span>
          </p>
        )}
      </div>
    </div>
  );
}
