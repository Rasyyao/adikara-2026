// An AI answer as a note card for the board: the text in a box, with headings, paragraphs, bullets and numbered steps
// set apart and large enough to read from the back of a class. Long answers continue in a second and third card.

import { assessmentKindLabel, type AssessmentPayload, type AssessmentQuestion } from "../../materials/assessment-editor";
import { lineHeightOf, wrapToWidth } from "./geometry";
import { isTextDiagram, plain } from "./markdown";
import type { BoardElement } from "./types";
import { box, text } from "./visual";

type Block = { kind: "heading" | "para" | "code"; text: string } | { kind: "bullet" | "number"; text: string; marker: string };

const W = 640;
const PAD = 28;
const GAP = 14;
const CARD_GAP = 40;
const MAX_CARD_HEIGHT = 820;
const MAX_CARDS = 3;
const SIZE = { heading: 26, body: 20, code: 17 };
const INDENT = { bullet: 26, number: 36 };
const COLORS = { heading: "#d9480f", body: "#1e1e1e", code: "#343a40", marker: "#d9480f" };

/** The answer as blocks. Diagrams drawn in text, rules and the list of web links are left out. */
export function blocksOf(raw: string): Block[] {
  const blocks: Block[] = [];
  const lines = raw.split("\n");
  let paragraph: string[] = [];
  const flush = () => {
    const joined = plain(paragraph.join(" "));
    if (joined) blocks.push({ kind: "para", text: joined });
    paragraph = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      flush();
      const code: string[] = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
      const body = code.join("\n").replace(/\s+$/, "");
      if (body && !isTextDiagram(body)) blocks.push({ kind: "code", text: body });
      continue;
    }
    if (/^\s*[#*_\s🌐]*sumber referensi/i.test(line)) break; // the links of the web search are for the teacher, not the class
    const heading = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*•+]\s+(.*)$/.exec(line);
    const number = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ kind: "heading", text: plain(heading[1]) });
    } else if (bullet && !/^\s*[-*_]{3,}\s*$/.test(line)) {
      flush();
      blocks.push({ kind: "bullet", marker: "•", text: plain(bullet[1]) });
    } else if (number) {
      flush();
      blocks.push({ kind: "number", marker: `${number[1]}.`, text: plain(number[2]) });
    } else if (!line.trim() || /^\s*[-*_=]{3,}\s*$/.test(line) || /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(line)) {
      flush(); // blank lines, rules and the separator row of a table
    } else if (/^\s*\|/.test(line)) {
      flush();
      const row = plain(line.split("|").map((cell) => cell.replace(/<br\s*\/?>/gi, "; ").trim()).filter(Boolean).join("  ·  "));
      if (row) blocks.push({ kind: "para", text: row });
    } else {
      paragraph.push(line.trim());
    }
  }
  flush();
  return blocks.filter((b) => b.text);
}

interface Laid {
  height: number;
  /** Shapes of the block with their top at `y`, left edge at `x`. */
  draw: (x: number, y: number) => BoardElement[];
}

function layOut(block: Block): Laid {
  const inner = W - PAD * 2;
  if (block.kind === "code") {
    const lines = wrapToWidth(block.text, SIZE.code, inner - 24);
    const height = lines.length * lineHeightOf(SIZE.code) + 24;
    return {
      height,
      draw: (x, y) => [box("rectangle", x, y, inner, height, "", "#f1f3f5"), text(x + 12, y + 12, lines.join("\n"), SIZE.code, COLORS.code)],
    };
  }
  const fontSize = block.kind === "heading" ? SIZE.heading : SIZE.body;
  const indent = block.kind === "bullet" || block.kind === "number" ? INDENT[block.kind] : 0;
  const lines = wrapToWidth(block.text, fontSize, inner - indent);
  const color = block.kind === "heading" ? COLORS.heading : COLORS.body;
  return {
    height: lines.length * lineHeightOf(fontSize),
    draw: (x, y) => [
      ...("marker" in block ? [text(x, y, block.marker, fontSize, COLORS.marker)] : []),
      text(x + indent, y, lines.join("\n"), fontSize, color),
    ],
  };
}

