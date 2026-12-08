/**
 * Converts a parsed Program into a flowchart graph (nodes and edges) with short Indonesian labels.
 * Node ids match block ids from the Blockly workspace so the web UI can highlight running steps
 * directly on both the blocks and the flowchart.
 */

import { ARITH_SYMBOLS, COMPARE_SYMBOLS, LOGIC_LABELS } from "./blocks.js";
import type { Expr, Program, Stmt } from "./program.js";

export type FlowNodeKind = "start" | "step" | "decision" | "end";

export interface FlowNode {
  id: string;
  kind: FlowNodeKind;
  label: string;
}

export interface FlowEdge {
  from: string;
  to: string;
  label: string | null;
}

export interface ProgramFlow {
  nodes: FlowNode[];
  edges: FlowEdge[];
}

const MAX_LABEL_LENGTH = 48;

function truncateLabel(text: string, max = MAX_LABEL_LENGTH): string {
  if (text.length <= max) return text;
  return text.slice(0, max - 1) + "…";
}

function precedence(expr: Expr): number {
  switch (expr.kind) {
    case "logic":
      return expr.op === "OR" ? 1 : 2;
    case "not":
      return 3;
    case "compare":
      return 4;
    case "arith":
      return expr.op === "ADD" || expr.op === "SUB" ? 5 : 6;
    case "get":
    case "number":
    case "text":
    case "bool":
    case "join":
    case "length":
    case "list":
    case "list_item":
      return 7;
  }
}

function wrapIf(text: string, condition: boolean): string {
  return condition ? `(${text})` : text;
}

/** Formats an expression as a concise, human-readable Indonesian label (e.g. "nilai >= 75", "(a + b) * 2"). */
export function describeExpr(expr: Expr): string {
  switch (expr.kind) {
    case "get":
      return expr.variable;

    case "number":
      return String(expr.value);

    case "text":
      return JSON.stringify(expr.value);

    case "bool":
      return expr.value ? "benar" : "salah";

    case "arith": {
      const parentPrec = precedence(expr);
      const nonAssocRight = expr.op === "SUB" || expr.op === "DIV" || expr.op === "MOD";
      const left = wrapIf(describeExpr(expr.a), precedence(expr.a) < parentPrec);
      const right = wrapIf(
        describeExpr(expr.b),
        precedence(expr.b) < parentPrec || (nonAssocRight && precedence(expr.b) === parentPrec),
      );
      return `${left} ${ARITH_SYMBOLS[expr.op]} ${right}`;
    }

    case "compare": {
      const parentPrec = precedence(expr);
      const left = wrapIf(describeExpr(expr.a), precedence(expr.a) <= parentPrec);
      const right = wrapIf(describeExpr(expr.b), precedence(expr.b) <= parentPrec);
      return `${left} ${COMPARE_SYMBOLS[expr.op]} ${right}`;
    }

    case "logic": {
      const parentPrec = precedence(expr);
      const left = wrapIf(describeExpr(expr.a), precedence(expr.a) < parentPrec);
      const right = wrapIf(describeExpr(expr.b), precedence(expr.b) < parentPrec);
      return `${left} ${LOGIC_LABELS[expr.op]} ${right}`;
    }

    case "not": {
      const needsParens = precedence(expr.x) < 7 && expr.x.kind !== "not";
      return `bukan ${wrapIf(describeExpr(expr.x), needsParens)}`;
    }

    case "join":
      return `gabung(${describeExpr(expr.a)}, ${describeExpr(expr.b)})`;

    case "length":
      return `panjang(${describeExpr(expr.x)})`;

    case "list":
      return `[${expr.items.map(describeExpr).join(", ")}]`;

    case "list_item": {
      const listStr = wrapIf(describeExpr(expr.list), precedence(expr.list) < 7);
      return `${listStr}[${describeExpr(expr.index)}]`;
    }
  }
}

interface OpenExit {
  from: string;
  label: string | null;
}

interface FlowFragment {
  entry: string | null;
  exits: OpenExit[];
}

