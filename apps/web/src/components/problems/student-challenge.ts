import type { Challenge, StudentChallenge, StudentExample } from "@/lib/api/types";

/** Default toolbox groups enabled when a challenge does not specify any. */
export const DEFAULT_TOOLBOX: readonly string[] = ["variabel", "matematika", "logika", "jika", "ulangi"];

const defaultStarter = (fn: string, params: string[]) =>
  `function ${fn}(${params.join(", ")}) {\n  // tulis kodemu di sini\n  \n}\n`;

/**
 * Converts a teacher's full Challenge into the student-facing v2 StudentChallenge:
 * - examples = tests flagged with `example: true`, or the first 2 tests if none are flagged
 * - hidden_tests = remaining test count
 * - toolbox = challenge.toolbox or DEFAULT_TOOLBOX when empty/absent
 */
export function asStudentChallenge(challenge: Challenge): StudentChallenge {
  const fn = challenge.code?.fn ?? "selesaikan";
  const params = challenge.code?.params ? [...challenge.code.params] : [];
  const tests = challenge.code?.tests ?? [];

  const flagged = tests.filter((t) => t.example === true);
  const picked = flagged.length > 0 ? flagged : tests.slice(0, 2);
  const examples: StudentExample[] = picked.map((t) => ({
    args: t.args,
    expected: t.expected,
  }));
  const hidden_tests = Math.max(0, tests.length - examples.length);

  const toolbox =
    challenge.toolbox && challenge.toolbox.length > 0 ? [...challenge.toolbox] : [...DEFAULT_TOOLBOX];
  const allow_code = challenge.allowCode !== undefined ? Boolean(challenge.allowCode) : challenge.code !== null;
  const starter = challenge.code?.starter ?? defaultStarter(fn, params);

  return {
    prompt: challenge.prompt,
    hint: challenge.hint,
    fn,
    params,
    examples,
    hidden_tests,
    toolbox,
    allow_code,
    starter,
  };
}
