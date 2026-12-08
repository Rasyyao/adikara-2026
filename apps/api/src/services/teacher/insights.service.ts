import { AppError } from "../../http/errors.js";
import type { AuthContext } from "../../types/auth.types.js";
import type { AttemptRecord, QuizQuestion } from "../../types/shared/quiz.types.js";
import type { InsightQuiz, InsightSession, SessionReportRecord, TeacherInsightsRepository, TeachingActivity } from "../../types/teacher/insights.types.js";
import { sessionNotFound } from "../shared/session-views.js";

// The teacher's dashboard: how much of each class takes part, how the quizzes went, which questions and which parts of the
// material the class gets wrong most, and which students need help (with the questions they missed). Everything is
// computed from the recent sessions, so it needs no tables of its own and is never out of date.

/** How many of the newest sessions the dashboard reads. */
const SESSION_WINDOW = 30;
const HARDEST_LIMIT = 10;
const STUDENT_LIMIT = 50;
const MISSED_LIMIT = 5;
const LOW_SAMPLE = 5;
const PAGE_LABEL = /^(Halaman|Slide|Bagian)\b/i;

const round = (n: number, digits = 3) => Math.round(n * 10 ** digits) / 10 ** digits;
const rate = (part: number, whole: number) => (whole > 0 ? round(part / whole) : null);
const mean = (values: number[]) => (values.length ? round(values.reduce((a, b) => a + b, 0) / values.length) : null);
const textOf = (q: QuizQuestion, key: string) => q.options.find((o) => o.key === key)?.text ?? null;
const nameOf = (a: AttemptRecord) => a.studentName ?? a.studentUsername ?? "Siswa";
/** What a question tests: the part of the material it came from, else the material, else the quiz. */
const topicOf = (q: QuizQuestion, session: InsightSession | undefined, quizTitle: string) =>
  q.source?.trim() || session?.materialTitle || quizTitle;
const topicLabel = (topic: string, material: string | null) =>
  PAGE_LABEL.test(topic) && material ? `${material} · ${topic}` : topic;

/** Lower bound of the Wilson score interval for proportion k/n (0 when n === 0). */
export function wilsonLower(k: number, n: number, z = 1.64): number {
  if (n <= 0) return 0;
  const p = k / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = p + z2 / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
  return Math.max(0, (center - margin) / denom);
}

export interface InsightsOverview {
  generated_at: string;
  window: { sessions: number };
  totals: {
    classes: number;
    students: number;
    sessions: number;
    live_sessions: number;
    quizzes: number;
    submissions: number;
    /** Share of a class that joined, averaged over the sessions that started. */
    participation_rate: number | null;
    /** Share of answers right, over every handed-in quiz. */
    correct_rate: number | null;
  };
  classes: { id: string; name: string; student_count: number; sessions: number; participation_rate: number | null; correct_rate: number | null; last_session_at: string | null }[];
  /** Newest first. */
  sessions: {
    id: string;
    class_id: string;
    class_name: string;
    status: InsightSession["status"];
    date: string;
    material_title: string | null;
    joined: number;
    class_size: number;
    participation_rate: number | null;
    quizzes: number;
    correct_rate: number | null;
  }[];
  /** Newest first. */
  quizzes: {
    id: string;
    session_id: string;
    class_name: string;
    title: string;
    kind: string;
    status: "open" | "closed";
    opened_at: string;
    question_count: number;
    joined: number;
    started: number;
    submitted: number;
    average_percent: number | null;
  }[];
  /** The questions answered wrong most, worst first. */
  hardest_questions: {
    quiz_id: string;
    session_id: string;
    quiz_title: string;
    class_name: string;
    topic: string;
    question_id: number;
    question: string;
    answer: string;
    answer_text: string | null;
    answered: number;
    wrong: number;
    correct_rate: number;
    wrong_rate: number;
    low_sample: boolean;
    material_title: string | null;
    page: string | null;
    top_wrong: { key: string; text: string; count: number } | null;
    /** Names of the students who got it wrong. */
    missed_by: string[];
  }[];
  /** Parts of the material, weakest first. */
  topics: {
    topic: string;
    label: string;
    material_title: string | null;
    questions: number;
    answered: number;
    wrong: number;
    correct_rate: number | null;
    struggling_students: number;
    sample_questions: string[];
  }[];
  /** Students, the ones needing help first. */
  students: {
    student_id: string;
    name: string;
    username: string | null;
    class_name: string;
    sessions_joined: number;
    /** Started sessions of their class in the window. */
    class_sessions: number;
    quizzes_taken: number;
    answered: number;
    correct: number;
    correct_rate: number | null;
    weakest_topic: string | null;
    /** The latest questions they got wrong, with their pick. */
    missed: { quiz_title: string; question: string; topic: string; picked: string | null; picked_text: string | null; answer: string; answer_text: string | null }[];
  }[];
}

