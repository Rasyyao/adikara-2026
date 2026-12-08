import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { LIMITS } from "../../src/lib/block-puzzle.js";
import { buildTestApp } from "../helpers/app.js";
import { openStream, type OpenStream } from "../helpers/sse.js";
import { OTHER_TEACHER_AUTH, SESSION_PATHS, TEACHER_AUTH, auth, createSession, joinSession, studentAuth } from "../helpers/sessions.js";

const open: OpenStream[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((stream) => stream.close()));
});

function makeWorkspace(fn: string, params: string[], op: "MUL" | "ADD", b: number, broken = false) {
  return {
    blocks: {
      languageVersion: 0,
      blocks: [
        {
          type: "nc_function",
          id: "fn_1",
          extraState: { fn, params },
          inputs: {
            BODY: {
              block: broken
                ? { type: "nc_return", id: "ret_1", inputs: {} }
                : {
                    type: "nc_return",
                    id: "ret_1",
                    inputs: {
                      VALUE: {
                        block: {
                          type: "nc_arith",
                          id: "arith_1",
                          fields: { OP: op },
                          inputs: {
                            A: { block: { type: "nc_get", id: "g_1", fields: { VAR: { id: `var_${params[0]}` } } } },
                            B: { block: { type: "nc_number", id: "n_1", fields: { NUM: b } } },
                          },
                        },
                      },
                    },
                  },
            },
          },
        },
      ],
    },
    variables: params.map((name) => ({ id: `var_${name}`, name })),
  };
}

const VALID_KEY = makeWorkspace("langkah", ["n"], "MUL", 2);

const CHALLENGE = {
  prompt: "Buat fungsi langkah(n) untuk menghitung 2 * n.",
  hint: "Kalikan n dengan 2.",
  toolbox: ["variabel", "matematika"],
  blockKey: VALID_KEY,
  allowCode: true,
  code: {
    fn: "langkah",
    params: ["n"],
    starter: "function langkah(n) {\n}\n",
    reference: "function langkah(n) { return n * 2; }",
    tests: [
      { args: [2], expected: 4, example: true },
      { args: [3], expected: 6, example: true },
      { args: [9], expected: 18, example: false },
    ],
  },
};

/** A live class of three, and a ready problem of the teacher sent to it. */
async function classWithProblem() {
  const { app } = await buildTestApp();
  const { id, code } = await createSession(app);
  for (const s of ["satu", "dua", "tiga"] as const) await joinSession(app, code, s);
  await request(app).post(SESSION_PATHS.start(id)).set(auth(TEACHER_AUTH));
  const draft = await request(app).post("/api/v1/problems").set(auth(TEACHER_AUTH)).send({ title: "Robot", story: "Robot harus maju." });
  const problemId = draft.body.problem.id as string;
  await request(app).put(`/api/v1/problems/${problemId}`).set(auth(TEACHER_AUTH)).send({ title: "Robot", story: "Robot harus maju.", challenge: CHALLENGE });
  const send = () => request(app).post(`/api/v1/sessions/${id}/problems`).set(auth(TEACHER_AUTH)).send({ problem_id: problemId });
  return { app, id, problemId, send };
}

