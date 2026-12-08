import type { Express } from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { buildTestApp } from "../helpers/app.js";
import { CLASS, STUDENTS } from "../helpers/fake-database.js";
import { ADMIN_AUTH, OTHER_TEACHER_AUTH, SESSION_PATHS, TEACHER_AUTH, auth, createSession, joinSession, studentAuth } from "../helpers/sessions.js";

const QUESTIONS = [
  { question: "x = 5 lalu x = 7. Berapa isi x?", options: [{ key: "A", text: "5" }, { key: "B", text: "7" }], answer: "B", explanation: "", source: "Variabel" },
  { question: "Tipe dari 3.5?", options: [{ key: "A", text: "int" }, { key: "B", text: "float" }], answer: "B", explanation: "", source: "Tipe data" },
];

async function runQuiz(app: Express, sessionId: string, title: string, picksByStudent: Partial<Record<"satu" | "dua" | "tiga", string[]>>) {
  const created = await request(app)
    .post(`/api/v1/sessions/${sessionId}/quizzes`)
    .set(auth(TEACHER_AUTH))
    .send({ title, kind: "pretest", questions: QUESTIONS });
  const base = `/api/v1/sessions/${sessionId}/quizzes/${created.body.quiz.id}`;
  for (const [student, picks] of Object.entries(picksByStudent) as ["satu" | "dua" | "tiga", string[]][]) {
    await request(app).post(`${base}/attempt`).set(auth(studentAuth(student))).send({});
    for (const [i, choice] of picks.entries()) {
      await request(app).put(`${base}/attempt/answers`).set(auth(studentAuth(student))).send({ question_id: i + 1, choice, time_ms: 1000 });
    }
    await request(app).post(`${base}/attempt/submit`).set(auth(studentAuth(student)));
  }
}

/** Kelas 7A (3 students): satu and dua join; satu gets both right, dua misses question 1 by picking A; tiga never joins. */
async function classWithResults() {
  const built = await buildTestApp();
  const { app } = built;
  const { id, code } = await createSession(app);
  await joinSession(app, code, "satu");
  await joinSession(app, code, "dua");
  await request(app).post(SESSION_PATHS.start(id)).set(auth(TEACHER_AUTH));
  await runQuiz(app, id, "Pre-Test", { satu: ["B", "B"], dua: ["A", "B"] });
  return { app, id, db: built.db };
}