/** The AI's feedback for the teacher, as the worker writes it (see adikara-ai/report_gen.py). */
export interface ReportFeedback {
  summary: string;
  data_note: string;
  focus_topics: { topic: string; finding: string; suggestion: string }[];
  questions: { question: string; misconception: string; suggestion: string }[];
  students: { name: string; reason: string; action: string }[];
  practice_questions: {
    topic: string;
    question: string;
    options: string[];
    answer: "A" | "B" | "C" | "D";
    explanation: string;
    misconception: string;
  }[];
  next_steps: string[];
}

export interface ReportView {
  id: string;
  status: "pending" | "done" | "failed";
  created_at: string;
  finished_at: string | null;
  error: string | null;
  feedback: ReportFeedback | null;
}

/** One class: the dashboard numbers for its sessions alone, plus who attended which session. */
export interface ClassInsights extends InsightsOverview {
  class: { id: string; name: string; student_count: number };
  attendance: {
    /** Started sessions, oldest first (at most the newest ATTENDANCE_LIMIT). */
    sessions: { id: string; date: string; material_title: string | null; status: InsightSession["status"] }[];
    /** Everyone on the roster, lowest attendance first; `present` lines up with `sessions`. */
    students: { student_id: string; name: string; username: string | null; present: boolean[]; attended: number; rate: number | null }[];
  };
}

/** One session: the dashboard numbers for that session alone, who was absent, and the latest AI feedback. */
export interface SessionInsights extends InsightsOverview {
  class: { id: string; name: string; student_count: number };
  session: { id: string; date: string; material_title: string | null; status: InsightSession["status"] };
  /** Roster students not among the session's participants, by name. */
  absent: { student_id: string; name: string }[];
  report: ReportView | null;
}

export interface TeacherInsightsService {
  overview(auth: AuthContext): Promise<InsightsOverview>;
  classView(auth: AuthContext, classId: string): Promise<ClassInsights>;
  sessionView(auth: AuthContext, sessionId: string): Promise<SessionInsights>;
  /** Queues AI feedback on a finished session's results; a request still being written is returned instead of a new one. */
  requestFeedback(auth: AuthContext, sessionId: string): Promise<{ report: ReportView }>;
  feedback(auth: AuthContext, sessionId: string): Promise<{ report: ReportView | null }>;
}

const ATTENDANCE_LIMIT = 15;
/** A pending report older than this is treated as lost (the worker died), so a new one may be requested. */
const PENDING_FOR_MS = 10 * 60 * 1000;
const str = (v: unknown, max = 600) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown) => (Array.isArray(v) ? v : []);
const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

const isPracticeAnswer = (v: string): v is "A" | "B" | "C" | "D" => v === "A" || v === "B" || v === "C" || v === "D";

