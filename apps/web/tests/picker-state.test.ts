import { describe, expect, it } from "vitest";
import { pickerItemState } from "@/components/session/problems/picker-state";

describe("pickerItemState", () => {
  it("returns ready for ready problems regardless of issues representation", () => {
    expect(pickerItemState({ status: "ready", issues: 0 })).toEqual({ kind: "ready" });
    expect(pickerItemState({ status: "ready", issues: [] })).toEqual({ kind: "ready" });
  });

  it("returns complete-draft when a draft has no remaining issues", () => {
    expect(pickerItemState({ status: "draft", issues: 0 })).toEqual({ kind: "complete-draft" });
    expect(pickerItemState({ status: "draft", issues: [] })).toEqual({ kind: "complete-draft" });
    expect(pickerItemState({ status: "draft", issues: [" ", ""] })).toEqual({ kind: "complete-draft" });
  });

  it("returns incomplete-draft with count reason when issues is a positive number", () => {
    expect(pickerItemState({ status: "draft", issues: 1 })).toEqual({
      kind: "incomplete-draft",
      reason: "Masih ada 1 bagian yang belum lengkap",
    });
    expect(pickerItemState({ status: "draft", issues: 3 })).toEqual({
      kind: "incomplete-draft",
      reason: "Masih ada 3 bagian yang belum lengkap",
    });
  });

  it("returns incomplete-draft with mapped or plain reason when issues is a non-empty string list", () => {
    expect(pickerItemState({ status: "draft", issues: ["solution_missing"] })).toEqual({
      kind: "incomplete-draft",
      reason: "Kunci jawaban belum lengkap",
    });
    expect(pickerItemState({ status: "draft", issues: ["Kunci jawaban belum lengkap"] })).toEqual({
      kind: "incomplete-draft",
      reason: "Kunci jawaban belum lengkap",
    });
    expect(pickerItemState({ status: "draft", issues: ["story_missing", "solution_missing"] })).toEqual({
      kind: "incomplete-draft",
      reason: "Masih ada 2 bagian yang belum lengkap",
    });
  });
});
