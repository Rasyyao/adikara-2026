import request from "supertest";
import { describe, expect, it } from "vitest";
import { createObjectStorage } from "../../src/lib/storage.js";
import { buildTestApp } from "../helpers/app.js";
import { IDS } from "../helpers/fake-database.js";
import { ADMIN_AUTH, TEACHER_AUTH, auth, studentAuth } from "../helpers/sessions.js";

const FILE_UUID = "11111111-2222-4333-8444-555555555555";
const VISUAL_URL = (teacherId: string, file: string) => `/api/v1/visual-images/${teacherId}/${file}`;

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP_BYTES = Buffer.from("RIFF\x00\x00\x00\x00WEBP");

describe("shared · visual images (GET /api/v1/visual-images/:teacherId/:file)", () => {
  describe("success", () => {
    it.each([
      ["png", "image/png", PNG_BYTES],
      ["jpg", "image/jpeg", JPG_BYTES],
      ["webp", "image/webp", WEBP_BYTES],
    ] as const)("serves .%s with Content-Type %s, cache headers, and exact bytes", async (ext, contentType, bytes) => {
      const { app, storage } = await buildTestApp();
      const file = `${FILE_UUID}.${ext}`;
      await storage.put(`visuals/${IDS.teacher}/${file}`, bytes, contentType);

      const res = await request(app).get(VISUAL_URL(IDS.teacher, file)).set(auth(TEACHER_AUTH));

      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toBe(contentType);
      expect(res.headers["content-length"]).toBe(String(bytes.length));
      expect(res.headers["cache-control"]).toBe("private, max-age=31536000, immutable");
      expect(res.headers["x-content-type-options"]).toBe("nosniff");
      expect(res.headers["content-disposition"]).toBe("inline");
      expect(Buffer.from(res.body)).toEqual(bytes);
    });

    it("allows any authenticated account (teacher, admin, or student)", async () => {
      const { app, storage } = await buildTestApp();
      const file = `${FILE_UUID}.png`;
      await storage.put(`visuals/${IDS.teacher}/${file}`, PNG_BYTES, "image/png");

      for (const caller of [TEACHER_AUTH, ADMIN_AUTH, studentAuth("satu")]) {
        const res = await request(app).get(VISUAL_URL(IDS.teacher, file)).set(auth(caller));
        expect(res.status).toBe(200);
        expect(Buffer.from(res.body)).toEqual(PNG_BYTES);
      }
    });
  });

  describe("failure", () => {
    it("returns 404 image_not_found when the key does not exist in storage", async () => {
      const { app } = await buildTestApp();
      const res = await request(app).get(VISUAL_URL(IDS.teacher, `${FILE_UUID}.png`)).set(auth(TEACHER_AUTH));

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("image_not_found");
    });

    it.each([
      "%2e%2e%2fx.png",
      "..%2fx.png",
      "..x.png",
      "not-a-uuid.png",
      `${FILE_UUID}.gif`,
      `${FILE_UUID}.svg`,
      `${FILE_UUID}.PNG`,
      FILE_UUID,
    ])("returns 400 validation_error for invalid file name %s", async (badFile) => {
      const { app } = await buildTestApp();
      const res = await request(app).get(VISUAL_URL(IDS.teacher, badFile)).set(auth(TEACHER_AUTH));

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("validation_error");
      expect(res.body.error.message).toBe("Invalid file name");
    });

    it("returns 400 validation_error for an invalid teacherId", async () => {
      const { app } = await buildTestApp();
      const res = await request(app).get(VISUAL_URL("not-a-uuid", `${FILE_UUID}.png`)).set(auth(TEACHER_AUTH));

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("validation_error");
    });

    it("returns 401 without auth", async () => {
      const { app, storage } = await buildTestApp();
      const file = `${FILE_UUID}.png`;
      await storage.put(`visuals/${IDS.teacher}/${file}`, PNG_BYTES, "image/png");

      const res = await request(app).get(VISUAL_URL(IDS.teacher, file));

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("unauthenticated");
    });

    it("returns 503 when storage is not configured", async () => {
      const { app } = await buildTestApp({ storage: createObjectStorage(null) as never });
      const res = await request(app).get(VISUAL_URL(IDS.teacher, `${FILE_UUID}.png`)).set(auth(TEACHER_AUTH));

      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe("storage_unavailable");
    });
  });
});
