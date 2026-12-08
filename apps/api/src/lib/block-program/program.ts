/**
 * Parses Blockly's JSON workspace serialization into a typed, validated AST (Program).
 * Only our "nc_" block types are accepted; unknown blocks, missing value inputs, unknown variables,
 * excessive block counts, or excessive nesting depth produce Indonesian error messages.
 */

import {
  ARITH_OPS,
  COMPARE_OPS,
  LOGIC_OPS,
  STATEMENT_BLOCK_SET,
  VALUE_BLOCK_SET,
  type ArithOp,
  type CompareOp,
  type LogicOp,
} from "./blocks.js";

export const PROGRAM_LIMITS = {
  maxBlocks: 500,
  maxDepth: 30,
  maxElseIf: 100,
  maxListItems: 200,
} as const;

export interface BlocklyVariableJson {
  id: string;
  name: string;
}

export interface BlocklyInputJson {
  block?: BlocklyBlockJson;
  shadow?: BlocklyBlockJson;
}

export interface BlocklyBlockJson {
  type: string;
  id: string;
  x?: number;
  y?: number;
  fields?: Record<string, string | number | { id: string }>;
  inputs?: Record<string, BlocklyInputJson>;
  next?: { block?: BlocklyBlockJson };
  extraState?: Record<string, unknown>;
}

export interface BlocklyWorkspaceJson {
  blocks?: {
    languageVersion?: number;
    blocks?: BlocklyBlockJson[];
  };
  variables?: BlocklyVariableJson[];
}

export interface IfBranch {
  cond: Expr;
  body: Stmt[];
}

export type Stmt =
  | { kind: "return"; id: string; value: Expr }
  | { kind: "set"; id: string; variable: string; value: Expr }
  | { kind: "change"; id: string; variable: string; delta: Expr }
  | { kind: "print"; id: string; value: Expr }
  | { kind: "if"; id: string; branches: IfBranch[]; elseBody: Stmt[] | null }
  | { kind: "repeat"; id: string; times: Expr; body: Stmt[] }
  | { kind: "while"; id: string; cond: Expr; body: Stmt[] }
  | { kind: "for"; id: string; variable: string; from: Expr; to: Expr; body: Stmt[] }
  | { kind: "foreach"; id: string; variable: string; list: Expr; body: Stmt[] };

export type Expr =
  | { kind: "get"; id: string; variable: string }
  | { kind: "number"; id: string; value: number }
  | { kind: "text"; id: string; value: string }
  | { kind: "bool"; id: string; value: boolean }
  | { kind: "arith"; id: string; op: ArithOp; a: Expr; b: Expr }
  | { kind: "compare"; id: string; op: CompareOp; a: Expr; b: Expr }
  | { kind: "logic"; id: string; op: LogicOp; a: Expr; b: Expr }
  | { kind: "not"; id: string; x: Expr }
  | { kind: "join"; id: string; a: Expr; b: Expr }
  | { kind: "length"; id: string; x: Expr }
  | { kind: "list"; id: string; items: Expr[] }
  | { kind: "list_item"; id: string; index: Expr; list: Expr };

export interface Program {
  /** Block id of the nc_function hat block. */
  id: string;
  fn: string;
  params: string[];
  body: Stmt[];
}

export interface ParseResult {
  program: Program | null;
  errors: string[];
}

