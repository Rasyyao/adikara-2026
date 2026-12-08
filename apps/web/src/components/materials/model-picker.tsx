"use client";

import { Cpu } from "lucide-react";
import { useId } from "react";
import type { ChatModelOption } from "@/lib/api/types";

export interface ModelPickerProps {
  models: ChatModelOption[];
  value: string;
  onChange: (modelId: string) => void;
  disabled?: boolean;
}

/** Compact native select for choosing the AI model in teacher chat composers. */
export function ModelPicker({ models, value, onChange, disabled = false }: ModelPickerProps) {
  const selectId = useId();
  const selected = models.find((item) => item.id === value);

  return (
    <div className="relative inline-flex max-w-full items-center">
      <label htmlFor={selectId} className="sr-only">
        Model AI
      </label>
      <Cpu
        size={14}
        strokeWidth={1.75}
        aria-hidden="true"
        className="pointer-events-none absolute left-2.5 text-muted"
      />
      <select
        id={selectId}
        value={value}
        disabled={disabled}
        title={selected?.description}
        onChange={(event) => onChange(event.target.value)}
        className="h-8 max-w-full cursor-pointer rounded-md border border-border bg-surface pl-7 pr-2.5 text-caption font-medium text-ink transition-colors duration-150 ease-out hover:border-primary focus:border-primary disabled:cursor-not-allowed disabled:opacity-50"
      >
        {models.map((item) => (
          <option key={item.id} value={item.id}>
            {item.label}
          </option>
        ))}
      </select>
    </div>
  );
}
