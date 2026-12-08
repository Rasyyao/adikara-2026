import { describe, expect, it } from "vitest";
import { buildOpenApi, tagOf } from "../../src/docs/openapi.js";
import { realRouteGroups } from "../helpers/route-groups.js";

const groups = realRouteGroups();
const spec = buildOpenApi(groups) as any;

/** Which tag each real endpoint sits under in Swagger. Written out so a change is a deliberate edit. */
const EXPECTED_TAGS: Record<string, string> = {
  "get /admin/teachers": "Admin · teachers",
  "post /admin/teachers": "Admin · teachers",
  "get /admin/teachers/{id}": "Admin · teachers",
  "patch /admin/teachers/{id}": "Admin · teachers",
  "delete /admin/teachers/{id}": "Admin · teachers",
  "get /admin/students": "Admin · students",
  "post /admin/students": "Admin · students",
  "get /admin/students/{id}": "Admin · students",
  "patch /admin/students/{id}": "Admin · students",
  "delete /admin/students/{id}": "Admin · students",
  "get /admin/classes": "Admin · classes",
  "post /admin/classes": "Admin · classes",
  "get /admin/classes/{id}": "Admin · classes",
  "patch /admin/classes/{id}": "Admin · classes",
  "delete /admin/classes/{id}": "Admin · classes",
  "post /auth/login": "Teacher · auth",
  "get /classes": "Teacher · classes",
  "get /classes/{id}": "Teacher · classes",
  "post /classes": "Teacher · classes",
  "patch /classes/{id}": "Teacher · classes",
  "delete /classes/{id}": "Teacher · classes",
  "post /classes/{id}/students": "Teacher · classes",
  "patch /classes/{id}/students/{studentId}": "Teacher · classes",
  "delete /classes/{id}/students/{studentId}": "Teacher · classes",
  "get /insights": "Teacher · insights",
  "get /insights/classes/{id}": "Teacher · insights",
  "get /insights/sessions/{id}": "Teacher · insights",
  "post /insights/sessions/{id}/feedback": "Teacher · insights",
  "get /insights/sessions/{id}/feedback": "Teacher · insights",
  "get /problems": "Teacher · problems",
  "post /problems": "Teacher · problems",
  "get /problems/materials": "Teacher · problems",
  "post /problems/generate": "Teacher · problems",
  "post /problems/{id}/regenerate": "Teacher · problems",
  "get /problems/{id}": "Teacher · problems",
  "put /problems/{id}": "Teacher · problems",
  "post /problems/{id}/status": "Teacher · problems",
  "post /problems/{id}/duplicate": "Teacher · problems",
  "delete /problems/{id}": "Teacher · problems",
  "post /problems/{id}/check": "Teacher · problems",
  "post /chats": "Teacher · chats",
  "get /chats": "Teacher · chats",
  "get /chats/models": "Teacher · chats",
  "get /chats/{id}": "Teacher · chats",
  "delete /chats/{id}": "Teacher · chats",
  "get /chats/{id}/messages": "Teacher · chats",
  "post /chats/{id}/messages": "Teacher · chats",
  "post /chats/{id}/stop": "Teacher · chats",
  "patch /chats/{id}/messages/{messageId}": "Teacher · chats",
  "get /chats/{id}/events": "Teacher · chats",
  "get /chats/{id}/materials/{materialId}": "Teacher · chats",
  "get /chats/{id}/materials/{materialId}/file": "Teacher · chats",
  "get /sessions": "Teacher · sessions",
  "post /sessions": "Teacher · sessions",
  "get /sessions/{id}": "Teacher · sessions",
  "get /sessions/{id}/board": "Teacher · sessions",
  "put /sessions/{id}/board": "Teacher · sessions",
  "put /sessions/{id}/material": "Teacher · sessions",
  "post /sessions/{id}/start": "Teacher · sessions",
  "post /sessions/{id}/lock": "Teacher · sessions",
  "post /sessions/{id}/end": "Teacher · sessions",
  "delete /sessions/{id}/participants/{studentId}": "Teacher · sessions",
  "get /sessions/{id}/attendance": "Teacher · sessions",
  "post /sessions/{id}/quizzes": "Teacher · sessions",
  "get /sessions/{id}/quizzes": "Teacher · sessions",
  "post /sessions/{id}/quizzes/{quizId}/close": "Teacher · sessions",
  "get /sessions/{id}/quizzes/{quizId}/results": "Teacher · sessions",
  "get /sessions/{id}/quizzes/{quizId}/export": "Teacher · sessions",
  "post /sessions/{id}/problems": "Teacher · sessions",
  "get /sessions/{id}/problems": "Teacher · sessions",
  "get /sessions/{id}/problems/{problemId}/results": "Teacher · sessions",
  "post /sessions/{id}/problems/{problemId}/close": "Teacher · sessions",
  "post /auth/student/login": "Student · auth",
  "post /sessions/join": "Student · sessions",
  "get /sessions/{id}/quizzes/{quizId}": "Student · sessions",
  "post /sessions/{id}/quizzes/{quizId}/attempt": "Student · sessions",
  "put /sessions/{id}/quizzes/{quizId}/attempt/answers": "Student · sessions",
  "post /sessions/{id}/quizzes/{quizId}/attempt/submit": "Student · sessions",
  "get /sessions/{id}/open-problems": "Student · sessions",
  "get /sessions/{id}/problems/{problemId}": "Student · sessions",
  "post /sessions/{id}/problems/{problemId}/check": "Student · sessions",
  "post /sessions/{id}/problems/{problemId}/code": "Student · sessions",
  "get /auth/me": "Shared · auth",
  "get /sessions/{id}/events": "Shared · sessions",
  "post /sessions/{id}/live": "Shared · sessions",
  "get /visual-images/{teacherId}/{file}": "Shared · visual-images",
};