const ARITH_OP_SET: ReadonlySet<string> = new Set(ARITH_OPS);
const COMPARE_OP_SET: ReadonlySet<string> = new Set(COMPARE_OPS);
const LOGIC_OP_SET: ReadonlySet<string> = new Set(LOGIC_OPS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const DUMMY_EXPR: Expr = { kind: "number", id: "", value: 0 };

/** Parses Blockly's saved workspace JSON into a runnable Program, or returns Indonesian errors. */
export function parseWorkspace(json: unknown): ParseResult {
  const errors: string[] = [];

  if (!isRecord(json)) {
    return { program: null, errors: ["Format workspace tidak valid."] };
  }

  // Build variable id -> name lookup table from workspace variables list.
  const variables = new Map<string, string>();
  if (json.variables !== undefined) {
    if (!Array.isArray(json.variables)) {
      errors.push("Daftar variabel tidak valid.");
    } else {
      for (const entry of json.variables) {
        if (isRecord(entry) && typeof entry.id === "string" && entry.id.length > 0 && typeof entry.name === "string" && entry.name.length > 0) {
          variables.set(entry.id, entry.name);
        }
      }
    }
  }

  const blocksWrapper = json.blocks;
  if (blocksWrapper === undefined) {
    errors.push("Belum ada blok fungsi.");
    return { program: null, errors };
  }
  if (!isRecord(blocksWrapper)) {
    errors.push("Daftar blok tidak valid.");
    return { program: null, errors };
  }

  const topBlocksRaw = blocksWrapper.blocks;
  if (topBlocksRaw === undefined) {
    errors.push("Belum ada blok fungsi.");
    return { program: null, errors };
  }
  if (!Array.isArray(topBlocksRaw)) {
    errors.push("Daftar blok tidak valid.");
    return { program: null, errors };
  }

  // Locate the single nc_function hat block; stray top-level blocks are ignored.
  const fnBlocks: Record<string, unknown>[] = [];
  for (const item of topBlocksRaw) {
    if (isRecord(item) && item.type === "nc_function") {
      fnBlocks.push(item);
    }
  }

  if (fnBlocks.length === 0) {
    errors.push("Belum ada blok fungsi.");
    return { program: null, errors };
  }
  if (fnBlocks.length > 1) {
    errors.push("Hanya boleh ada satu blok fungsi.");
    return { program: null, errors };
  }

  let blockCount = 0;
  let blockLimitReported = false;
  let depthLimitReported = false;

  const countBlock = (): boolean => {
    blockCount += 1;
    if (blockCount > PROGRAM_LIMITS.maxBlocks) {
      if (!blockLimitReported) {
        blockLimitReported = true;
        errors.push(`Program terlalu besar (maksimal ${PROGRAM_LIMITS.maxBlocks} blok).`);
      }
      return false;
    }
    return true;
  };

  const checkDepth = (depth: number): boolean => {
    if (depth > PROGRAM_LIMITS.maxDepth) {
      if (!depthLimitReported) {
        depthLimitReported = true;
        errors.push(`Blok terlalu dalam bersarang (maksimal ${PROGRAM_LIMITS.maxDepth} tingkat).`);
      }
      return false;
    }
    return true;
  };

  const readId = (raw: Record<string, unknown>): string => {
    if (typeof raw.id === "string" && raw.id.length > 0) {
      return raw.id;
    }
    errors.push("Blok tidak memiliki id yang valid.");
    return "";
  };

  const getField = (raw: Record<string, unknown>, name: string): unknown => {
    if (!isRecord(raw.fields)) return undefined;
    return raw.fields[name];
  };

  const readVarField = (raw: Record<string, unknown>, fieldName = "VAR"): string => {
    const field = getField(raw, fieldName);
    if (isRecord(field) && typeof field.id === "string") {
      const resolved = variables.get(field.id);
      if (resolved !== undefined) return resolved;
    }
    errors.push("Variabel tidak dikenal.");
    return "";
  };

  /** Returns the connected block for an input, falling back to its shadow block if present. */
  const getInputBlock = (raw: Record<string, unknown>, inputName: string): Record<string, unknown> | null => {
    if (!isRecord(raw.inputs)) return null;
    const entry = raw.inputs[inputName];
    if (!isRecord(entry)) return null;
    if (isRecord(entry.block)) return entry.block;
    if (isRecord(entry.shadow)) return entry.shadow;
    return null;
  };

  const parseRequiredExpr = (
    raw: Record<string, unknown>,
    inputName: string,
    missingMessage: string,
    depth: number,
  ): Expr => {
    const child = getInputBlock(raw, inputName);
    if (child === null) {
      errors.push(missingMessage);
      return DUMMY_EXPR;
    }
    return parseExpr(child, depth + 1);
  };

  const parseStatementChain = (first: Record<string, unknown> | null, depth: number): Stmt[] => {
    const stmts: Stmt[] = [];
    let current = first;
    while (current !== null) {
      const stmt = parseStmt(current, depth);
      if (stmt !== null) stmts.push(stmt);
      if (blockLimitReported) break;
      const nextWrapper = current.next;
      current = isRecord(nextWrapper) && isRecord(nextWrapper.block) ? nextWrapper.block : null;
    }
    return stmts;
  };

  const parseStatementInput = (raw: Record<string, unknown>, inputName: string, depth: number): Stmt[] => {
    const first = getInputBlock(raw, inputName);
    if (first === null) return [];
    return parseStatementChain(first, depth + 1);
  };

  const parseExpr = (raw: Record<string, unknown>, depth: number): Expr => {
    if (!countBlock() || !checkDepth(depth)) return DUMMY_EXPR;

    const id = readId(raw);
    const type = typeof raw.type === "string" ? raw.type : "";

    switch (type) {
      case "nc_get": {
        const variable = readVarField(raw);
        return { kind: "get", id, variable };
      }

      case "nc_number": {
        const numRaw = getField(raw, "NUM");
        if (typeof numRaw === "number" && Number.isFinite(numRaw)) {
          return { kind: "number", id, value: numRaw };
        }
        if (typeof numRaw === "string" && numRaw.trim() !== "") {
          const parsed = Number(numRaw);
          if (Number.isFinite(parsed)) {
            return { kind: "number", id, value: parsed };
          }
        }
        errors.push("Nilai angka tidak valid.");
        return DUMMY_EXPR;
      }

      case "nc_text": {
        const textRaw = getField(raw, "TEXT");
        if (typeof textRaw !== "string") {
          errors.push("Nilai teks tidak valid.");
          return DUMMY_EXPR;
        }
        return { kind: "text", id, value: textRaw };
      }

      case "nc_bool": {
        const boolRaw = getField(raw, "BOOL");
        if (boolRaw === "TRUE") return { kind: "bool", id, value: true };
        if (boolRaw === "FALSE") return { kind: "bool", id, value: false };
        errors.push("Nilai logika tidak valid.");
        return DUMMY_EXPR;
      }

      case "nc_arith": {
        const opRaw = getField(raw, "OP");
        if (typeof opRaw !== "string" || !ARITH_OP_SET.has(opRaw)) {
          errors.push("Operator aritmetika tidak valid.");
          return DUMMY_EXPR;
        }
        const a = parseRequiredExpr(raw, "A", "Blok aritmetika belum lengkap.", depth);
        const b = parseRequiredExpr(raw, "B", "Blok aritmetika belum lengkap.", depth);
        return { kind: "arith", id, op: opRaw as ArithOp, a, b };
      }

      case "nc_compare": {
        const opRaw = getField(raw, "OP");
        if (typeof opRaw !== "string" || !COMPARE_OP_SET.has(opRaw)) {
          errors.push("Operator perbandingan tidak valid.");
          return DUMMY_EXPR;
        }
        const a = parseRequiredExpr(raw, "A", "Blok perbandingan belum lengkap.", depth);
        const b = parseRequiredExpr(raw, "B", "Blok perbandingan belum lengkap.", depth);
        return { kind: "compare", id, op: opRaw as CompareOp, a, b };
      }

      case "nc_logic": {
        const opRaw = getField(raw, "OP");
        if (typeof opRaw !== "string" || !LOGIC_OP_SET.has(opRaw)) {
          errors.push("Operator logika tidak valid.");
          return DUMMY_EXPR;
        }
        const a = parseRequiredExpr(raw, "A", "Blok logika belum lengkap.", depth);
        const b = parseRequiredExpr(raw, "B", "Blok logika belum lengkap.", depth);
        return { kind: "logic", id, op: opRaw as LogicOp, a, b };
      }

      case "nc_not": {
        const x = parseRequiredExpr(raw, "X", "Blok 'bukan' belum diisi nilai.", depth);
        return { kind: "not", id, x };
      }

      case "nc_join": {
        const a = parseRequiredExpr(raw, "A", "Blok 'gabung teks' belum lengkap.", depth);
        const b = parseRequiredExpr(raw, "B", "Blok 'gabung teks' belum lengkap.", depth);
        return { kind: "join", id, a, b };
      }

      case "nc_length": {
        const x = parseRequiredExpr(raw, "X", "Blok 'panjang' belum diisi nilai.", depth);
        return { kind: "length", id, x };
      }

      case "nc_list": {
        let count = 0;
        if (raw.extraState !== undefined) {
          if (!isRecord(raw.extraState)) {
            errors.push("Struktur blok 'daftar' tidak valid.");
            return DUMMY_EXPR;
          }
          if (raw.extraState.items !== undefined) {
            const rawCount = raw.extraState.items;
            if (
              typeof rawCount !== "number" ||
              !Number.isInteger(rawCount) ||
              rawCount < 0 ||
              rawCount > PROGRAM_LIMITS.maxListItems
            ) {
              errors.push("Jumlah elemen blok 'daftar' tidak valid.");
              return DUMMY_EXPR;
            }
            count = rawCount;
          }
        }
        const items: Expr[] = [];
        for (let i = 0; i < count; i++) {
          items.push(
            parseRequiredExpr(raw, `ITEM${i}`, "Blok 'daftar' memiliki elemen yang belum diisi.", depth),
          );
        }
        return { kind: "list", id, items };
      }

      case "nc_list_item": {
        const index = parseRequiredExpr(raw, "INDEX", "Blok 'ambil dari daftar' belum diisi indeks.", depth);
        const list = parseRequiredExpr(raw, "LIST", "Blok 'ambil dari daftar' belum diisi daftar.", depth);
        return { kind: "list_item", id, index, list };
      }

      default: {
        if (STATEMENT_BLOCK_SET.has(type)) {
          errors.push(`Blok "${type}" tidak menghasilkan nilai.`);
        } else {
          errors.push(`Blok tidak dikenal: "${type}".`);
        }
        return DUMMY_EXPR;
      }
    }
  };

  const parseStmt = (raw: Record<string, unknown>, depth: number): Stmt | null => {
    if (!countBlock() || !checkDepth(depth)) return null;

    const id = readId(raw);
    const type = typeof raw.type === "string" ? raw.type : "";

    switch (type) {
      case "nc_return": {
        const value = parseRequiredExpr(raw, "VALUE", "Blok 'kembalikan' belum diisi nilai.", depth);
        return { kind: "return", id, value };
      }

      case "nc_set": {
        const variable = readVarField(raw);
        const value = parseRequiredExpr(raw, "VALUE", "Blok 'atur' belum diisi nilai.", depth);
        return { kind: "set", id, variable, value };
      }

      case "nc_change": {
        const variable = readVarField(raw);
        const delta = parseRequiredExpr(raw, "DELTA", "Blok 'ubah' belum diisi nilai perubahan.", depth);
        return { kind: "change", id, variable, delta };
      }

      case "nc_print": {
        const value = parseRequiredExpr(raw, "VALUE", "Blok 'tampilkan' belum diisi nilai.", depth);
        return { kind: "print", id, value };
      }

      case "nc_if": {
        let elseIf = 0;
        let hasElse = false;
        if (raw.extraState !== undefined) {
          if (!isRecord(raw.extraState)) {
            errors.push("Struktur blok 'jika' tidak valid.");
            return null;
          }
          if (raw.extraState.elseIf !== undefined) {
            const rawElseIf = raw.extraState.elseIf;
            if (
              typeof rawElseIf !== "number" ||
              !Number.isInteger(rawElseIf) ||
              rawElseIf < 0 ||
              rawElseIf > PROGRAM_LIMITS.maxElseIf
            ) {
              errors.push("Jumlah cabang 'jika tidak' tidak valid.");
              return null;
            }
            elseIf = rawElseIf;
          }
          if (raw.extraState.hasElse !== undefined) {
            if (typeof raw.extraState.hasElse !== "boolean") {
              errors.push("Struktur cabang 'lainnya' tidak valid.");
              return null;
            }
            hasElse = raw.extraState.hasElse;
          }
        }

        const branches: IfBranch[] = [];
        for (let i = 0; i <= elseIf; i++) {
          const cond = parseRequiredExpr(raw, `IF${i}`, "Blok 'jika' belum punya syarat.", depth);
          const body = parseStatementInput(raw, `DO${i}`, depth);
          branches.push({ cond, body });
        }
        const elseBody = hasElse ? parseStatementInput(raw, "ELSE", depth) : null;
        return { kind: "if", id, branches, elseBody };
      }

      case "nc_repeat": {
        const times = parseRequiredExpr(raw, "TIMES", "Blok 'ulangi' belum diisi jumlah perulangan.", depth);
        const body = parseStatementInput(raw, "DO", depth);
        return { kind: "repeat", id, times, body };
      }

      case "nc_while": {
        const cond = parseRequiredExpr(raw, "COND", "Blok 'selama' belum punya syarat.", depth);
        const body = parseStatementInput(raw, "DO", depth);
        return { kind: "while", id, cond, body };
      }

      case "nc_for": {
        const variable = readVarField(raw);
        const from = parseRequiredExpr(raw, "FROM", "Blok 'untuk' belum diisi batas awal.", depth);
        const to = parseRequiredExpr(raw, "TO", "Blok 'untuk' belum diisi batas akhir.", depth);
        const body = parseStatementInput(raw, "DO", depth);
        return { kind: "for", id, variable, from, to, body };
      }

      case "nc_foreach": {
        const variable = readVarField(raw);
        const list = parseRequiredExpr(raw, "LIST", "Blok 'untuk setiap' belum diisi daftar.", depth);
        const body = parseStatementInput(raw, "DO", depth);
        return { kind: "foreach", id, variable, list, body };
      }

      case "nc_function": {
        errors.push("Blok fungsi tidak boleh berada di dalam blok lain.");
        return null;
      }

      default: {
        if (VALUE_BLOCK_SET.has(type)) {
          errors.push(`Blok "${type}" bukan blok perintah.`);
        } else {
          errors.push(`Blok tidak dikenal: "${type}".`);
        }
        return null;
      }
    }
  };

  // Parse the single top-level nc_function block.
  const fnRaw = fnBlocks[0];
  countBlock();
  const fnId = readId(fnRaw);

  let fnName = "";
  const params: string[] = [];

  if (!isRecord(fnRaw.extraState)) {
    errors.push("Blok fungsi belum memiliki nama fungsi.");
  } else {
    if (typeof fnRaw.extraState.fn === "string" && fnRaw.extraState.fn.trim().length > 0) {
      fnName = fnRaw.extraState.fn.trim();
    } else {
      errors.push("Blok fungsi belum memiliki nama fungsi.");
    }

    if (fnRaw.extraState.params !== undefined) {
      if (!Array.isArray(fnRaw.extraState.params)) {
        errors.push("Daftar parameter fungsi tidak valid.");
      } else {
        const seenParams = new Set<string>();
        for (const param of fnRaw.extraState.params) {
          if (typeof param !== "string" || param.trim().length === 0) {
            errors.push("Nama parameter fungsi tidak valid.");
          } else if (seenParams.has(param)) {
            errors.push(`Nama parameter "${param}" tidak boleh sama.`);
          } else {
            seenParams.add(param);
            params.push(param);
          }
        }
      }
    }
  }

  const body = parseStatementInput(fnRaw, "BODY", 0);

  if (errors.length > 0) {
    return { program: null, errors };
  }

  return {
    program: { id: fnId, fn: fnName, params, body },
    errors: [],
  };
}
