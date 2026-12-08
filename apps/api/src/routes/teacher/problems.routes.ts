import { requireAuth } from "../../http/middleware/authenticate.js";
import { parseUuidParam } from "../../http/validators/shared/common.js";
import { parseCheck, parseGenerate, parseMaterialQuery, parseNewProblem, parseProblemStatus, parseProblemUpdate, parseRegenerate } from "../../http/validators/teacher/problem.js";
import { MAX_GENERATE, type TeacherProblemService } from "../../services/teacher/problem.service.js";
import { errorDoc } from "../docs-helpers.js";
import type { RouteGroup } from "../types.js";

const NOT_FOUND = errorDoc("problem_not_found", "No such problem, or it belongs to another teacher.", "Problem not found");
const MATERIAL_NOT_FOUND = errorDoc("material_not_found", "No such material (chat), or it belongs to another teacher.", "Material not found");
const GENERATING = errorDoc("problem_generating", "The AI is still writing this problem; wait until `generation` is no longer `pending`.", "The AI is still writing this problem");
const CHALLENGE_EXAMPLE = {
  prompt: "Buat fungsi untuk menghitung total langkah robot mengelilingi taman.",
  hint: "Kalikan jumlah sisi dengan panjang tiap sisi.",
  toolbox: ["variabel", "matematika", "logika", "jika", "ulangi"],
  blockKey: null,
  allowCode: true,
  code: {
    fn: "langkahKeBendera",
    params: ["sisi", "panjang"],
    starter: "function langkahKeBendera(sisi, panjang) {\n  \n}\n",
    reference: "function langkahKeBendera(sisi, panjang) {\n  return sisi * panjang;\n}\n",
    tests: [
      { args: [4, 3], expected: 12, example: true },
      { args: [3, 5], expected: 15, example: false },
    ],
  },
};

