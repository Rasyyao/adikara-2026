import { describe, expect, it } from "vitest";
import { createTeacherInsightsService, toFeedback, wilsonLower } from "../../src/services/teacher/insights.service.js";
import type { AuthContext } from "../../src/types/auth.types.js";
import type { AttemptRecord, QuizQuestion } from "../../src/types/shared/quiz.types.js";
import type { InsightQuiz, RosterStudent, SessionReportRecord, TeacherInsightsRepository, TeachingActivity } from "../../src/types/teacher/insights.types.js";

const teacherAuth: AuthContext = { userId: "teacher-1", role: "TEACHER", kind: "teacher" };
const now = new Date("2026-12-01T10:00:00.000Z");

function makeQuestion(id: number, question: string, source: string | null): QuizQuestion {
  return {
    id,
    question,
    options: [
      { key: "A", text: "Benar" },
      { key: "B", text: "Salah Satu" },
      { key: "C", text: "Salah Dua" },
      { key: "D", text: "Salah Tiga" },
    ],
    answer: "A",
    explanation: "Karena A benar.",
    source,
  };
}

function makeAttempts(quizId: string, questionId: number, wrongCount: number, totalCount: number): AttemptRecord[] {
  return Array.from({ length: totalCount }, (_, i) => {
    const isCorrect = i >= wrongCount;
    const choice = isCorrect ? "A" : "B";
    return {
      id: `${quizId}-att-${i + 1}`,
      quizId,
      studentId: `student-${i + 1}`,
      studentName: `Siswa ${i + 1}`,
      studentUsername: `siswa.${i + 1}`,
      startedAt: now,
      submittedAt: now,
      score: isCorrect ? 1 : 0,
      total: 1,
      durationMs: 1000,
      entry: null,
      client: null,
      responses: [
        {
          questionId,
          choice,
          firstChoice: choice,
          isCorrect,
          timeMs: 500,
          visits: 1,
          changes: [],
          answerOrder: 1,
          answeredAt: now,
        },
      ],
    };
  });
}

function makeRepo(activity: TeachingActivity, roster: RosterStudent[] = []): { repo: TeacherInsightsRepository; createdInputs: unknown[] } {
  const createdInputs: unknown[] = [];
  const repo: TeacherInsightsRepository = {
    async loadActivity(_teacherId, _sessionLimit, scope) {
      const sessions = activity.sessions.filter(
        (s) => (!scope?.classId || s.classId === scope.classId) && (!scope?.sessionId || s.id === scope.sessionId),
      );
      const sessionIds = new Set(sessions.map((s) => s.id));
      return {
        classes: scope?.classId ? activity.classes.filter((c) => c.id === scope.classId) : activity.classes,
        sessions,
        quizzes: scope?.classId || scope?.sessionId ? activity.quizzes.filter((q) => sessionIds.has(q.quiz.sessionId)) : activity.quizzes,
      };
    },
    async findClass(classId) {
      const cls = activity.classes.find((c) => c.id === classId);
      return cls ? { id: cls.id, teacherId: teacherAuth.userId, name: cls.name } : null;
    },
    async findSession(sessionId) {
      const session = activity.sessions.find((s) => s.id === sessionId);
      return session ? { id: session.id, classId: session.classId, teacherId: teacherAuth.userId, status: session.status } : null;
    },
    async listRoster() {
      return roster;
    },
    async createReport({ sessionId, classId, teacherId, input }) {
      createdInputs.push(input);
      const record: SessionReportRecord = {
        id: "report-1",
        sessionId,
        classId,
        teacherId,
        status: "pending",
        input,
        feedback: null,
        error: null,
        createdAt: now,
        finishedAt: null,
      };
      return record;
    },
    async latestReport() {
      return null;
    },
  };
  return { repo, createdInputs };
}

describe("wilsonLower", () => {
  it("returns 0 when n is 0", () => {
    expect(wilsonLower(0, 0)).toBe(0);
  });

  it("ranks 15/20 higher than 1/1", () => {
    expect(wilsonLower(15, 20)).toBeGreaterThan(wilsonLower(1, 1));
  });
});

