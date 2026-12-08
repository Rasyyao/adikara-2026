"use client";

import { Minimize2, X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";

interface Props {
  title: string;
  /** Small line under the title, e.g. "Soal Blok dari guru". */
  eyebrow?: string;
  onClose: () => void;
  /** "minimize" keeps the work and shows a small chip to come back (a student in class); "close" ends it. */
  closeKind?: "close" | "minimize";
  /** Extra controls in the header, e.g. the teacher's close-problem button. */
  actions?: ReactNode;
  /** The content lays itself out to the full height (its own sidebar and scrolling) instead of one padded scroll. */
  fill?: boolean;
  children: ReactNode;
}

/**
 * A full-screen popup over the page, the way an interactive whiteboard puts an activity in front of the class. Escape
 * or the button closes (or minimises) it. Not a native <dialog>, so the dragged blocks (portaled to <body>) can still
 * float above it.
 */
export function ProblemDialog({ title, eyebrow, onClose, closeKind = "close", actions, fill = false, children }: Props) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    opener.current = document.activeElement;
    ref.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Escape inside the code editor only leaves the editor, and in a block's text box or menu only closes that
      if (e.target instanceof HTMLTextAreaElement) return;
      if (e.composedPath().some((n) => n instanceof Element && n.matches(".blocklyWidgetDiv, .blocklyDropDownDiv"))) return;
      onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      if (opener.current instanceof HTMLElement) opener.current.focus({ preventScroll: true });
    };
  }, []);

  const CloseIcon = closeKind === "minimize" ? Minimize2 : X;
  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
      className="pdialog fixed inset-0 z-[70] flex flex-col overflow-hidden bg-bg outline-none"
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-border bg-surface px-4 py-3 2xl:px-6">
        <div className="min-w-0 flex-1">
          <h1 id={titleId} className="truncate text-h2 font-semibold text-ink">
            {title}
          </h1>
          {eyebrow && <p className="text-small text-muted">{eyebrow}</p>}
        </div>
        {actions}
        <button
          type="button"
          onClick={onClose}
          aria-label={closeKind === "minimize" ? "Kecilkan soal" : "Tutup"}
          title={closeKind === "minimize" ? "Kecilkan (jawabanmu tetap tersimpan)" : "Tutup"}
          className="flex size-11 shrink-0 items-center justify-center rounded-md text-muted hover:bg-bg hover:text-ink"
        >
          <CloseIcon size={20} strokeWidth={2} aria-hidden="true" />
        </button>
      </header>
      <div className={fill ? "min-h-0 flex-1 overflow-y-auto lg:overflow-hidden" : "min-h-0 flex-1 overflow-y-auto p-4 sm:p-5"}>
        {fill ? children : <div className="mx-auto w-full max-w-[1400px]">{children}</div>}
      </div>
    </div>
  );
}
