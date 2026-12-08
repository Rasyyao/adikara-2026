import { LIMITS } from "../../../lib/block-puzzle.js";
import { asRecord, parseUuidParam, validationError } from "./common.js";

export function parseSendProblem(body: unknown): { problemId: string } {
  return { problemId: parseUuidParam(asRecord(body).problem_id, "problem_id") };
}

/** Validates a Blockly workspace submission (student check and teacher preview check). */
export function parseBlockWorkspace(body: unknown): { workspace: Record<string, unknown> } {
  const workspace = asRecord(body).workspace;
  if (typeof workspace !== "object" || workspace === null || Array.isArray(workspace)) {
    throw validationError({ workspace: "must be a JSON object" });
  }
  if (JSON.stringify(workspace).length > LIMITS.workspaceJson) {
    throw validationError({ workspace: `must be at most ${LIMITS.workspaceJson} characters` });
  }
  return { workspace: workspace as Record<string, unknown> };
}

/** What the student's browser reported after running their code against the tests. */
export function parseCodeReport(body: unknown): { code: string; passed: number; total: number } {
  const record = asRecord(body);
  const fields: Record<string, string> = {};
  if (typeof record.code !== "string" || record.code.length > LIMITS.code) fields.code = `must be at most ${LIMITS.code} characters`;
  const whole = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= LIMITS.tests;
  if (!whole(record.passed)) fields.passed = `must be 0-${LIMITS.tests}`;
  if (!whole(record.total)) fields.total = `must be 0-${LIMITS.tests}`;
  if (Object.keys(fields).length) throw validationError(fields);
  return { code: record.code as string, passed: record.passed as number, total: record.total as number };
}