/** Builds a control-flow graph for a parsed Program. */
export function programFlow(program: Program): ProgramFlow {
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  const startId = program.id;
  const endId = `${program.id}:end`;

  nodes.push({
    id: startId,
    kind: "start",
    label: truncateLabel(`Mulai: ${program.fn}(${program.params.join(", ")})`),
  });

  const buildSeq = (stmts: Stmt[]): FlowFragment => {
    if (stmts.length === 0) {
      return { entry: null, exits: [] };
    }

    let entry: string | null = null;
    let openExits: OpenExit[] = [];

    for (const stmt of stmts) {
      const frag = buildStmt(stmt);
      if (frag.entry === null) continue;
      if (entry === null) {
        entry = frag.entry;
      } else {
        for (const exit of openExits) {
          edges.push({ from: exit.from, to: frag.entry, label: exit.label });
        }
      }
      openExits = frag.exits;
    }

    return { entry, exits: openExits };
  };

  const buildStmt = (stmt: Stmt): FlowFragment => {
    switch (stmt.kind) {
      case "set": {
        nodes.push({
          id: stmt.id,
          kind: "step",
          label: truncateLabel(`atur ${stmt.variable} ke ${describeExpr(stmt.value)}`),
        });
        return { entry: stmt.id, exits: [{ from: stmt.id, label: null }] };
      }

      case "change": {
        nodes.push({
          id: stmt.id,
          kind: "step",
          label: truncateLabel(`ubah ${stmt.variable} sebesar ${describeExpr(stmt.delta)}`),
        });
        return { entry: stmt.id, exits: [{ from: stmt.id, label: null }] };
      }

      case "print": {
        nodes.push({
          id: stmt.id,
          kind: "step",
          label: truncateLabel(`tampilkan ${describeExpr(stmt.value)}`),
        });
        return { entry: stmt.id, exits: [{ from: stmt.id, label: null }] };
      }

      case "return": {
        nodes.push({
          id: stmt.id,
          kind: "step",
          label: truncateLabel(`kembalikan ${describeExpr(stmt.value)}`),
        });
        edges.push({ from: stmt.id, to: endId, label: null });
        return { entry: stmt.id, exits: [] };
      }

      case "if": {
        const allExits: OpenExit[] = [];
        let firstDecisionId: string | null = null;
        let prevNoFrom: string | null = null;

        for (let i = 0; i < stmt.branches.length; i++) {
          const branch = stmt.branches[i];
          // First decision uses the nc_if block id; subsequent else-if decisions use their condition block id.
          const decId = i === 0 ? stmt.id : branch.cond.id;
          nodes.push({
            id: decId,
            kind: "decision",
            label: truncateLabel(`${describeExpr(branch.cond)}?`),
          });

          if (firstDecisionId === null) {
            firstDecisionId = decId;
          } else if (prevNoFrom !== null) {
            edges.push({ from: prevNoFrom, to: decId, label: "Tidak" });
          }

          const doFrag = buildSeq(branch.body);
          if (doFrag.entry !== null) {
            edges.push({ from: decId, to: doFrag.entry, label: "Ya" });
            allExits.push(...doFrag.exits);
          } else {
            allExits.push({ from: decId, label: "Ya" });
          }

          prevNoFrom = decId;
        }

        if (prevNoFrom !== null) {
          if (stmt.elseBody !== null && stmt.elseBody.length > 0) {
            const elseFrag = buildSeq(stmt.elseBody);
            if (elseFrag.entry !== null) {
              edges.push({ from: prevNoFrom, to: elseFrag.entry, label: "Tidak" });
              allExits.push(...elseFrag.exits);
            } else {
              allExits.push({ from: prevNoFrom, label: "Tidak" });
            }
          } else {
            allExits.push({ from: prevNoFrom, label: "Tidak" });
          }
        }

        return { entry: firstDecisionId, exits: allExits };
      }

      case "repeat":
      case "while":
      case "for":
      case "foreach": {
        let label: string;
        if (stmt.kind === "repeat") {
          label = `ulangi ${describeExpr(stmt.times)} kali?`;
        } else if (stmt.kind === "while") {
          label = `selama ${describeExpr(stmt.cond)}?`;
        } else if (stmt.kind === "for") {
          label = `${stmt.variable} dari ${describeExpr(stmt.from)} sampai ${describeExpr(stmt.to)}?`;
        } else {
          label = `untuk setiap ${stmt.variable} di ${describeExpr(stmt.list)}?`;
        }

        nodes.push({
          id: stmt.id,
          kind: "decision",
          label: truncateLabel(label),
        });

        const bodyFrag = buildSeq(stmt.body);
        if (bodyFrag.entry !== null) {
          edges.push({ from: stmt.id, to: bodyFrag.entry, label: "Ya" });
          for (const exit of bodyFrag.exits) {
            edges.push({ from: exit.from, to: stmt.id, label: exit.label });
          }
        } else {
          edges.push({ from: stmt.id, to: stmt.id, label: "Ya" });
        }

        return { entry: stmt.id, exits: [{ from: stmt.id, label: "Tidak" }] };
      }
    }
  };

  const bodyFrag = buildSeq(program.body);
  if (bodyFrag.entry !== null) {
    edges.push({ from: startId, to: bodyFrag.entry, label: null });
    for (const exit of bodyFrag.exits) {
      edges.push({ from: exit.from, to: endId, label: exit.label });
    }
  } else {
    edges.push({ from: startId, to: endId, label: null });
  }

  nodes.push({
    id: endId,
    kind: "end",
    label: "Selesai",
  });

  return { nodes, edges };
}
