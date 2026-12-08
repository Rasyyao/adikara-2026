"use client";

import { TOOLBOX_GROUPS, type ToolboxGroup } from "@/lib/block-program";

const GROUP_LABEL: Record<ToolboxGroup, string> = {
  variabel: "Variabel",
  matematika: "Matematika",
  logika: "Logika",
  jika: "Jika",
  ulangi: "Ulangi",
  teks: "Teks",
  daftar: "Daftar",
};

const ALWAYS_ON_LABELS = ["Fungsi", "Nilai"] as const;

export interface ToolboxPickerProps {
  value: string[];
  onChange: (next: string[]) => void;
}

/** Pemilih kategori blok yang tersedia di kotak blok siswa; Fungsi dan Nilai selalu aktif. */
export function ToolboxPicker({ value, onChange }: ToolboxPickerProps) {
  const active = new Set(value);

  const toggle = (group: ToolboxGroup) => {
    const next = new Set(active);
    if (next.has(group)) next.delete(group);
    else next.add(group);
    // Pertahankan urutan baku TOOLBOX_GROUPS agar tersimpan rapi.
    onChange(TOOLBOX_GROUPS.filter((g) => next.has(g)));
  };

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-small font-semibold text-ink">Kategori blok untuk siswa</legend>
      <p className="text-caption text-muted">
        Pilih kategori blok yang muncul di layar siswa. Fungsi dan Nilai selalu tersedia.
      </p>
      <div className="mt-1 flex flex-wrap gap-2">
        {ALWAYS_ON_LABELS.map((label) => (
          <label
            key={label}
            className="inline-flex min-h-11 cursor-not-allowed items-center gap-2 rounded-md border border-border bg-bg px-3 text-small font-medium text-muted"
          >
            <input type="checkbox" checked disabled className="size-4 accent-[var(--primary)]" />
            <span>{label}</span>
            <span className="text-caption">(selalu aktif)</span>
          </label>
        ))}
        {TOOLBOX_GROUPS.map((group) => {
          const checked = active.has(group);
          return (
            <label
              key={group}
              className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 text-small font-medium transition-colors ${
                checked
                  ? "border-primary bg-primary-tint text-ink"
                  : "border-border bg-surface text-muted hover:border-primary/40 hover:text-ink"
              }`}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => toggle(group)}
                className="size-4 accent-[var(--primary)]"
              />
              <span>{GROUP_LABEL[group]}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