describe("problems sent to a session", () => {
  it("only sends a ready problem, and announces it to everyone", async () => {
    const { app, id, problemId, send } = await classWithProblem();
    const early = await send();
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe("problem_not_ready");

    await request(app).post(`/api/v1/problems/${problemId}/status`).set(auth(TEACHER_AUTH)).send({ status: "ready" });
    const stream = await openStream(app, SESSION_PATHS.events(id), auth(studentAuth("satu")));
    open.push(stream);
    expect((await stream.next()).type).toBe("snapshot");

    const sent = await send();
    expect(sent.status).toBe(201);
    expect(sent.body.problem).toMatchObject({ title: "Robot", status: "open", modes: { blocks: true, code: true } });
    expect(await stream.next()).toMatchObject({ type: "problem_opened", data: { problem: { id: sent.body.problem.id } } });

    // another teacher cannot send it, and a student learns of it after joining late
    expect((await request(app).post(`/api/v1/sessions/${id}/problems`).set(auth(OTHER_TEACHER_AUTH)).send({ problem_id: problemId })).status).toBe(404);
    const openNow = await request(app).get(`/api/v1/sessions/${id}/open-problems`).set(auth(studentAuth("dua")));
    expect(openNow.body.items).toMatchObject([{ id: sent.body.problem.id, solved: false }]);
  });

  it("hides hidden tests and answers, grades block workspaces, records code, and shows results with last_check", async () => {
    const { app, id, problemId, send } = await classWithProblem();
    await request(app).post(`/api/v1/problems/${problemId}/status`).set(auth(TEACHER_AUTH)).send({ status: "ready" });
    const sentId = (await send()).body.problem.id as string;
    const base = `/api/v1/sessions/${id}/problems/${sentId}`;

    const seen = (await request(app).get(base).set(auth(studentAuth("satu")))).body;
    expect(seen.problem.challenge).toEqual({
      prompt: CHALLENGE.prompt,
      hint: CHALLENGE.hint,
      fn: "langkah",
      params: ["n"],
      examples: [
        { args: [2], expected: 4 },
        { args: [3], expected: 6 },
      ],
      hidden_tests: 1,
      toolbox: CHALLENGE.toolbox,
      allow_code: true,
      starter: CHALLENGE.code.starter,
    });
    expect(seen.problem.challenge).not.toHaveProperty("answer_blocks");
    expect(seen.problem.challenge).not.toHaveProperty("blockKey");
    expect(seen.problem.challenge).not.toHaveProperty("reference");
    expect(JSON.stringify(seen.problem.challenge)).not.toContain("18");
    expect(seen.attempt).toMatchObject({ solved_at: null, block_checks: 0 });

    // satu: wrong program (n + 2 passes first example 2+2=4, fails 3+2=5 and hidden 9+2=11)
    const wrongWs = makeWorkspace("langkah", ["n"], "ADD", 2);
    const wrong = await request(app).post(`${base}/check`).set(auth(studentAuth("satu"))).send({ workspace: wrongWs });
    expect(wrong.status).toBe(200);
    expect(wrong.body.result).toEqual({
      solved: false,
      errors: [],
      examples: [
        { args: [2], expected: 4, got: "4", pass: true, error: null },
        { args: [3], expected: 6, got: "5", pass: false, error: null },
      ],
      hidden: { passed: 0, total: 1 },
    });
    expect(JSON.stringify(wrong.body.result)).not.toContain("18");
    expect(wrong.body.attempt).toMatchObject({ block_checks: 1, solved_at: null, block_answer: wrongWs });

    // parse errors are returned and still count as a check
    const brokenWs = makeWorkspace("langkah", ["n"], "MUL", 2, true);
    const parseFail = await request(app).post(`${base}/check`).set(auth(studentAuth("satu"))).send({ workspace: brokenWs });
    expect(parseFail.status).toBe(200);
    expect(parseFail.body.result.solved).toBe(false);
    expect(parseFail.body.result.errors.length).toBeGreaterThan(0);
    expect(parseFail.body.result.hidden).toEqual({ passed: 0, total: 1 });
    expect(parseFail.body.attempt).toMatchObject({ block_checks: 2, block_answer: brokenWs });

    // fn mismatch rejected in result errors
    const mismatchWs = makeWorkspace("lain", ["n"], "MUL", 2);
    const mismatch = await request(app).post(`${base}/check`).set(auth(studentAuth("satu"))).send({ workspace: mismatchWs });
    expect(mismatch.status).toBe(200);
    expect(mismatch.body.result).toEqual({
      solved: false,
      errors: ["Nama fungsi atau parameter tidak sesuai soal."],
      examples: [],
      hidden: { passed: 0, total: 1 },
    });
    expect(mismatch.body.attempt.block_checks).toBe(3);

    // oversized body returns 400 validation_error with fields.workspace
    const oversized = await request(app)
      .post(`${base}/check`)
      .set(auth(studentAuth("satu")))
      .send({ workspace: { pad: "x".repeat(LIMITS.workspaceJson + 1) } });
    expect(oversized.status).toBe(400);
    expect(oversized.body.error).toMatchObject({ code: "validation_error", details: { fields: { workspace: expect.any(String) } } });

    // non-object body returns 400
    const nonObj = await request(app).post(`${base}/check`).set(auth(studentAuth("satu"))).send({ workspace: [] });
    expect(nonObj.status).toBe(400);
    expect(nonObj.body.error.details.fields.workspace).toBeDefined();

    // correct program solves with blocks
    const right = await request(app).post(`${base}/check`).set(auth(studentAuth("satu"))).send({ workspace: VALID_KEY });
    expect(right.status).toBe(200);
    expect(right.body.result).toEqual({
      solved: true,
      errors: [],
      examples: [
        { args: [2], expected: 4, got: "4", pass: true, error: null },
        { args: [3], expected: 6, got: "6", pass: true, error: null },
      ],
      hidden: { passed: 1, total: 1 },
    });
    expect(right.body.attempt).toMatchObject({ solved_with: "blocks", block_checks: 4, block_answer: VALID_KEY });
    expect(right.body.attempt.solved_at).not.toBeNull();

    // dua: code that fails a test, then code that passes them all (reportCode unchanged)
    await request(app).get(base).set(auth(studentAuth("dua")));
    const half = await request(app).post(`${base}/code`).set(auth(studentAuth("dua"))).send({ code: "function langkah(n) { return 4; }", passed: 1, total: 3 });
    expect(half.body).toMatchObject({ solved: false, attempt: { code_runs: 1, code_passed: 1 } });
    const all = await request(app).post(`${base}/code`).set(auth(studentAuth("dua"))).send({ code: "function langkah(n) { return n + n; }", passed: 3, total: 3 });
    expect(all.body).toMatchObject({ solved: true, attempt: { solved_with: "code", code_runs: 2 } });
    // a report that does not match the tests is refused
    expect((await request(app).post(`${base}/code`).set(auth(studentAuth("dua"))).send({ code: "x", passed: 5, total: 5 })).status).toBe(400);

    const results = (await request(app).get(`${base}/results`).set(auth(TEACHER_AUTH))).body;
    expect(results.summary).toEqual({ joined: 3, opened: 2, solved: 2, solved_blocks: 1, solved_code: 1 });
    expect(results.problem.challenge.code.reference).toBe(CHALLENGE.code.reference);
    expect(results.students.map((s: { name: string; status: string; solved_with: string | null; last_check: unknown }) => [s.name, s.status, s.solved_with, s.last_check])).toEqual(
      expect.arrayContaining([
        ["Siswa Satu", "solved", "blocks", { passed: 3, total: 3 }],
        ["Siswa Dua", "solved", "code", null],
        ["Siswa Tiga", "waiting", null, null],
      ]),
    );
    expect(results.students.find((s: { name: string }) => s.name === "Siswa Dua").code).toBe("function langkah(n) { return n + n; }");

    const list = (await request(app).get(`/api/v1/sessions/${id}/problems`).set(auth(TEACHER_AUTH))).body;
    expect(list.items).toMatchObject([{ id: sentId, opened: 2, solved: 2 }]);
  });

  it("stops checks once the teacher closes it, and keeps a sent copy when the problem changes", async () => {
    const { app, id, problemId, send } = await classWithProblem();
    await request(app).post(`/api/v1/problems/${problemId}/status`).set(auth(TEACHER_AUTH)).send({ status: "ready" });
    const sentId = (await send()).body.problem.id as string;
    const base = `/api/v1/sessions/${id}/problems/${sentId}`;
    await request(app).put(`/api/v1/problems/${problemId}`).set(auth(TEACHER_AUTH)).send({ title: "Diubah", story: "Lain.", challenge: { ...CHALLENGE, prompt: "Baru" } });
    expect((await request(app).get(base).set(auth(studentAuth("satu")))).body.problem).toMatchObject({ title: "Robot", challenge: { prompt: CHALLENGE.prompt } });

    const closed = await request(app).post(`${base}/close`).set(auth(TEACHER_AUTH)).send({});
    expect(closed.body.problem.status).toBe("closed");
    const late = await request(app).post(`${base}/check`).set(auth(studentAuth("satu"))).send({ workspace: VALID_KEY });
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe("problem_closed");
    expect((await request(app).get(`/api/v1/sessions/${id}/open-problems`).set(auth(studentAuth("satu")))).body.items).toEqual([]);
  });
});