export function teacherProblemRoutes(service: TeacherProblemService): RouteGroup {
  return {
    role: "teacher",
    feature: "problems",
    description:
      "Problem-solving drafts: a story and one challenge, solved by building a function with Blockly blocks (and optionally JavaScript). " +
      "Answers are graded server-side against input → output test cases (some shown as examples, others hidden).",
    routes: [
      {
        method: "get",
        path: "/problems",
        access: "staff",
        handler: async (req, res) => {
          res.json(await service.list(requireAuth(req), parseMaterialQuery(req.query.material)));
        },
        doc: {
          summary: "My problem drafts",
          description:
            "Newest change first; an admin gets every teacher's. `issues` counts what is unfinished; `answer_blocks` counts the legacy answer key; " +
            "`examples` and `hidden_tests` count visible example tests and hidden tests; `modes` says blocks and/or code; " +
            "`material` is the material it belongs to; `generation` is `pending` while the AI writes it and `failed` when it could not.",
          query: [{ name: "material", description: "Only this material's problems (its chat id), or `none` for those without one.", schema: { type: "string" } }],
          responses: { 200: { description: "The problems", schema: { type: "object" } } },
        },
      },
      {
        method: "get",
        path: "/problems/materials",
        access: "staff",
        handler: async (req, res) => {
          res.json(await service.materials(requireAuth(req)));
        },
        doc: {
          summary: "Materials to make problems from",
          description: "The caller's materials (chats), newest first: files read (`ready_files`), files still being read (`pending_files`) and how many problems belong to each.",
          responses: { 200: { description: "The materials", schema: { type: "object" } } },
        },
      },
      {
        method: "post",
        path: "/problems/generate",
        access: "staff",
        handler: async (req, res) => {
          res.status(202).json(await service.generate(requireAuth(req), parseGenerate(req.body, MAX_GENERATE)));
        },
        doc: {
          summary: "Let the AI draft problems from a material",
          description:
            `Creates 1-${MAX_GENERATE} drafts with \`generation: "pending"\` and queues one \`generate_problem\` job each. The worker reads the whole ` +
            "material and fills in the story and the challenge; poll the problem until `generation` is null (done) or `failed` (`generation_error` says why). " +
            "`focus` narrows it to a topic of the material.",
          requestBody: { schema: { type: "object", required: ["material_id"] }, example: { material_id: "6f1c2a4e-1b7d-4c55-9a51-0f1f2b3c4d5e", focus: "perulangan for", count: 2 } },
          responses: {
            202: { description: "The pending drafts", schema: { type: "object" } },
            404: MATERIAL_NOT_FOUND,
            409: errorDoc("material_not_ready", "No file of the material has been read yet; `details.pending_files` counts those still being read.", "The material has no file that has been read yet"),
          },
        },
      },
      {
        method: "post",
        path: "/problems",
        access: "staff",
        handler: async (req, res) => {
          res.status(201).json(await service.create(requireAuth(req), parseNewProblem(req.body)));
        },
        doc: {
          summary: "Start a problem draft",
          description: "Starts with a default instruction, no blocks and no JavaScript task yet.",
          requestBody: { schema: { type: "object", required: ["title"] }, example: { title: "Robot ke bendera", story: "Robot harus sampai ke bendera tanpa menabrak batu." } },
          responses: { 201: { description: "The new draft", schema: { type: "object" } } },
        },
      },
      {
        method: "get",
        path: "/problems/:id",
        access: "staff",
        handler: async (req, res) => {
          res.json(await service.get(requireAuth(req), parseUuidParam(req.params.id, "id")));
        },
        doc: {
          summary: "A problem with its answer key",
          description:
            "The challenge with its `toolbox`, optional `blockKey`, `allowCode` and `code` (function signature, starter/reference and `tests` with `example`). " +
            "`issues` lists what is unfinished (`story_missing`, `prompt_missing`, `function_missing`, `tests_missing`, `examples_missing`, `key_failing`).",
          responses: { 200: { description: "The problem", schema: { type: "object" } }, 404: NOT_FOUND },
        },
      },
      {
        method: "put",
        path: "/problems/:id",
        access: "staff",
        handler: async (req, res) => {
          res.json(await service.update(requireAuth(req), parseUuidParam(req.params.id, "id"), parseProblemUpdate(req.body)));
        },
        doc: {
          summary: "Save a problem draft",
          description:
            "Replaces title, story and the challenge (`toolbox`, optional `blockKey`, `allowCode`, and `code` with `tests[].example`). " +
            "`material_id` moves it to another material (null: none; left out: unchanged). A ready problem saved with something unfinished goes back to draft.",
          requestBody: { schema: { type: "object", required: ["title", "challenge"] }, example: { title: "Robot ke bendera", story: "…", challenge: CHALLENGE_EXAMPLE } },
          responses: { 200: { description: "The saved problem", schema: { type: "object" } }, 404: NOT_FOUND, 409: GENERATING },
        },
      },
      {
        method: "post",
        path: "/problems/:id/status",
        access: "staff",
        handler: async (req, res) => {
          res.json(await service.setStatus(requireAuth(req), parseUuidParam(req.params.id, "id"), parseProblemStatus(req.body)));
        },
        doc: {
          summary: "Mark a problem ready, or back to draft",
          requestBody: { schema: { type: "object", required: ["status"] }, example: { status: "ready" } },
          responses: {
            200: { description: "The problem", schema: { type: "object" } },
            404: NOT_FOUND,
            409: errorDoc("problem_incomplete", "Something is unfinished; `details.issues` says what.", "The problem is not finished"),
          },
        },
      },
      {
        method: "post",
        path: "/problems/:id/regenerate",
        access: "staff",
        handler: async (req, res) => {
          const { focus } = parseRegenerate(req.body);
          res.status(202).json(await service.regenerate(requireAuth(req), parseUuidParam(req.params.id, "id"), focus));
        },
        doc: {
          summary: "Let the AI make a problem again",
          description: "For a problem that belongs to a material: replaces its story and challenge with a new AI draft. `focus` left out keeps the previous one.",
          requestBody: { schema: { type: "object" }, example: { focus: "percabangan" } },
          responses: {
            202: { description: "The pending draft", schema: { type: "object" } },
            404: NOT_FOUND,
            409: errorDoc("problem_without_material", "Not attached to a material, the material has no read file (`material_not_ready`), or the AI is still writing it (`problem_generating`).", "Only a problem that belongs to a material can be made by the AI"),
          },
        },
      },
      {
        method: "post",
        path: "/problems/:id/duplicate",
        access: "staff",
        handler: async (req, res) => {
          res.status(201).json(await service.duplicate(requireAuth(req), parseUuidParam(req.params.id, "id")));
        },
        doc: {
          summary: "Copy a problem",
          description: "The copy is a draft owned by the caller.",
          requestBody: { schema: { type: "object" }, example: {}, description: "No body needed." },
          responses: { 201: { description: "The copy", schema: { type: "object" } }, 404: NOT_FOUND },
        },
      },
      {
        method: "delete",
        path: "/problems/:id",
        access: "staff",
        handler: async (req, res) => {
          await service.remove(requireAuth(req), parseUuidParam(req.params.id, "id"));
          res.status(204).end();
        },
        doc: { summary: "Delete a problem", responses: { 204: { description: "Deleted" }, 404: NOT_FOUND } },
      },
      {
        method: "post",
        path: "/problems/:id/check",
        access: "staff",
        handler: async (req, res) => {
          const { workspace } = parseCheck(req.body);
          res.json(await service.check(requireAuth(req), parseUuidParam(req.params.id, "id"), workspace));
        },
        doc: {
          summary: "Try the blocks as a student",
          description:
            "Grades a Blockly `workspace` against all test cases without saving anything. Returns `{ solved, errors, examples, hidden }` " +
            "with full per-case results for example tests and pass counts for hidden tests.",
          requestBody: { schema: { type: "object", required: ["workspace"] }, example: { workspace: { blocks: { languageVersion: 0, blocks: [] } } } },
          responses: {
            200: { description: "The grade result", schema: { type: "object" } },
            404: NOT_FOUND,
            409: errorDoc("mode_unavailable", "The problem has no function or test cases yet.", "This problem is not solved with blocks"),
          },
        },
      },
    ],
  };
}
