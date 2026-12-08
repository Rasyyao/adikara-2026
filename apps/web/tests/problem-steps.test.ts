import { describe, expect, it } from "vitest";
import {
  PROBLEM_STEPS,
  nextStepLine,
  problemChips,
  problemSteps,
  summaryIssues,
} from "@/components/problems/problem-steps";

describe("PROBLEM_STEPS", () => {
  it("mendaftar 4 langkah penyusunan soal secara berurutan", () => {
    expect(PROBLEM_STEPS.map((s) => s.key)).toEqual(["story", "spec", "key", "ready"]);
    expect(PROBLEM_STEPS.map((s) => s.label)).toEqual(["Isi soal", "Fungsi & contoh", "Kunci & uji", "Siap"]);
  });
});

describe("problemSteps", () => {
  it("menandai langkah 1 sebagai aktif ketika seluruh bagian belum lengkap", () => {
    const steps = problemSteps({
      issues: ["story_missing", "prompt_missing", "function_missing"],
      status: "draft",
      tested: false,
    });
    expect(steps.map((s) => s.state)).toEqual(["current", "todo", "todo", "todo"]);
  });

  it("menandai langkah 1 selesai dan langkah 2 aktif jika fungsi atau kasus uji belum lengkap", () => {
    for (const code of ["function_missing", "tests_missing", "examples_missing"]) {
      const steps = problemSteps({ issues: [code], status: "draft", tested: false });
      expect(steps.map((s) => s.state)).toEqual(["done", "current", "todo", "todo"]);
    }
  });

  it("menahan langkah 3 sebagai aktif saat key_failing meskipun sudah pernah diuji", () => {
    const steps = problemSteps({ issues: ["key_failing"], status: "draft", tested: true });
    expect(steps.map((s) => s.state)).toEqual(["done", "done", "current", "todo"]);
  });

  it("menandai langkah 3 sebagai aktif saat draf tanpa masalah tetapi belum diuji", () => {
    const steps = problemSteps({ issues: [], status: "draft", tested: false });
    expect(steps.map((s) => s.state)).toEqual(["done", "done", "current", "todo"]);
  });

  it("menandai langkah 4 sebagai aktif saat draf tanpa masalah dan sudah diuji", () => {
    const steps = problemSteps({ issues: [], status: "draft", tested: true });
    expect(steps.map((s) => s.state)).toEqual(["done", "done", "done", "current"]);
  });

  it("menandai seluruh langkah selesai ketika status soal siap", () => {
    const steps = problemSteps({ issues: [], status: "ready", tested: false });
    expect(steps.map((s) => s.state)).toEqual(["done", "done", "done", "done"]);
  });
});

describe("problemChips", () => {
  it("menampilkan blok bebas, jumlah contoh, tes tersembunyi, dan JavaScript saat aktif", () => {
    expect(
      problemChips({
        modes: { blocks: true, code: true },
        examples: 2,
        hidden_tests: 3,
      }),
    ).toEqual(["Blok bebas", "2 contoh", "3 tes tersembunyi", "JavaScript"]);
  });

  it("menyembunyikan label JavaScript saat mode kode tidak aktif", () => {
    expect(
      problemChips({
        modes: { blocks: true, code: false },
        examples: 2,
        hidden_tests: 3,
      }),
    ).toEqual(["Blok bebas", "2 contoh", "3 tes tersembunyi"]);
  });

  it("menangani soal yang hanya punya contoh atau belum punya kasus uji", () => {
    expect(
      problemChips({
        modes: { blocks: true, code: false },
        examples: 1,
        hidden_tests: 0,
      }),
    ).toEqual(["Blok bebas", "1 contoh"]);
    expect(
      problemChips({
        modes: { blocks: false, code: false },
        examples: 0,
        hidden_tests: 0,
      }),
    ).toEqual(["Belum ada kasus uji"]);
    expect(
      problemChips({
        modes: { blocks: false, code: true },
        examples: 0,
        hidden_tests: 0,
      }),
    ).toEqual(["Belum ada kasus uji", "JavaScript"]);
  });
});

describe("nextStepLine", () => {
  it("menyebutkan bagian pertama yang masih kurang untuk kode masalah v2", () => {
    expect(nextStepLine("draft", ["story_missing", "prompt_missing"])).toBe("Draf · lengkapi cerita");
    expect(nextStepLine("draft", ["prompt_missing"])).toBe("Draf · lengkapi tugas");
    expect(nextStepLine("draft", ["function_missing"])).toBe("Draf · lengkapi fungsi");
    expect(nextStepLine("draft", ["tests_missing"])).toBe("Draf · lengkapi kasus uji");
    expect(nextStepLine("draft", ["examples_missing"])).toBe("Draf · lengkapi contoh & tes tersembunyi");
    expect(nextStepLine("draft", ["key_failing"])).toBe("Draf · lengkapi kunci jawaban");
  });

  it("mengarahkan guru untuk menguji lalu menandai siap saat tidak ada masalah", () => {
    expect(nextStepLine("draft", [])).toBe("Draf · uji lalu tandai siap");
    expect(nextStepLine("draft", 0)).toBe("Draf · uji lalu tandai siap");
  });

  it("menangani hitungan angka dari ringkasan daftar soal", () => {
    expect(nextStepLine("draft", 2)).toBe("Draf · lengkapi 2 bagian lagi");
    expect(nextStepLine("draft", summaryIssues({ story: "", issues: 2 }))).toBe("Draf · lengkapi cerita");
    expect(nextStepLine("draft", summaryIssues({ story: "Ada cerita", issues: 1 }))).toBe("Draf · lengkapi 1 bagian lagi");
    expect(nextStepLine("draft", summaryIssues({ story: "Ada cerita", issues: 0 }))).toBe("Draf · uji lalu tandai siap");
  });

  it("memberi tahu guru untuk mengirim dari sesi langsung saat soal siap", () => {
    expect(nextStepLine("ready", [])).toBe("Siap · kirim dari sesi langsung");
    expect(nextStepLine("ready", 0)).toBe("Siap · kirim dari sesi langsung");
  });
});