describe("insights evaluation metrics", () => {
  it("ranks 15/20 wrong above 1/1 wrong and marks low_sample boundary at 5", async () => {
    const q1 = makeQuestion(1, "Soal kecil 1/1", "Halaman 1");
    const q2 = makeQuestion(1, "Soal besar 15/20", "Halaman 2");
    const q3 = makeQuestion(1, "Soal empat 4/4", "Looping");
    const q4 = makeQuestion(1, "Soal lima 3/5", "Looping");

    const quizzes: InsightQuiz[] = [
      {
        quiz: { id: "quiz-1", sessionId: "sess-1", kind: "post", title: "Kuis 1", questions: [q1], status: "CLOSED", sourceChatId: null, sourceMessageId: null, openedAt: now, closedAt: now, createdAt: now },
        attempts: makeAttempts("quiz-1", 1, 1, 1),
      },
      {
        quiz: { id: "quiz-2", sessionId: "sess-1", kind: "post", title: "Kuis 2", questions: [q2], status: "CLOSED", sourceChatId: null, sourceMessageId: null, openedAt: now, closedAt: now, createdAt: now },
        attempts: makeAttempts("quiz-2", 1, 15, 20),
      },
      {
        quiz: { id: "quiz-3", sessionId: "sess-2", kind: "post", title: "Kuis 3", questions: [q3], status: "CLOSED", sourceChatId: null, sourceMessageId: null, openedAt: now, closedAt: now, createdAt: now },
        attempts: makeAttempts("quiz-3", 1, 4, 4),
      },
      {
        quiz: { id: "quiz-4", sessionId: "sess-2", kind: "post", title: "Kuis 4", questions: [q4], status: "CLOSED", sourceChatId: null, sourceMessageId: null, openedAt: now, closedAt: now, createdAt: now },
        attempts: makeAttempts("quiz-4", 1, 3, 5),
      },
    ];

    const activity: TeachingActivity = {
      classes: [{ id: "class-1", name: "Kelas 7A", studentCount: 20 }],
      sessions: [
        { id: "sess-1", classId: "class-1", status: "ENDED", startedAt: now, endedAt: now, createdAt: now, materialId: "mat-1", materialTitle: "Materi X", participants: [] },
        { id: "sess-2", classId: "class-1", status: "ENDED", startedAt: now, endedAt: now, createdAt: now, materialId: null, materialTitle: null, participants: [] },
      ],
      quizzes,
    };

    const { repo } = makeRepo(activity);
    const service = createTeacherInsightsService(repo, () => now);
    const view = await service.overview(teacherAuth);

    const ids = view.hardest_questions.map((q) => q.quiz_id);
    expect(ids.indexOf("quiz-2")).toBeLessThan(ids.indexOf("quiz-1"));

    const four = view.hardest_questions.find((q) => q.quiz_id === "quiz-3")!;
    const five = view.hardest_questions.find((q) => q.quiz_id === "quiz-4")!;
    expect(four.answered).toBe(4);
    expect(four.low_sample).toBe(true);
    expect(four.wrong_rate).toBe(1);
    expect(four.page).toBeNull();

    expect(five.answered).toBe(5);
    expect(five.low_sample).toBe(false);
    expect(five.wrong_rate).toBe(0.6);

    const fifteen = view.hardest_questions.find((q) => q.quiz_id === "quiz-2")!;
    expect(fifteen.material_title).toBe("Materi X");
    expect(fifteen.page).toBe("Halaman 2");
  });

  it("formats topic label and dedupes sample_questions to max 2", async () => {
    const questions = [
      makeQuestion(1, "  Apa itu variabel?  ", "Halaman 3"),
      makeQuestion(2, "Apa itu variabel?", "Halaman 3"),
      makeQuestion(3, "Bagaimana cara inisialisasi?", "Halaman 3"),
      makeQuestion(4, "Mengapa perlu tipe data?", "Halaman 3"),
      makeQuestion(5, "Apa itu for loop?", "Looping"),
    ];
    const attempts: AttemptRecord[] = [1, 2].map((idx) => ({
      id: `att-${idx}`,
      quizId: "quiz-1",
      studentId: `s-${idx}`,
      studentName: `Siswa ${idx}`,
      studentUsername: `s${idx}`,
      startedAt: now,
      submittedAt: now,
      score: 0,
      total: 5,
      durationMs: 1000,
      entry: null,
      client: null,
      responses: questions.map((q) => ({
        questionId: q.id,
        choice: "B",
        firstChoice: "B",
        isCorrect: false,
        timeMs: 100,
        visits: 1,
        changes: [],
        answerOrder: q.id,
        answeredAt: now,
      })),
    }));

    const activity: TeachingActivity = {
      classes: [{ id: "class-1", name: "Kelas 7A", studentCount: 2 }],
      sessions: [
        { id: "sess-1", classId: "class-1", status: "ENDED", startedAt: now, endedAt: now, createdAt: now, materialId: "mat-1", materialTitle: "Materi X", participants: [] },
        { id: "sess-2", classId: "class-1", status: "ENDED", startedAt: now, endedAt: now, createdAt: now, materialId: null, materialTitle: null, participants: [] },
      ],
      quizzes: [
        {
          quiz: { id: "quiz-1", sessionId: "sess-1", kind: "post", title: "Kuis 1", questions, status: "CLOSED", sourceChatId: null, sourceMessageId: null, openedAt: now, closedAt: now, createdAt: now },
          attempts,
        },
        {
          quiz: { id: "quiz-2", sessionId: "sess-2", kind: "post", title: "Kuis 2", questions: [makeQuestion(1, "Tanpa materi", "Halaman 3")], status: "CLOSED", sourceChatId: null, sourceMessageId: null, openedAt: now, closedAt: now, createdAt: now },
          attempts: makeAttempts("quiz-2", 1, 1, 1),
        },
      ],
    };

    const { repo } = makeRepo(activity);
    const service = createTeacherInsightsService(repo, () => now);

    // Check topic with material + page label
    const overviewWithMaterial = await service.overview({ ...teacherAuth });
    const pageTopic = overviewWithMaterial.topics.find((t) => t.topic === "Halaman 3")!;
    expect(pageTopic.label).toBe("Materi X · Halaman 3");
    expect(pageTopic.sample_questions).toEqual(["Apa itu variabel?", "Bagaimana cara inisialisasi?"]);

    const plainTopic = overviewWithMaterial.topics.find((t) => t.topic === "Looping")!;
    expect(plainTopic.label).toBe("Looping");

    // Check page label without material
    const noMaterialRepo = makeRepo({
      ...activity,
      sessions: [activity.sessions[1]],
      quizzes: [activity.quizzes[1]],
    });
    const noMaterialView = await createTeacherInsightsService(noMaterialRepo.repo, () => now).overview(teacherAuth);
    expect(noMaterialView.topics[0].label).toBe("Halaman 3");
  });

  it("populates new reportInput fields via requestFeedback", async () => {
    const q1 = makeQuestion(1, "Apa output loop?", "Halaman 3");
    const roster: RosterStudent[] = [
      { id: "student-1", name: "Budi", username: "budi" },
      { id: "student-2", name: "Siti", username: "siti" },
      { id: "student-3", name: "Andi", username: "andi" },
    ];
    const activity: TeachingActivity = {
      classes: [{ id: "class-1", name: "Kelas 7A", studentCount: 3 }],
      sessions: [
        {
          id: "sess-1",
          classId: "class-1",
          status: "ENDED",
          startedAt: now,
          endedAt: now,
          createdAt: now,
          materialId: "mat-1",
          materialTitle: "Materi X",
          participants: [{ studentId: "student-1", name: "Budi", username: "budi" }],
        },
        {
          id: "sess-2",
          classId: "class-1",
          status: "ENDED",
          startedAt: now,
          endedAt: now,
          createdAt: now,
          materialId: null,
          materialTitle: null,
          participants: [],
        },
      ],
      quizzes: [
        {
          quiz: { id: "quiz-1", sessionId: "sess-1", kind: "post", title: "Kuis 1", questions: [q1], status: "CLOSED", sourceChatId: null, sourceMessageId: null, openedAt: now, closedAt: now, createdAt: now },
          attempts: [
            {
              id: "att-1",
              quizId: "quiz-1",
              studentId: "student-1",
              studentName: "Budi",
              studentUsername: "budi",
              startedAt: now,
              submittedAt: now,
              score: 0,
              total: 1,
              durationMs: 1000,
              entry: null,
              client: null,
              responses: [{ questionId: 1, choice: "B", firstChoice: "B", isCorrect: false, timeMs: 500, visits: 1, changes: [], answerOrder: 1, answeredAt: now }],
            },
          ],
        },
      ],
    };

    const { repo, createdInputs } = makeRepo(activity, roster);
    const service = createTeacherInsightsService(repo, () => now);
    await service.requestFeedback(teacherAuth, "sess-1");

    expect(createdInputs).toHaveLength(1);
    const input = createdInputs[0] as Record<string, unknown>;
    expect(input.session).toEqual({ date: now.toISOString(), material: "Materi X" });
    expect(input.sessions).toBeUndefined();
    expect(input.low_attendance).toBeUndefined();
    expect(input.submissions).toBe(1);
    expect(input.students_submitted).toBe(1);
    expect(input.hardest_questions).toEqual([
      {
        quiz: "Kuis 1",
        topic: "Halaman 3",
        material: "Materi X",
        page: "Halaman 3",
        question: "Apa output loop?",
        correct_answer: "Benar",
        most_picked_wrong: { key: "B", answer: "Salah Satu", students: 1 },
        answered: 1,
        wrong: 1,
        correct_rate: 0,
        low_sample: true,
      },
    ]);
    expect(input.topics).toEqual([
      {
        topic: "Materi X · Halaman 3",
        page_label: "Halaman 3",
        sample_questions: ["Apa output loop?"],
        correct_rate: 0,
        wrong: 1,
        answered: 1,
        struggling_students: 1,
      },
    ]);
    expect(input.students_needing_help).toEqual([{ name: "Budi", correct_rate: 0, weakest_topic: "Halaman 3" }]);
    expect(input.absent).toEqual([{ name: "Andi" }, { name: "Siti" }]);
    expect(input.allowed_names).toEqual(["Budi", "Andi", "Siti"]);
  });
});