describe("Swagger: endpoints are grouped by role", () => {
  it.each(Object.entries(EXPECTED_TAGS))("%s is under '%s'", (name, tag) => {
    const [method, path] = name.split(" ");
    expect(spec.paths[path][method].tags).toEqual([tag]);
  });

  it("covers every endpoint of the API", () => {
    const all = Object.entries<any>(spec.paths).flatMap(([path, item]) => Object.keys(item).map((m) => `${m} ${path}`));
    expect(all.sort()).toEqual(Object.keys(EXPECTED_TAGS).sort());
  });

  it("lists Admin tags first, then Teacher, Student and Shared", () => {
    const order = ["Admin", "Teacher", "Student", "Shared"];
    const labels: string[] = spec.tags.map((t: { name: string }) => t.name.split(" · ")[0]);
    expect(labels).toEqual([...labels].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
    expect(labels[0]).toBe("Admin");
  });

  it("every operation uses a declared tag, and every declared tag is used", () => {
    const declared = spec.tags.map((t: { name: string }) => t.name);
    const used = new Set<string>(Object.values<any>(spec.paths).flatMap((item) => Object.values<any>(item).flatMap((op) => op.tags)));
    expect([...used].sort()).toEqual([...declared].sort());
    expect(new Set(declared).size).toBe(declared.length);
  });

  it("states the role in the operation description and in x-role", () => {
    expect(spec.paths["/sessions/join"].post["x-role"]).toBe("student");
    expect(spec.paths["/sessions/join"].post.description).toContain("**For:** Student");
    expect(spec.paths["/sessions"].post.description).toContain("**For:** Teacher");
    expect(spec.paths["/admin/teachers"].post.description).toContain("**For:** Admin");
  });

  it("tagOf is the role label and the feature", () => {
    expect(tagOf({ role: "shared", feature: "auth", description: "", routes: [] })).toBe("Shared · auth");
  });

  it("every admin endpoint requires the admin access type", () => {
    for (const group of groups.filter((g) => g.role === "admin")) {
      for (const route of group.routes) expect(route.access, `${route.method} ${route.path}`).toBe("admin");
    }
  });

  it("no teacher or student endpoint is reachable by a looser role than its group says", () => {
    for (const group of groups) {
      for (const route of group.routes) {
        if (group.role === "student" && route.access !== "public") expect(route.access).toBe("student");
        if (group.role === "teacher" && route.access !== "public") expect(route.access).toBe("staff");
      }
    }
  });
});