/** The worker's JSON, trimmed to the shape the page renders; anything else is dropped. */
export function toFeedback(raw: unknown): ReportFeedback | null {
  if (!raw || typeof raw !== "object") return null;
  const r = obj(raw);
  const practice_questions = list(r.practice_questions)
    .map(obj)
    .flatMap((q) => {
      const question = str(q.question, 600);
      const explanation = str(q.explanation, 800);
      const options = list(q.options).map((o) => str(o, 300));
      const answer = str(q.answer, 10).toUpperCase();
      if (!question || !explanation || options.length !== 4 || !options.every(Boolean) || !isPracticeAnswer(answer)) return [];
      return [{ topic: str(q.topic, 200), question, options, answer, explanation, misconception: str(q.misconception, 400) }];
    })
    .slice(0, 4);
  return {
    summary: str(r.summary, 2000),
    data_note: str(r.data_note, 400),
    focus_topics: list(r.focus_topics).map(obj).map((t) => ({ topic: str(t.topic, 200), finding: str(t.finding), suggestion: str(t.suggestion) })).filter((t) => t.topic),
    questions: list(r.questions).map(obj).map((q) => ({ question: str(q.question), misconception: str(q.misconception), suggestion: str(q.suggestion) })).filter((q) => q.question),
    students: list(r.students).map(obj).map((s) => ({ name: str(s.name, 120), reason: str(s.reason), action: str(s.action) })).filter((s) => s.name),
    practice_questions,
    next_steps: list(r.next_steps).map((x) => str(x)).filter(Boolean),
  };
}

const reportView = (r: SessionReportRecord): ReportView => ({
  id: r.id,
  status: r.status,
  created_at: r.createdAt.toISOString(),
  finished_at: r.finishedAt?.toISOString() ?? null,
  error: r.error,
  feedback: r.status === "done" ? toFeedback(r.feedback) : null,
});

/** What the AI reads: the session's results, small enough for a prompt and without anything it does not need. */
function reportInput(view: SessionInsights) {
  const students_needing_help = view.students
    .filter((s) => s.correct_rate !== null && s.correct_rate < 0.6)
    .slice(0, 10)
    .map((s) => ({ name: s.name, correct_rate: s.correct_rate, weakest_topic: s.weakest_topic }));
  const absent = view.absent.slice(0, 10).map((s) => ({ name: s.name }));
  return {
    class_name: view.class.name,
    student_count: view.class.student_count,
    session: { date: view.session.date, material: view.session.material_title },
    submissions: view.totals.submissions,
    students_submitted: view.students.filter((s) => s.quizzes_taken > 0).length,
    participation_rate: view.totals.participation_rate,
    correct_rate: view.totals.correct_rate,
    quizzes: view.quizzes.slice(0, 10).map((q) => ({ title: q.title, kind: q.kind, questions: q.question_count, joined: q.joined, submitted: q.submitted, average_percent: q.average_percent })),
    hardest_questions: view.hardest_questions.slice(0, 8).map((q) => ({
      quiz: q.quiz_title,
      topic: q.topic,
      material: q.material_title,
      page: q.page,
      question: q.question,
      correct_answer: q.answer_text ?? q.answer,
      most_picked_wrong: q.top_wrong ? { key: q.top_wrong.key, answer: q.top_wrong.text || q.top_wrong.key, students: q.top_wrong.count } : null,
      answered: q.answered,
      wrong: q.wrong,
      correct_rate: q.correct_rate,
      low_sample: q.low_sample,
    })),
    topics: view.topics.slice(0, 8).map((t) => ({
      topic: t.label,
      page_label: t.topic,
      sample_questions: t.sample_questions,
      correct_rate: t.correct_rate,
      wrong: t.wrong,
      answered: t.answered,
      struggling_students: t.struggling_students,
    })),
    students_needing_help,
    absent,
    allowed_names: [...new Set([...students_needing_help, ...absent].map((s) => s.name))],
  };
}

interface Answer {
  quiz: InsightQuiz;
  session: InsightSession | undefined;
  question: QuizQuestion;
  attempt: AttemptRecord;
  /** null: handed in without answering it (counts as wrong). */
  choice: string | null;
  correct: boolean;
  topic: string;
}

