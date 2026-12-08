import { describe, expect, it } from "vitest";
import {
  LETTERS,
  contextLine,
  optionLine,
  practiceAsText,
  wrongSummary,
} from "@/components/dashboard/insights/insight-format";

describe("insight-format", () => {
  it("exports standard four option letters", () => {
    expect(LETTERS).toEqual(["A", "B", "C", "D"]);
  });

  describe("wrongSummary", () => {
    it("formats wrong count out of answered students", () => {
      expect(wrongSummary({ wrong: 3, answered: 4 })).toBe("3 dari 4 siswa salah");
      expect(wrongSummary({ wrong: 1, answered: 1 })).toBe("1 dari 1 siswa salah");
      expect(wrongSummary({ wrong: 0, answered: 12 })).toBe("0 dari 12 siswa salah");
    });
  });

  describe("optionLine", () => {
    it("joins option letter and text when text is present", () => {
      expect(optionLine("D", "Fungsi Main()")).toBe("D. Fungsi Main()");
      expect(optionLine(" B ", "  Tipe data int  ")).toBe("B. Tipe data int");
    });

    it("returns only the letter when text is missing or blank", () => {
      expect(optionLine("D", null)).toBe("D");
      expect(optionLine("D", undefined)).toBe("D");
      expect(optionLine("D", "")).toBe("D");
      expect(optionLine("D", "   ")).toBe("D");
    });
  });

  describe("contextLine", () => {
    it("joins material title, page and quiz title with middle dots", () => {
      expect(
        contextLine({
          material_title: "Pemrograman Dasar C#",
          page: "Halaman 3",
          quiz_title: "Pre-Test Struktur Program",
        }),
      ).toBe("Pemrograman Dasar C# · Halaman 3 · Pre-Test Struktur Program");
    });

    it("skips empty, null and undefined parts", () => {
      expect(
        contextLine({
          material_title: "  ",
          page: null,
          quiz_title: "Kuis Variabel",
        }),
      ).toBe("Kuis Variabel");
      expect(
        contextLine({
          material_title: "Algoritma",
          page: undefined,
          quiz_title: "",
        }),
      ).toBe("Algoritma");
      expect(contextLine({})).toBe("");
    });

    it("deduplicates repeated parts case-insensitively while preserving order", () => {
      expect(
        contextLine({
          material_title: "Pemrograman Dasar C#",
          page: "Halaman 3",
          quiz_title: "pemrograman dasar c#",
        }),
      ).toBe("Pemrograman Dasar C# · Halaman 3");
      expect(
        contextLine({
          material_title: "Pre-Test C#",
          page: null,
          quiz_title: "  Pre-Test C#  ",
        }),
      ).toBe("Pre-Test C#");
    });
  });

  describe("practiceAsText", () => {
    it("formats question, lettered options, answer and explanation for copying", () => {
      const text = practiceAsText({
        question: "Method mana yang menjadi titik awal eksekusi program C#?",
        options: ["Start()", "Init()", "Run()", "Main()"],
        answer: "D",
        explanation: "Program C# selalu mulai berjalan dari method Main().",
      });

      expect(text).toBe(
        [
          "Method mana yang menjadi titik awal eksekusi program C#?",
          "",
          "A. Start()",
          "B. Init()",
          "C. Run()",
          "D. Main()",
          "",
          "Jawaban: D",
          "Program C# selalu mulai berjalan dari method Main().",
        ].join("\n"),
      );
    });

    it("omits empty explanation without trailing whitespace", () => {
      const text = practiceAsText({
        question: "Apa hasil 2 + 2?",
        options: ["3", "4", "5", "6"],
        answer: "B",
        explanation: "   ",
      });

      expect(text).toBe(
        [
          "Apa hasil 2 + 2?",
          "",
          "A. 3",
          "B. 4",
          "C. 5",
          "D. 6",
          "",
          "Jawaban: B",
        ].join("\n"),
      );
    });
  });
});