describe("toFeedback", () => {
  it("keeps valid practice questions, drops invalid options/answers, and defaults old reports", () => {
    const parsed = toFeedback({
      summary: "Ringkasan",
      data_note: "  Data masih terbatas (n < 5).  ",
      focus_topics: [],
      questions: [],
      students: [],
      practice_questions: [
        {
          topic: "Looping",
          question: "Berapa kali loop berjalan?",
          options: ["1", "2", "3", "4"],
          answer: " b ",
          explanation: "Loop berjalan dua kali.",
          misconception: "Mengira indeks mulai dari 1",
        },
        {
          topic: "Looping",
          question: "Tiga opsi saja",
          options: ["1", "2", "3"],
          answer: "A",
          explanation: "Harus 4 opsi.",
          misconception: "",
        },
        {
          topic: "Looping",
          question: "Jawaban E tidak valid",
          options: ["1", "2", "3", "4"],
          answer: "E",
          explanation: "Bukan A-D.",
          misconception: "",
        },
      ],
      next_steps: [],
    });

    expect(parsed?.data_note).toBe("Data masih terbatas (n < 5).");
    expect(parsed?.practice_questions).toEqual([
      {
        topic: "Looping",
        question: "Berapa kali loop berjalan?",
        options: ["1", "2", "3", "4"],
        answer: "B",
        explanation: "Loop berjalan dua kali.",
        misconception: "Mengira indeks mulai dari 1",
      },
    ]);

    const legacy = toFeedback({
      summary: "Laporan lama",
      focus_topics: [],
      questions: [],
      students: [],
      next_steps: ["Langkah 1"],
    });
    expect(legacy?.data_note).toBe("");
    expect(legacy?.practice_questions).toEqual([]);
  });
});