describe("teacher insights", () => {
  it("sums up participation, quizzes, the hardest questions and topics, and the students who need help", async () => {
    const { app, id } = await classWithResults();
    const res = await request(app).get("/api/v1/insights").set(auth(TEACHER_AUTH));
    expect(res.status).toBe(200);
    const body = res.body;

    expect(body.totals).toMatchObject({ classes: 1, students: 3, sessions: 1, live_sessions: 1, quizzes: 1, submissions: 2, correct_rate: 0.75 });
    expect(body.totals.participation_rate).toBeCloseTo(0.667, 3);
    expect(body.sessions[0]).toMatchObject({ id, class_name: "Kelas 7A", joined: 2, class_size: 3, quizzes: 1, correct_rate: 0.75 });
    expect(body.quizzes[0]).toMatchObject({ title: "Pre-Test", joined: 2, started: 2, submitted: 2, average_percent: 75 });

    expect(body.hardest_questions).toHaveLength(1);
    expect(body.hardest_questions[0]).toMatchObject({
      question_id: 1,
      topic: "Variabel",
      answered: 2,
      wrong: 1,
      correct_rate: 0.5,
      answer_text: "7",
      top_wrong: { key: "A", text: "5", count: 1 },
      missed_by: ["Siswa Dua"],
    });
    expect(body.topics.map((t: { topic: string; correct_rate: number }) => [t.topic, t.correct_rate])).toEqual([
      ["Variabel", 0.5],
      ["Tipe data", 1],
    ]);

    expect(body.students.map((s: { name: string }) => s.name)).toEqual(["Siswa Dua", "Siswa Satu"]);
    expect(body.students[0]).toMatchObject({ sessions_joined: 1, class_sessions: 1, quizzes_taken: 1, answered: 2, correct: 1, correct_rate: 0.5, weakest_topic: "Variabel" });
    expect(body.students[0].missed[0]).toMatchObject({ question: QUESTIONS[0].question, picked: "A", picked_text: "5", answer: "B", answer_text: "7" });
  });

  it("shows a teacher only their own sessions", async () => {
    const { app } = await classWithResults();
    const other = (await request(app).get("/api/v1/insights").set(auth(OTHER_TEACHER_AUTH))).body;
    expect(other.totals).toMatchObject({ sessions: 0, quizzes: 0, correct_rate: null });
    expect(other.students).toEqual([]);
  });

  it("is for staff only", async () => {
    const { app } = await buildTestApp();
    expect((await request(app).get("/api/v1/insights").set(auth(studentAuth("satu")))).status).toBe(403);
  });

  describe("one class", () => {
    const path = `/api/v1/insights/classes/${CLASS.id}`;

    it("shows the class's results, every student on the roster and who attended which session", async () => {
      const { app, id } = await classWithResults();
      const res = await request(app).get(path).set(auth(TEACHER_AUTH));
      expect(res.status).toBe(200);
      expect(res.body.class).toMatchObject({ id: CLASS.id, name: "Kelas 7A", student_count: 3 });
      expect(res.body.totals).toMatchObject({ sessions: 1, quizzes: 1, submissions: 2, correct_rate: 0.75 });
      expect(res.body.hardest_questions[0]).toMatchObject({ question_id: 1, missed_by: ["Siswa Dua"] });

      expect(res.body.attendance.sessions.map((s: { id: string }) => s.id)).toEqual([id]);
      const rows = Object.fromEntries(res.body.attendance.students.map((s: { name: string; present: boolean[]; rate: number }) => [s.name, [s.present, s.rate]]));
      expect(rows).toEqual({ "Siswa Satu": [[true], 1], "Siswa Dua": [[true], 1], "Siswa Tiga": [[false], 0] });
      // the one who lowered attendance comes first
      expect(res.body.attendance.students[0].name).toBe("Siswa Tiga");

      // tiga never joined, and is still in the student list
      expect(res.body.students.map((s: { name: string }) => s.name)).toEqual(["Siswa Dua", "Siswa Satu", "Siswa Tiga"]);
      expect(res.body.students[2]).toMatchObject({ sessions_joined: 0, class_sessions: 1, correct_rate: null });
      expect(res.body).not.toHaveProperty("report");
    });

    it("is only for the class's own teacher (and admins)", async () => {
      const { app } = await classWithResults();
      expect((await request(app).get(path).set(auth(OTHER_TEACHER_AUTH))).status).toBe(404);
      expect((await request(app).get(path).set(auth(ADMIN_AUTH))).status).toBe(200);
      expect((await request(app).get(path).set(auth(studentAuth("satu")))).status).toBe(403);
      expect((await request(app).get("/api/v1/insights/classes/not-a-uuid").set(auth(TEACHER_AUTH))).status).toBe(400);
    });
  });

  describe("one session", () => {
    const pathOf = (id: string) => `/api/v1/insights/sessions/${id}`;

    it("returns only that session's numbers and reports without mixing two sessions of the same class", async () => {
      const { app, db } = await buildTestApp();

      const s1 = await createSession(app);
      await joinSession(app, s1.code, "satu");
      await joinSession(app, s1.code, "dua");
      await request(app).post(SESSION_PATHS.start(s1.id)).set(auth(TEACHER_AUTH));
      await runQuiz(app, s1.id, "Pre-Test", { satu: ["B", "B"], dua: ["A", "B"] });
      await request(app).post(SESSION_PATHS.end(s1.id)).set(auth(TEACHER_AUTH));
      Object.assign(db.reports[0], { status: "done", finishedAt: new Date(), feedback: { summary: "Laporan sesi pertama" } });

      const s2 = await createSession(app);
      await joinSession(app, s2.code, "satu");
      await joinSession(app, s2.code, "tiga");
      await request(app).post(SESSION_PATHS.start(s2.id)).set(auth(TEACHER_AUTH));
      await runQuiz(app, s2.id, "Post-Test", { satu: ["A", "A"], tiga: ["A", "A"] });
      await request(app).post(SESSION_PATHS.end(s2.id)).set(auth(TEACHER_AUTH));
      Object.assign(db.reports[1], { status: "done", finishedAt: new Date(), feedback: { summary: "Laporan sesi kedua" } });

      const res1 = await request(app).get(pathOf(s1.id)).set(auth(TEACHER_AUTH));
      expect(res1.status).toBe(200);
      expect(res1.body.class).toMatchObject({ id: CLASS.id, name: "Kelas 7A", student_count: 3 });
      expect(res1.body.session).toMatchObject({ id: s1.id, material_title: null, status: "ENDED" });
      expect(res1.body.totals).toMatchObject({ sessions: 1, quizzes: 1, submissions: 2, correct_rate: 0.75 });
      expect(res1.body.quizzes).toHaveLength(1);
      expect(res1.body.quizzes[0].title).toBe("Pre-Test");
      expect(res1.body.absent).toEqual([{ student_id: STUDENTS.tiga.id, name: "Siswa Tiga" }]);
      expect(res1.body.students.map((s: { name: string }) => s.name)).toEqual(["Siswa Dua", "Siswa Satu"]);
      expect(res1.body.report.feedback.summary).toBe("Laporan sesi pertama");

      const res2 = await request(app).get(pathOf(s2.id)).set(auth(TEACHER_AUTH));
      expect(res2.status).toBe(200);
      expect(res2.body.session).toMatchObject({ id: s2.id, material_title: null, status: "ENDED" });
      expect(res2.body.totals).toMatchObject({ sessions: 1, quizzes: 1, submissions: 2, correct_rate: 0 });
      expect(res2.body.quizzes).toHaveLength(1);
      expect(res2.body.quizzes[0].title).toBe("Post-Test");
      expect(res2.body.absent).toEqual([{ student_id: STUDENTS.dua.id, name: "Siswa Dua" }]);
      expect(res2.body.students.map((s: { name: string }) => s.name).sort()).toEqual(["Siswa Satu", "Siswa Tiga"]);
      expect(res2.body.report.feedback.summary).toBe("Laporan sesi kedua");

      expect((await request(app).get(`${pathOf(s1.id)}/feedback`).set(auth(TEACHER_AUTH))).body.report.feedback.summary).toBe("Laporan sesi pertama");
      expect((await request(app).get(`${pathOf(s2.id)}/feedback`).set(auth(TEACHER_AUTH))).body.report.feedback.summary).toBe("Laporan sesi kedua");
    });

    it("queues one GENERATE_REPORT job automatically on end, and POST feedback returns the same pending report", async () => {
      const { app, id, db } = await classWithResults();
      const ended = await request(app).post(SESSION_PATHS.end(id)).set(auth(TEACHER_AUTH));
      expect(ended.status).toBe(200);
      expect(db.reports).toHaveLength(1);
      expect(db.jobs.filter((j) => j.type === "GENERATE_REPORT")).toEqual([
        { type: "GENERATE_REPORT", payload: { reportId: db.reports[0].id, classId: CLASS.id, sessionId: id }, status: "QUEUED" },
      ]);
      expect(db.reports[0].input).toMatchObject({
        class_name: "Kelas 7A",
        session: { material: null },
        correct_rate: 0.75,
        hardest_questions: [{ topic: "Variabel", correct_answer: "7", most_picked_wrong: { answer: "5", students: 1 }, wrong: 1 }],
        students_needing_help: [{ name: "Siswa Dua", correct_rate: 0.5, weakest_topic: "Variabel" }],
        absent: [{ name: "Siswa Tiga" }],
      });
      expect(db.reports[0].input).not.toHaveProperty("sessions");
      expect(db.reports[0].input).not.toHaveProperty("low_attendance");

      const again = await request(app).post(`${pathOf(id)}/feedback`).set(auth(TEACHER_AUTH));
      expect(again.status).toBe(202);
      expect(again.body.report).toMatchObject({ id: db.reports[0].id, status: "pending", feedback: null });
      expect(db.reports).toHaveLength(1);
      expect(db.jobs.filter((j) => j.type === "GENERATE_REPORT")).toHaveLength(1);
    });

    it("ending a session without a handed-in quiz gives 200 and queues no report job", async () => {
      const { app, db } = await buildTestApp();
      const { id } = await createSession(app);
      const ended = await request(app).post(SESSION_PATHS.end(id)).set(auth(TEACHER_AUTH));
      expect(ended.status).toBe(200);
      expect(ended.body.session.status).toBe("ENDED");
      expect(db.jobs.filter((j) => j.type === "GENERATE_REPORT")).toEqual([]);
      expect(db.reports).toEqual([]);

      const res = await request(app).post(`${pathOf(id)}/feedback`).set(auth(TEACHER_AUTH));
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe("no_results");
    });

    it("ending a session still gives 200 and marks it ENDED when createReport throws", async () => {
      const { app, id, db } = await classWithResults();
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        db.repositories.teacher.insights.createReport = async () => {
          throw new Error("report store failed");
        };
        const ended = await request(app).post(SESSION_PATHS.end(id)).set(auth(TEACHER_AUTH));
        expect(ended.status).toBe(200);
        expect(ended.body.session.status).toBe("ENDED");
        expect(db.sessions.get(id)?.status).toBe("ENDED");
        expect(spy).toHaveBeenCalled();
      } finally {
        spy.mockRestore();
      }
    });

    it("refuses POST feedback before the session has ended", async () => {
      const { app, id } = await classWithResults();
      const res = await request(app).post(`${pathOf(id)}/feedback`).set(auth(TEACHER_AUTH));
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe("session_not_ended");
    });

    it("shows the feedback once the AI worker has written it, keeping only the expected fields", async () => {
      const { app, id, db } = await classWithResults();
      await request(app).post(SESSION_PATHS.end(id)).set(auth(TEACHER_AUTH));
      Object.assign(db.reports[0], {
        status: "done",
        finishedAt: new Date(),
        feedback: { summary: "Kelas paham tipe data, tetapi belum paham variabel.", focus_topics: [{ topic: "Variabel", finding: "f", suggestion: "s" }, { finding: "tanpa topik" }], questions: [], students: [{ name: "Siswa Dua", reason: "r", action: "a" }], next_steps: ["Ulangi materi variabel", 7], extra: "dibuang" },
      });
      const res = await request(app).get(`${pathOf(id)}/feedback`).set(auth(TEACHER_AUTH));
      expect(res.status).toBe(200);
      expect(res.body.report).toMatchObject({ status: "done" });
      expect(res.body.report.feedback).toEqual({
        summary: "Kelas paham tipe data, tetapi belum paham variabel.",
        focus_topics: [{ topic: "Variabel", finding: "f", suggestion: "s" }],
        questions: [],
        students: [{ name: "Siswa Dua", reason: "r", action: "a" }],
        next_steps: ["Ulangi materi variabel"],
        data_note: "",
        practice_questions: [],
      });
      expect((await request(app).get(pathOf(id)).set(auth(TEACHER_AUTH))).body.report.feedback.summary).toMatch(/variabel/);
    });

    it("is only for the session's own teacher (and admins)", async () => {
      const { app, id } = await classWithResults();
      await request(app).post(SESSION_PATHS.end(id)).set(auth(TEACHER_AUTH));
      expect((await request(app).get(pathOf(id)).set(auth(OTHER_TEACHER_AUTH))).status).toBe(404);
      expect((await request(app).get(`${pathOf(id)}/feedback`).set(auth(OTHER_TEACHER_AUTH))).status).toBe(404);
      expect((await request(app).post(`${pathOf(id)}/feedback`).set(auth(OTHER_TEACHER_AUTH))).status).toBe(404);
      expect((await request(app).get(pathOf(id)).set(auth(ADMIN_AUTH))).status).toBe(200);
      expect((await request(app).get(`${pathOf(id)}/feedback`).set(auth(ADMIN_AUTH))).status).toBe(200);
      expect((await request(app).get(pathOf(id)).set(auth(studentAuth("satu")))).status).toBe(403);
      expect((await request(app).get(`${pathOf(id)}/feedback`).set(auth(studentAuth("satu")))).status).toBe(403);
      expect((await request(app).post(`${pathOf(id)}/feedback`).set(auth(studentAuth("satu")))).status).toBe(403);
      expect((await request(app).get("/api/v1/insights/sessions/not-a-uuid").set(auth(TEACHER_AUTH))).status).toBe(400);
      expect((await request(app).get("/api/v1/insights/sessions/not-a-uuid/feedback").set(auth(TEACHER_AUTH))).status).toBe(400);
      expect((await request(app).post("/api/v1/insights/sessions/not-a-uuid/feedback").set(auth(TEACHER_AUTH))).status).toBe(400);
    });
  });
});
