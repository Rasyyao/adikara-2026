"use client";

import { FONT_FAMILY, wrapToWidth } from "./geometry";
import { PROBLEM_CARD, type ProblemElement } from "./types";

const PURPLE = "#6d28d9";

/**
 * A Soal Blok card on the board: shows its title, available modes (Blok / JavaScript), and an interactive
 * puzzle-block illustration. Clicking the card opens the monitor & solver dialog on the teacher's board.
 */
export function ProblemCard({ el, closed: closedProp }: { el: ProblemElement; closed?: boolean }) {
  const { w, h } = PROBLEM_CARD;
  const title = wrapToWidth(el.title, 22, w - 48).slice(0, 2);
  const closed = closedProp === true || el.closed === true;
  const modeLabel = closed
    ? "Ditutup"
    : el.modes.blocks && el.modes.code
      ? "Blok + JS"
      : el.modes.code
        ? "JavaScript"
        : "Blok";

  return (
    <g transform={`translate(${el.x} ${el.y}) scale(${el.width / w} ${el.height / h})`} style={{ userSelect: "none", cursor: "pointer" }}>
      <rect x={4} y={6} width={w} height={h} rx={22} fill="rgb(15 23 42 / 0.12)" />
      <rect width={w} height={h} rx={22} fill="#ffffff" stroke={closed ? "#868e96" : PURPLE} strokeWidth={3} />
      <path d={`M0 22a22 22 0 0 1 22-22h${w - 44}a22 22 0 0 1 22 22v36h-${w}z`} fill={closed ? "#868e96" : PURPLE} />
      <text x={22} y={37} fill="#ffffff" fontFamily={FONT_FAMILY} fontSize={16} fontWeight={700} letterSpacing={1.2}>
        SOAL BLOK
      </text>
      <text x={w - 22} y={37} fill="#ffffff" fontFamily={FONT_FAMILY} fontSize={14} fontWeight={600} textAnchor="end">
        {modeLabel}
      </text>

      {title.map((line, i) => (
        <text key={i} x={w / 2} y={90 + i * 28} fill="#1e1b4b" fontFamily={FONT_FAMILY} fontSize={22} fontWeight={700} textAnchor="middle">
          {line}
        </text>
      ))}

      {/* Visual interlocking code-blocks preview */}
      <g transform={`translate(34 ${title.length > 1 ? 136 : 120})`} opacity={closed ? 0.45 : 1}>
        <rect x={0} y={0} width={w - 68} height={224} rx={16} fill="#f5f3ff" stroke="#ddd6fe" strokeWidth={2} />

        {/* Block 1: Start / Input */}
        <g transform="translate(20 20)">
          <rect width={w - 108} height={44} rx={10} fill="#2f9e44" />
          <circle cx={22} cy={22} r={11} fill="rgba(255,255,255,0.22)" />
          <text x={22} y={27} fill="#ffffff" fontFamily={FONT_FAMILY} fontSize={13} fontWeight={700} textAnchor="middle">
            1
          </text>
          <text x={44} y={27} fill="#ffffff" fontFamily={FONT_FAMILY} fontSize={15} fontWeight={700}>
            Ambil masukan soal
          </text>
        </g>

        {/* Connector line */}
        <rect x={40} y={64} width={6} height={12} rx={2} fill="#a78bfa" />

        {/* Block 2: Condition / Loop container */}
        <g transform="translate(20 76)">
          <rect width={w - 108} height={54} rx={10} fill="#7048e8" />
          <circle cx={22} cy={27} r={11} fill="rgba(255,255,255,0.22)" />
          <text x={22} y={32} fill="#ffffff" fontFamily={FONT_FAMILY} fontSize={13} fontWeight={700} textAnchor="middle">
            2
          </text>
          <text x={44} y={32} fill="#ffffff" fontFamily={FONT_FAMILY} fontSize={15} fontWeight={700}>
            Susun logika Soal Blok
          </text>
        </g>

        {/* Connector line */}
        <rect x={40} y={130} width={6} height={12} rx={2} fill="#a78bfa" />

        {/* Block 3: Output */}
        <g transform="translate(20 142)">
          <rect width={w - 108} height={44} rx={10} fill="#1971c2" />
          <circle cx={22} cy={22} r={11} fill="rgba(255,255,255,0.22)" />
          <text x={22} y={27} fill="#ffffff" fontFamily={FONT_FAMILY} fontSize={13} fontWeight={700} textAnchor="middle">
            3
          </text>
          <text x={44} y={27} fill="#ffffff" fontFamily={FONT_FAMILY} fontSize={15} fontWeight={700}>
            Periksa & jalankan hasil
          </text>
        </g>
      </g>

      {/* Call to action pill */}
      <g transform={`translate(34 ${h - 76})`}>
        <rect width={w - 68} height={44} rx={12} fill={closed ? "#6b6580" : PURPLE} />
        <text x={(w - 68) / 2} y={28} fill="#ffffff" fontFamily={FONT_FAMILY} fontSize={16} fontWeight={700} textAnchor="middle">
          {closed ? "Ditutup · Lihat hasil" : "Klik untuk membuka Soal Blok"}
        </text>
      </g>
      {!closed && (
        <text x={w / 2} y={h - 12} fill="#495057" fontFamily={FONT_FAMILY} fontSize={13} textAnchor="middle">
          Bisa dikerjakan langsung oleh siswa di papan
        </text>
      )}
    </g>
  );
}