/** The dashboard numbers, from whatever activity is loaded (every class of a teacher, or one class). */
function summarize(activity: TeachingActivity, now: Date): InsightsOverview {
      const classById = new Map(activity.classes.map((c) => [c.id, c]));
      const sessionById = new Map(activity.sessions.map((s) => [s.id, s]));
      const className = (classId: string | undefined) => (classId && classById.get(classId)?.name) || "Kelas";
      const participationOf = (s: InsightSession) => {
        const size = classById.get(s.classId)?.studentCount ?? 0;
        return size > 0 ? Math.min(1, s.participants.length / size) : null;
      };
      // a session that never started (a PIN opened and abandoned) says nothing about participation
      const started = activity.sessions.filter((s) => s.startedAt !== null || s.status !== "LOBBY");

      // every graded answer: the handed-in attempts, one row per question (an unanswered one counts as wrong, as in grading)
      const answers: Answer[] = activity.quizzes.flatMap((quiz) => {
        const session = sessionById.get(quiz.quiz.sessionId);
        return quiz.attempts
          .filter((a) => a.submittedAt)
          .flatMap((attempt) =>
            quiz.quiz.questions.map((question) => {
              const response = attempt.responses.find((r) => r.questionId === question.id);
              return {
                quiz,
                session,
                question,
                attempt,
                choice: response?.choice ?? null,
                correct: response?.isCorrect ?? false,
                topic: topicOf(question, session, quiz.quiz.title),
              };
            }),
          );
      });
      const correctRate = (rows: Answer[]) => rate(rows.filter((a) => a.correct).length, rows.length);
      const group = <K>(rows: Answer[], keyOf: (a: Answer) => K) => {
        const map = new Map<K, Answer[]>();
        for (const row of rows) map.set(keyOf(row), [...(map.get(keyOf(row)) ?? []), row]);
        return map;
      };
      const bySession = group(answers, (a) => a.quiz.quiz.sessionId);

      const sessions = activity.sessions.map((s) => ({
        id: s.id,
        class_id: s.classId,
        class_name: className(s.classId),
        status: s.status,
        date: (s.startedAt ?? s.createdAt).toISOString(),
        material_title: s.materialTitle,
        joined: s.participants.length,
        class_size: classById.get(s.classId)?.studentCount ?? 0,
        participation_rate: participationOf(s) === null ? null : round(participationOf(s)!),
        quizzes: activity.quizzes.filter((q) => q.quiz.sessionId === s.id).length,
        correct_rate: correctRate(bySession.get(s.id) ?? []),
      }));

      const classes = activity.classes.map((c) => {
        const own = started.filter((s) => s.classId === c.id);
        const last = activity.sessions.find((s) => s.classId === c.id);
        return {
          id: c.id,
          name: c.name,
          student_count: c.studentCount,
          sessions: own.length,
          participation_rate: mean(own.flatMap((s) => (participationOf(s) === null ? [] : [participationOf(s)!]))),
          correct_rate: correctRate(answers.filter((a) => a.session?.classId === c.id)),
          last_session_at: last ? (last.startedAt ?? last.createdAt).toISOString() : null,
        };
      });

      const quizzes = [...activity.quizzes].reverse().map(({ quiz, attempts }) => {
        const session = sessionById.get(quiz.sessionId);
        const handedIn = attempts.filter((a) => a.submittedAt);
        const total = quiz.questions.length;
        return {
          id: quiz.id,
          session_id: quiz.sessionId,
          class_name: className(session?.classId),
          title: quiz.title,
          kind: quiz.kind,
          status: quiz.status === "OPEN" ? ("open" as const) : ("closed" as const),
          opened_at: quiz.openedAt.toISOString(),
          question_count: total,
          joined: session?.participants.length ?? 0,
          started: attempts.length,
          submitted: handedIn.length,
          average_percent: total && handedIn.length ? round((handedIn.reduce((sum, a) => sum + (a.score ?? 0), 0) / handedIn.length / total) * 100, 1) : null,
        };
      });

      const hardest_questions = [...group(answers, (a) => `${a.quiz.quiz.id}:${a.question.id}`).values()]
        .map((rows) => {
          const { quiz, question, session, topic } = rows[0];
          const wrongRows = rows.filter((a) => !a.correct);
          const picks = new Map<string, number>();
          for (const a of wrongRows) if (a.choice) picks.set(a.choice, (picks.get(a.choice) ?? 0) + 1);
          const [topKey, topCount] = [...picks.entries()].sort((x, y) => y[1] - x[1])[0] ?? [];
          return {
            quiz_id: quiz.quiz.id,
            session_id: quiz.quiz.sessionId,
            quiz_title: quiz.quiz.title,
            class_name: className(session?.classId),
            topic,
            question_id: question.id,
            question: question.question,
            answer: question.answer,
            answer_text: textOf(question, question.answer),
            answered: rows.length,
            wrong: wrongRows.length,
            correct_rate: rate(rows.length - wrongRows.length, rows.length)!,
            wrong_rate: rate(wrongRows.length, rows.length)!,
            low_sample: rows.length < LOW_SAMPLE,
            material_title: session?.materialTitle ?? null,
            page: PAGE_LABEL.test(topic) ? topic : null,
            top_wrong: topKey ? { key: topKey, text: textOf(question, topKey) ?? "", count: topCount! } : null,
            missed_by: wrongRows.map((a) => nameOf(a.attempt)),
          };
        })
        .filter((q) => q.wrong > 0)
        .sort((a, b) => wilsonLower(b.wrong, b.answered) - wilsonLower(a.wrong, a.answered) || b.wrong - a.wrong || b.answered - a.answered)
        .slice(0, HARDEST_LIMIT);

      const topics = [...group(answers, (a) => a.topic).entries()]
        .map(([topic, rows]) => {
          const perStudent = group(rows, (a) => a.attempt.studentId);
          const material_title = rows[0].session?.materialTitle ?? null;
          return {
            topic,
            label: topicLabel(topic, material_title),
            material_title,
            questions: new Set(rows.map((a) => `${a.quiz.quiz.id}:${a.question.id}`)).size,
            answered: rows.length,
            wrong: rows.filter((a) => !a.correct).length,
            correct_rate: correctRate(rows),
            // a student who got half or more of this part wrong
            struggling_students: [...perStudent.values()].filter((own) => (correctRate(own) ?? 1) < 0.5).length,
            sample_questions: [...new Set(rows.map((a) => str(a.question.question, 200)).filter(Boolean))].slice(0, 2),
          };
        })
        .sort((a, b) => wilsonLower(b.wrong, b.answered) - wilsonLower(a.wrong, a.answered) || b.wrong - a.wrong);

      // students: everyone who joined a recent session (or took a quiz in one)
      const joinedSessions = new Map<string, Set<string>>();
      const studentInfo = new Map<string, { name: string; username: string | null; classId: string | undefined }>();
      for (const s of activity.sessions) {
        for (const p of s.participants) {
          joinedSessions.set(p.studentId, (joinedSessions.get(p.studentId) ?? new Set()).add(s.id));
          studentInfo.set(p.studentId, { name: p.name ?? p.username ?? "Siswa", username: p.username, classId: s.classId });
        }
      }
      for (const { quiz, attempts } of activity.quizzes) {
        for (const a of attempts) {
          if (!studentInfo.has(a.studentId)) studentInfo.set(a.studentId, { name: nameOf(a), username: a.studentUsername, classId: sessionById.get(quiz.sessionId)?.classId });
        }
      }
      const byStudent = group(answers, (a) => a.attempt.studentId);
      const students = [...studentInfo.entries()]
        .map(([studentId, info]) => {
          const own = byStudent.get(studentId) ?? [];
          const wrong = own.filter((a) => !a.correct);
          const topicRates = [...group(own, (a) => a.topic).entries()].map(([topic, rows]) => ({ topic, rate: correctRate(rows) ?? 1, wrong: rows.filter((a) => !a.correct).length }));
          const weakest = topicRates.filter((t) => t.wrong > 0).sort((a, b) => a.rate - b.rate || b.wrong - a.wrong)[0];
          return {
            student_id: studentId,
            name: info.name,
            username: info.username,
            class_name: className(info.classId),
            sessions_joined: joinedSessions.get(studentId)?.size ?? 0,
            class_sessions: started.filter((s) => s.classId === info.classId).length,
            quizzes_taken: new Set(own.map((a) => a.quiz.quiz.id)).size,
            answered: own.length,
            correct: own.length - wrong.length,
            correct_rate: correctRate(own),
            weakest_topic: weakest?.topic ?? null,
            missed: [...wrong]
              .sort((a, b) => b.quiz.quiz.openedAt.getTime() - a.quiz.quiz.openedAt.getTime() || a.question.id - b.question.id)
              .slice(0, MISSED_LIMIT)
              .map((a) => ({
                quiz_title: a.quiz.quiz.title,
                question: a.question.question,
                topic: a.topic,
                picked: a.choice,
                picked_text: a.choice ? textOf(a.question, a.choice) : null,
                answer: a.question.answer,
                answer_text: textOf(a.question, a.question.answer),
              })),
          };
        })
        .sort((a, b) => (a.correct_rate ?? 2) - (b.correct_rate ?? 2) || b.answered - a.answered)
        .slice(0, STUDENT_LIMIT);

      const participation = started.flatMap((s) => (participationOf(s) === null ? [] : [participationOf(s)!]));
      return {
        generated_at: now.toISOString(),
        window: { sessions: SESSION_WINDOW },
        totals: {
          classes: activity.classes.length,
          students: activity.classes.reduce((sum, c) => sum + c.studentCount, 0),
          sessions: started.length,
          live_sessions: activity.sessions.filter((s) => s.status !== "ENDED").length,
          quizzes: activity.quizzes.length,
          submissions: activity.quizzes.reduce((sum, q) => sum + q.attempts.filter((a) => a.submittedAt).length, 0),
          participation_rate: mean(participation),
          correct_rate: correctRate(answers),
        },
        classes,
        sessions,
        quizzes,
        hardest_questions,
        topics,
        students,
      };
}