/** The note as shapes, centred on x = 0 with the top at y = 0; empty when the answer has nothing to show. */
export function noteElements(raw: string): BoardElement[] {
  const laid = blocksOf(raw).map((block) => ({ block, ...layOut(block) }));
  if (laid.length === 0) return [];

  // fill a card up to MAX_CARD_HEIGHT, then continue in the next; a heading does not end up alone at the bottom
  const cards: (typeof laid)[] = [[]];
  let used = 0;
  for (const item of laid) {
    const full = used > 0 && (used + item.height > MAX_CARD_HEIGHT || (item.block.kind === "heading" && used > MAX_CARD_HEIGHT * 0.7));
    if (full && cards.length < MAX_CARDS) {
      cards.push([]);
      used = 0;
    }
    if (cards.length === MAX_CARDS && used + item.height > MAX_CARD_HEIGHT) break; // the rest stays in the chat
    cards[cards.length - 1].push(item);
    used += item.height + GAP;
  }

  const total = cards.length * W + (cards.length - 1) * CARD_GAP;
  const out: BoardElement[] = [];
  cards.forEach((items, index) => {
    const x = -total / 2 + index * (W + CARD_GAP);
    const height = items.reduce((sum, item) => sum + item.height, 0) + GAP * (items.length - 1) + PAD * 2;
    out.push({ ...box("rectangle", x, 0, W, height, "", "#fff9db"), strokeColor: "#f08c00" });
    let y = PAD;
    for (const item of items) {
      out.push(...item.draw(x + PAD, y));
      y += item.height + GAP;
    }
  });
  return out;
}

const Q_W = 560;
const Q_PAD = 24;
const Q_GAP = 12;
const Q_FONT = { badge: 17, question: 22, option: 19 };

function layoutQuestionCard(q: AssessmentQuestion, badgeLabel: string): { height: number; draw: (x: number, y: number) => BoardElement[] } {
  const inner = Q_W - Q_PAD * 2;
  const badgeH = lineHeightOf(Q_FONT.badge);
  const qLines = wrapToWidth(plain(q.question), Q_FONT.question, inner);
  const qH = qLines.length * lineHeightOf(Q_FONT.question);
  const optLayouts = q.options.map((o) => {
    const lines = wrapToWidth(`${o.key}. ${plain(o.text)}`, Q_FONT.option, inner - 28);
    const h = lines.length * lineHeightOf(Q_FONT.option) + 16;
    return { key: o.key, lines, h };
  });
  const optsH = optLayouts.reduce((sum, o) => sum + o.h, 0) + Math.max(0, optLayouts.length - 1) * 8;
  const height = Q_PAD * 2 + badgeH + 8 + qH + Q_GAP + optsH;

  return {
    height,
    draw: (x, y) => {
      const els: BoardElement[] = [
        { ...box("rectangle", x, y, Q_W, height, "", "#eef2ff"), strokeColor: "#4f46e5" },
        text(x + Q_PAD, y + Q_PAD, badgeLabel, Q_FONT.badge, "#4338ca"),
        text(x + Q_PAD, y + Q_PAD + badgeH + 8, qLines.join("\n"), Q_FONT.question, "#1e1e1e"),
      ];
      let oy = y + Q_PAD + badgeH + 8 + qH + Q_GAP;
      for (const opt of optLayouts) {
        els.push(
          { ...box("rectangle", x + Q_PAD, oy, inner, opt.h, "", "#ffffff"), strokeColor: "#c7d2fe" },
          text(x + Q_PAD + 14, oy + 8, opt.lines.join("\n"), Q_FONT.option, "#1e293b"),
        );
        oy += opt.h + 8;
      }
      return els;
    },
  };
}

/** Places a single generated multiple-choice question on the board as a clean question card. */
export function questionElements(q: AssessmentQuestion, kindLabel = "Soal"): BoardElement[] {
  const card = layoutQuestionCard(q, `${kindLabel} · Soal #${q.id}`);
  return card.draw(-Q_W / 2, 0);
}

/** Places all questions of a generated Pre-Test / Post-Test onto the board in a clean 2-column grid. */
export function assessmentElements(test: AssessmentPayload): BoardElement[] {
  if (test.questions.length === 0) return [];
  const kindLabel = assessmentKindLabel(test.kind);
  if (test.questions.length === 1) return questionElements(test.questions[0], kindLabel);

  const cols = test.questions.length >= 2 ? 2 : 1;
  const laid = test.questions.map((q) => layoutQuestionCard(q, `${kindLabel} · Soal #${q.id}`));
  const totalW = cols * Q_W + (cols - 1) * CARD_GAP;
  const out: BoardElement[] = [];

  const titleText = `${kindLabel}: ${test.title} (${test.questions.length} soal)`;
  const titleLines = wrapToWidth(titleText, 26, totalW);
  const titleH = titleLines.length * lineHeightOf(26);
  out.push(text(-totalW / 2, 0, titleLines.join("\n"), 26, "#3730a3"));

  let rowY = titleH + 24;
  for (let i = 0; i < laid.length; i += cols) {
    const row = laid.slice(i, i + cols);
    const rowH = Math.max(...row.map((r) => r.height));
    row.forEach((card, cIdx) => {
      const cx = -totalW / 2 + cIdx * (Q_W + CARD_GAP);
      out.push(...card.draw(cx, rowY));
    });
    rowY += rowH + CARD_GAP;
  }
  return out;
}

/** Places a generated problem (Soal pemecahan masalah) on the board as a card. */
export function problemElements(problem: { title: string; story: string }): BoardElement[] {
  return noteElements(`# Soal: ${problem.title}\n\n${problem.story}`);
}
