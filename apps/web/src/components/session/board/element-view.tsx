import { memo, type SVGProps } from "react";
import { MindmapElementView } from "./mindmap-view";
import { ProblemCard } from "./problem-card";
import { QuizCard } from "./quiz-card";
import { arrowHeadPath, boundsOf, FONT_FAMILY, freedrawPath, labelFontOf, labelWidthOf, lineHeightOf, wrapToWidth } from "./geometry";
import type { BoardElement, BoxElement } from "./types";

const CODE_FONT = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
/** A line of code in a code simulation, written in a code font so it reads as what a program says. */
const isCodeLine = (el: BoxElement) => el.diagram?.kind === "trace" && Boolean(el.diagram.node?.startsWith("L")) && !el.diagram.deco && !el.diagram.changed;

/** The text in the middle of a shape, wrapped to the room the shape has and sized to fit it. */
function BoxLabel({ el }: { el: BoxElement }) {
  if (!el.label) return null;
  const b = boundsOf(el);
  const fontSize = labelFontOf(el);
  const lines = wrapToWidth(el.label, fontSize, labelWidthOf(el));
  const lineHeight = lineHeightOf(fontSize);
  const top = b.y + b.h / 2 - (lines.length * lineHeight) / 2;
  const strong = el.diagram && !el.diagram.deco && ((el.diagram.kind !== "comparison" && el.diagram.kind !== "concept") || el.diagram.node === "head");
  return (
    <text
      fill={el.strokeColor}
      fontSize={fontSize}
      fontWeight={strong || el.diagram?.deco ? 600 : undefined}
      fontFamily={isCodeLine(el) ? CODE_FONT : FONT_FAMILY}
      textAnchor="middle"
      style={{ whiteSpace: "pre", userSelect: "none", pointerEvents: "none" }}
    >
      {lines.map((line, i) => (
        <tspan key={i} x={b.x + b.w / 2} y={top + i * lineHeight} dominantBaseline="hanging">
          {line || " "}
        </tspan>
      ))}
    </text>
  );
}

/** The outline of a box shape, as the SVG element that draws it. */
export function BoxShape({ el, ...props }: { el: BoxElement } & SVGProps<SVGElement>) {
  const b = boundsOf(el);
  if (el.type === "ellipse") return <ellipse cx={b.x + b.w / 2} cy={b.y + b.h / 2} rx={b.w / 2} ry={b.h / 2} {...(props as SVGProps<SVGEllipseElement>)} />;
  if (el.type === "diamond") {
    const points = `${b.x + b.w / 2},${b.y} ${b.x + b.w},${b.y + b.h / 2} ${b.x + b.w / 2},${b.y + b.h} ${b.x},${b.y + b.h / 2}`;
    return <polygon points={points} {...(props as SVGProps<SVGPolygonElement>)} />;
  }
  return <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={Math.min(el.diagram ? 12 : 8, b.w / 6, b.h / 6)} {...(props as SVGProps<SVGRectElement>)} />;
}

/**
 * One element as SVG. Memoised: a drag only changes the elements being dragged.
 */
export const ElementView = memo(function ElementView({ el }: { el: BoardElement; still?: boolean }) {
  const stroke = { stroke: el.strokeColor, strokeWidth: el.strokeWidth, strokeLinecap: "round", strokeLinejoin: "round", fill: "none" } as const;
  switch (el.type) {
    case "rectangle":
    case "ellipse":
    case "diamond": {
      const lifted = el.diagram && !el.diagram.deco && el.backgroundColor !== "transparent";
      return (
        <g>
          {lifted && <BoxShape el={el} transform="translate(3 4)" fill="rgb(15 23 42 / 0.12)" stroke="none" />}
          <BoxShape el={el} {...stroke} fill={el.backgroundColor} />
          <BoxLabel el={el} />
        </g>
      );
    }
    case "line":
    case "arrow": {
      const d = el.points.map((p, i) => `${i === 0 ? "M" : "L"} ${p[0]} ${p[1]}`).join(" ");
      return (
        <g transform={`translate(${el.x} ${el.y})`}>
          <path d={d} {...stroke} />
          {el.type === "arrow" && <path d={arrowHeadPath(el)} {...stroke} />}
        </g>
      );
    }
    case "freedraw":
      return <path transform={`translate(${el.x} ${el.y})`} d={freedrawPath(el.points)} {...stroke} />;
    case "mindmap":
      return <MindmapElementView el={el} />;
    case "quiz":
      return <QuizCard el={el} />;
    case "problem":
      return <ProblemCard el={el} />;
    case "image": {
      const b = boundsOf(el);
      return (
        <g>
          <clipPath id={`clip-${el.id}`}>
            <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={12} />
          </clipPath>
          <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="#ffffff" stroke={el.strokeColor} strokeWidth={el.strokeWidth} rx={12} />
          <image href={el.src} x={b.x} y={b.y} width={b.w} height={b.h} preserveAspectRatio="xMidYMid meet" clipPath={`url(#clip-${el.id})`}>
            {el.alt && <title>{el.alt}</title>}
          </image>
        </g>
      );
    }
    case "text": {
      const lineHeight = lineHeightOf(el.fontSize);
      return (
        <text
          x={el.x}
          y={el.y}
          fill={el.strokeColor}
          fontSize={el.fontSize}
          fontWeight={el.diagram?.node === "title" ? 700 : undefined}
          fontFamily={el.diagram?.node === "program" ? CODE_FONT : FONT_FAMILY}
          style={{ whiteSpace: "pre", userSelect: "none" }}
        >
          {el.text.split("\n").map((line, i) => (
            <tspan key={i} x={el.x} y={el.y + i * lineHeight} dominantBaseline="hanging">
              {line || " "}
            </tspan>
          ))}
        </text>
      );
    }
  }
});
