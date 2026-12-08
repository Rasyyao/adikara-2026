import { describe, expect, it } from "vitest";
import { blankChallenge } from "../../src/lib/block-puzzle.js";
import { createTeacherProblemService } from "../../src/services/teacher/problem.service.js";
import type { AuthContext } from "../../src/types/auth.types.js";
import { createFakeProblemRepository } from "../helpers/fake-problem-repository.js";

const TEACHER: AuthContext = { userId: "teacher-1", role: "TEACHER", kind: "teacher" };

describe("ringkasan daftar soal guru", () => {
  it("menghitung jumlah contoh dan tes tersembunyi pada ringkasan daftar soal", async () => {
    const repo = createFakeProblemRepository(new Map(), new Map());
    const service = createTeacherProblemService(repo);

    // Soal dengan contoh dan tes tersembunyi eksplisit
    const withTests = await service.create(TEACHER, {
      title: "Nilai rapor",
      story: "Menentukan status nilai siswa.",
      chatId: null,
    });
    await service.update(TEACHER, withTests.problem.id, {
      title: "Nilai rapor",
      story: "Menentukan status nilai siswa.",
      challenge: {
        ...blankChallenge(),
        prompt: "Kembalikan status nilai.",
        allowCode: true,
        code: {
          fn: "statusNilai",
          params: ["nilai"],
          starter: "function statusNilai(nilai) {}\n",
          reference: 'function statusNilai(nilai) { return nilai >= 75 ? "tuntas" : "remedial"; }\n',
          tests: [
            { args: [80], expected: "tuntas", example: true },
            { args: [75], expected: "tuntas", example: true },
            { args: [74], expected: "remedial", example: false },
            { args: [0], expected: "remedial", example: false },
            { args: [100], expected: "tuntas", example: false },
          ],
        },
      },
    });

    // Soal kosong tanpa tugas fungsi (code: null)
    const empty = await service.create(TEACHER, {
      title: "Draf kosong",
      story: "",
      chatId: null,
    });

    const { items } = await service.list(TEACHER);
    const byId = new Map(items.map((item) => [item.id, item]));

    expect(byId.get(withTests.problem.id)).toMatchObject({
      examples: 2,
      hidden_tests: 3,
      answer_blocks: 0,
      modes: { blocks: true, code: true },
    });

    expect(byId.get(empty.problem.id)).toMatchObject({
      examples: 0,
      hidden_tests: 0,
      answer_blocks: 0,
      modes: { blocks: false, code: false },
    });
  });

  it("menampilkan soal lama yang ditandai siap tetapi belum punya kasus uji sebagai draf", async () => {
    const repo = createFakeProblemRepository(new Map(), new Map());
    const service = createTeacherProblemService(repo);
    const created = await service.create(TEACHER, { title: "Pintu otomatis", story: "Sensor pintu toko.", chatId: null });
    // status siap dari aturan lama, tanpa fungsi maupun kasus uji
    await repo.update(created.problem.id, { status: "ready" });

    const { problem } = await service.get(TEACHER, created.problem.id);
    expect(problem.status).toBe("draft");
    expect(problem.issues.map((i) => i.code)).toContain("function_missing");
    const { items } = await service.list(TEACHER);
    expect(items.find((i) => i.id === created.problem.id)?.status).toBe("draft");
  });
});
