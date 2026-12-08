import { describe, expect, it } from "vitest";
import { boundsOf, cloneElements, hitElement, sanitizeElements, transformElements } from "@/components/session/board/geometry";
import { assessmentElements, problemElements, questionElements } from "@/components/session/board/note";
import { quizPath } from "@/components/session/board/quiz-card";
import type { ProblemElement, QuizElement, TextElement } from "@/components/session/board/types";

const saved = { type: "quiz", id: "q1", x: 10, y: 20, width: 360, height: 460, quizId: "quiz-1", sessionId: "s-1", title: "Pre-Test", kind: "pretest", questionCount: 10, strokeColor: "#000", backgroundColor: "transparent", strokeWidth: 2, version: 1 };
const savedProblem = { type: "problem", id: "p1", x: 20, y: 30, width: 380, height: 460, sessionProblemId: "sp-1", problemId: "prob-1", sessionId: "s-1", title: "Robot ke Bendera", modes: { blocks: true, code: true }, strokeColor: "#000", backgroundColor: "transparent", strokeWidth: 2, version: 1 };

describe("a quiz card on the board", () => {
  it("survives a save and reload, closed or not", () => {
    const [card] = sanitizeElements([saved, { ...saved, id: "q2", closed: true }]) as QuizElement[];
    expect(card).toMatchObject({ type: "quiz", quizId: "quiz-1", sessionId: "s-1", title: "Pre-Test", questionCount: 10 });
    expect(card.closed).toBeUndefined();
    expect((sanitizeElements([{ ...saved, closed: true }])[0] as QuizElement).closed).toBe(true);
  });
  it("is dropped when it does not say which quiz it is", () => {
    expect(sanitizeElements([{ ...saved, quizId: undefined }])).toEqual([]);
  });
  it("is hit anywhere inside, so a click on its middle opens the quiz", () => {
    const [card] = sanitizeElements([saved]);
    expect(hitElement(card, [190, 250], 2)).toBe(true);
    expect(hitElement(card, [500, 250], 2)).toBe(false);
  });
  it("keeps its proportions when stretched, so its QR code stays square", () => {
    const [card] = sanitizeElements([saved]);
    const [stretched] = transformElements([card], boundsOf(card), { x: 0, y: 0, w: 720, h: 460 }) as QuizElement[];
    expect(stretched.width / stretched.height).toBeCloseTo(360 / 460);
  });
  it("a copy keeps pointing at the same quiz", () => {
    const [card] = sanitizeElements([saved]);
    const [copy] = cloneElements([card], 10, 10) as QuizElement[];
    expect(copy.id).not.toBe(card.id);
    expect(copy.quizId).toBe("quiz-1");
  });
  it("its QR code leads to the student's quiz page", () => {
    expect(quizPath("s-1", "quiz-1")).toBe("/student/sessions/s-1/quiz/quiz-1");
  });
  it("turns generated questions and problems into readable board elements", () => {
    const q = {
      id: 1,
      question: "Manakah tipe data untuk bilangan bulat?",
      options: [
        { key: "A", text: "int" },
        { key: "B", text: "string" },
        { key: "C", text: "bool" },
        { key: "D", text: "double" },
      ],
      answer: "A",
      explanation: "int menyimpan bilangan bulat.",
      source: null,
    };
    const single = questionElements(q, "Pre-Test");
    expect(single.length).toBeGreaterThan(0);
    const texts = single.filter((e): e is TextElement => e.type === "text").map((e) => e.text).join(" ").replace(/\s+/g, " ");
    expect(texts).toContain("Manakah tipe data untuk bilangan bulat?");
    expect(texts).toContain("A. int");

    const all = assessmentElements({
      kind: "pretest",
      status: "approved",
      title: "Tipe Data",
      questions: [q, { ...q, id: 2, question: "Apa isi tipe bool?" }],
    });
    const allTexts = all.filter((e): e is TextElement => e.type === "text").map((e) => e.text).join(" ").replace(/\s+/g, " ");
    expect(allTexts).toContain("Pre-Test: Tipe Data (2 soal)");
    expect(allTexts).toContain("Apa isi tipe bool?");

    const prob = problemElements({ title: "Robot ke Bendera", story: "Gerakkan robot 3 langkah maju." });
    expect(prob.length).toBeGreaterThan(0);
  });
  it("preserves an interactive block-coding problem card on the board", () => {
    const [card] = sanitizeElements([savedProblem]) as ProblemElement[];
    expect(card).toMatchObject({ type: "problem", sessionProblemId: "sp-1", problemId: "prob-1", title: "Robot ke Bendera", modes: { blocks: true, code: true } });
    expect(hitElement(card, [200, 200], 2)).toBe(true);
    expect(hitElement(card, [600, 200], 2)).toBe(false);
    const [stretched] = transformElements([card], boundsOf(card), { x: 0, y: 0, w: 760, h: 460 }) as ProblemElement[];
    expect(stretched.width / stretched.height).toBeCloseTo(380 / 460);
  });
});
