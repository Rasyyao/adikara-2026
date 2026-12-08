import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gradeProgram, parseWorkspace } from "@/lib/block-program";

// The API grades block programs and the browser animates them; both must run the very same interpreter.
// apps/api/src/lib/block-program is the source; copy it with `pnpm sync:block-program` after editing it.
const api = join(__dirname, "../../api/src/lib/block-program");
const web = join(__dirname, "../src/lib/block-program");

describe("block-program copy", () => {
  it("is the API's interpreter (only the import paths written for the bundler)", () => {
    const files = readdirSync(api).filter((f) => f.endsWith(".ts")).sort();
    expect(readdirSync(web).filter((f) => f.endsWith(".ts")).sort()).toEqual(files);
    // the copies differ only in how relative imports are written ("./run.js" for Node ESM, "./run" for the bundler)
    const forWeb = (source: string) => source.replace(/(from\s+["']\.\.?\/[^"']+)\.js(["'])/g, "$1$2");
    for (const f of files) expect(readFileSync(join(web, f), "utf8"), `${f} differs: run pnpm sync:block-program`).toBe(forWeb(readFileSync(join(api, f), "utf8")));
  });

  it("loads in the web build and grades a program", () => {
    const ws = {
      blocks: { languageVersion: 0, blocks: [{ type: "nc_function", id: "f", extraState: { fn: "dobel", params: ["x"] }, inputs: { BODY: { block: { type: "nc_return", id: "r", inputs: { VALUE: { block: { type: "nc_arith", id: "a", fields: { OP: "MUL" }, inputs: { A: { block: { type: "nc_get", id: "g", fields: { VAR: { id: "vx" } } } }, B: { block: { type: "nc_number", id: "n", fields: { NUM: 2 } } } } } } } } } } }] },
      variables: [{ name: "x", id: "vx" }],
    };
    const { program, errors } = parseWorkspace(ws);
    expect(errors).toEqual([]);
    expect(gradeProgram(program!, [{ args: [3], expected: 6 }]).every((r) => r.pass)).toBe(true);
  });
});