export function createTeacherInsightsService(repository: TeacherInsightsRepository, now: () => Date = () => new Date()): TeacherInsightsService {
  const teacherOnly = (auth: AuthContext) => {
    if (auth.kind !== "teacher") throw new AppError(403, "forbidden", "You do not have access to this resource");
  };
  /** The class, if this teacher teaches it (an admin sees every class). */
  const ownClass = async (auth: AuthContext, classId: string) => {
    teacherOnly(auth);
    const cls = await repository.findClass(classId);
    if (!cls || (auth.role !== "ADMIN" && cls.teacherId !== auth.userId)) throw new AppError(404, "class_not_found", "Class not found");
    return cls;
  };

  /** The session, if this teacher owns it (an admin sees every session). */
  const ownSession = async (auth: AuthContext, sessionId: string) => {
    teacherOnly(auth);
    const session = await repository.findSession(sessionId);
    if (!session || (auth.role === "TEACHER" && session.teacherId !== auth.userId)) throw sessionNotFound();
    return session;
  };

  const classView = async (auth: AuthContext, classId: string): Promise<ClassInsights> => {
    const cls = await ownClass(auth, classId);
    const [activity, roster] = await Promise.all([repository.loadActivity(null, SESSION_WINDOW, { classId }), repository.listRoster(classId)]);
    const summary = summarize(activity, now());
    const started = activity.sessions.filter((s) => s.startedAt !== null || s.status !== "LOBBY");
    const columns = started.slice(0, ATTENDANCE_LIMIT).reverse();
    const attendance = {
      sessions: columns.map((s) => ({ id: s.id, date: (s.startedAt ?? s.createdAt).toISOString(), material_title: s.materialTitle, status: s.status })),
      students: roster
        .map((st) => {
          const present = columns.map((s) => s.participants.some((p) => p.studentId === st.id));
          const attended = present.filter(Boolean).length;
          return { student_id: st.id, name: st.name ?? st.username ?? "Siswa", username: st.username, present, attended, rate: rate(attended, columns.length) };
        })
        .sort((a, b) => (a.rate ?? 2) - (b.rate ?? 2) || a.name.localeCompare(b.name)),
    };
    // students on the roster who never joined a session still belong in the class's list
    const listed = new Set(summary.students.map((s) => s.student_id));
    const absent = roster
      .filter((st) => !listed.has(st.id))
      .map((st) => ({
        student_id: st.id,
        name: st.name ?? st.username ?? "Siswa",
        username: st.username,
        class_name: cls.name,
        sessions_joined: 0,
        class_sessions: started.length,
        quizzes_taken: 0,
        answered: 0,
        correct: 0,
        correct_rate: null,
        weakest_topic: null,
        missed: [],
      }));
    return {
      ...summary,
      students: [...summary.students, ...absent],
      class: { id: cls.id, name: cls.name, student_count: roster.length },
      attendance,
    };
  };

  const loadSessionView = async (session: { id: string; classId: string; status: InsightSession["status"] }): Promise<SessionInsights> => {
    const [activity, roster, latest] = await Promise.all([
      repository.loadActivity(null, 1, { classId: session.classId, sessionId: session.id }),
      repository.listRoster(session.classId),
      repository.latestReport(session.id),
    ]);
    const summary = summarize(activity, now());
    const cls = activity.classes[0];
    const row = activity.sessions.find((s) => s.id === session.id) ?? activity.sessions[0];
    const joined = new Set(row?.participants.map((p) => p.studentId) ?? []);
    const absent = roster
      .filter((st) => !joined.has(st.id))
      .map((st) => ({ student_id: st.id, name: st.name ?? st.username ?? "Siswa" }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return {
      ...summary,
      class: { id: cls?.id ?? session.classId, name: cls?.name ?? "Kelas", student_count: roster.length },
      session: {
        id: session.id,
        date: (row ? (row.startedAt ?? row.createdAt) : now()).toISOString(),
        material_title: row?.materialTitle ?? null,
        status: row?.status ?? session.status,
      },
      absent,
      report: latest ? reportView(latest) : null,
    };
  };

  const sessionView = async (auth: AuthContext, sessionId: string): Promise<SessionInsights> => {
    const session = await ownSession(auth, sessionId);
    return loadSessionView(session);
  };

  return {
    async overview(auth) {
      teacherOnly(auth);
      return summarize(await repository.loadActivity(auth.role === "ADMIN" ? null : auth.userId, SESSION_WINDOW), now());
    },
    classView,
    sessionView,
    async requestFeedback(auth, sessionId) {
      const session = await ownSession(auth, sessionId);
      if (session.status !== "ENDED") throw new AppError(409, "session_not_ended", "The session has not ended yet");
      const view = await loadSessionView(session);
      const latest = view.report;
      if (latest?.status === "pending" && now().getTime() - new Date(latest.created_at).getTime() < PENDING_FOR_MS) return { report: latest };
      if (view.totals.submissions === 0) throw new AppError(409, "no_results", "This session has no handed-in quizzes to analyse");
      const created = await repository.createReport({ sessionId: session.id, classId: session.classId, teacherId: auth.userId, input: reportInput(view) });
      return { report: reportView(created) };
    },
    async feedback(auth, sessionId) {
      await ownSession(auth, sessionId);
      const latest = await repository.latestReport(sessionId);
      return { report: latest ? reportView(latest) : null };
    },
  };
}
