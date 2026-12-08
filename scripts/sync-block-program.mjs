// Copies the block-program interpreter from the API (the canonical copy: the API build only compiles apps/api/src) to
// the web app, so grading on the server and the animation in the browser run the very same code.
// Run after editing apps/api/src/lib/block-program: `pnpm sync:block-program`. A web test fails if the copies differ.
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "apps/api/src/lib/block-program");
const to = join(root, "apps/web/src/lib/block-program");

rmSync(to, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
/**
 * The one difference between the copies: the API is Node ESM and writes relative imports as "./run.js"; the web bundler
 * (Turbopack) resolves them without an extension. The web test applies the same rewrite before comparing.
 */
export const forWeb = (source) => source.replace(/(from\s+["']\.\.?\/[^"']+)\.js(["'])/g, "$1$2");

for (const name of readdirSync(from).filter((f) => f.endsWith(".ts"))) {
  writeFileSync(join(to, name), forWeb(readFileSync(join(from, name), "utf8")));
  console.log(`copied ${name}`);
}
