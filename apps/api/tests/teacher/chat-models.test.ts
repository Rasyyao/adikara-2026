import request from "supertest";
import { describe, expect, it } from "vitest";
import { CHAT_MODELS } from "../../src/config/chat-models.js";
import { buildTestApp } from "../helpers/app.js";
import { ADMIN_AUTH, TEACHER_AUTH, auth, studentAuth } from "../helpers/sessions.js";

describe("teacher chat models and model selection", () => {
  describe("GET /api/v1/chats/models", () => {
    it("returns the 3 models with exactly one default for teachers and admins", async () => {
      const { app } = await buildTestApp();
      const res = await request(app).get("/api/v1/chats/models").set(auth(TEACHER_AUTH));

      expect(res.status).toBe(200);
      expect(res.body.models).toEqual(
        CHAT_MODELS.map(({ id, label, description, default: isDefault }) => ({
          id,
          label,
          description,
          default: isDefault,
        })),
      );
      expect(res.body.models).toHaveLength(3);
      expect(res.body.models.filter((m: { default: boolean }) => m.default)).toHaveLength(1);

      const adminRes = await request(app).get("/api/v1/chats/models").set(auth(ADMIN_AUTH));
      expect(adminRes.status).toBe(200);
    });

    it("requires authentication (401) and refuses students (403)", async () => {
      const { app } = await buildTestApp();
      const unauth = await request(app).get("/api/v1/chats/models");
      expect(unauth.status).toBe(401);

      const student = await request(app).get("/api/v1/chats/models").set(auth(studentAuth("satu")));
      expect(student.status).toBe(403);
      expect(student.body.error.code).toBe("forbidden");
    });
  });

  describe("POST /api/v1/chats/:id/messages with model", () => {
    async function createChat() {
      const built = await buildTestApp();
      const created = await request(built.app).post("/api/v1/chats").set(auth(TEACHER_AUTH)).send({ title: "Uji model" });
      expect(created.status).toBe(201);
      return { ...built, chatId: created.body.chat.id as string };
    }

    it("forwards a chosen JSON model to the CHAT_REPLY job payload", async () => {
      const { app, db, chatId } = await createChat();
      const res = await request(app)
        .post(`/api/v1/chats/${chatId}/messages`)
        .set(auth(TEACHER_AUTH))
        .send({ text: "Jelaskan loop", model: "google/gemini-3.1-pro-preview" });

      expect(res.status).toBe(202);
      expect(db.jobs).toHaveLength(1);
      expect(db.jobs[0]).toMatchObject({
        type: "CHAT_REPLY",
        payload: { chatId, messageId: res.body.message.id, model: "google/gemini-3.1-pro-preview" },
      });
    });

    it("forwards a chosen multipart model field to the CHAT_REPLY job payload", async () => {
      const { app, db, chatId } = await createChat();
      const res = await request(app)
        .post(`/api/v1/chats/${chatId}/messages`)
        .set(auth(TEACHER_AUTH))
        .field("text", "Ringkas materi")
        .field("model", "gemini-3.5-flash-lite");

      expect(res.status).toBe(202);
      expect(db.jobs).toHaveLength(1);
      expect(db.jobs[0]).toMatchObject({
        type: "CHAT_REPLY",
        payload: { chatId, messageId: res.body.message.id, model: "gemini-3.5-flash-lite" },
      });
    });

    it("omits model from the CHAT_REPLY job payload when absent or empty", async () => {
      const { app, db, chatId } = await createChat();
      const res1 = await request(app).post(`/api/v1/chats/${chatId}/messages`).set(auth(TEACHER_AUTH)).send({ text: "Halo" });
      const res2 = await request(app).post(`/api/v1/chats/${chatId}/messages`).set(auth(TEACHER_AUTH)).send({ text: "Lagi", model: "" });

      expect(res1.status).toBe(202);
      expect(res2.status).toBe(202);
      expect(db.jobs[0].payload).toEqual({ chatId, messageId: res1.body.message.id });
      expect(db.jobs[0].payload).not.toHaveProperty("model");
      expect(db.jobs[1].payload).toEqual({ chatId, messageId: res2.body.message.id });
      expect(db.jobs[1].payload).not.toHaveProperty("model");
    });

    it("returns 400 validation_error for an unknown or non-string model and queues nothing", async () => {
      const { app, db, chatId } = await createChat();
      for (const model of ["gpt-4o", 123, true, ["gemini-3.8-flash"]]) {
        const res = await request(app).post(`/api/v1/chats/${chatId}/messages`).set(auth(TEACHER_AUTH)).send({ text: "Halo", model });
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe("validation_error");
        expect(res.body.error.details.fields.model).toMatch(/must be one of:/);
      }
      expect(db.jobs).toHaveLength(0);
      expect(db.chatMessages).toHaveLength(0);
    });
  });
});
