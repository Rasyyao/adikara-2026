import { randomUUID } from "node:crypto";
import type { ChatModelId } from "../../config/chat-models.js";
import { AppError } from "../../http/errors.js";
import type { ValidFile } from "../../http/validators/teacher/chat.js";
import type { ObjectStorage } from "../../lib/storage.js";
import type { AuthContext } from "../../types/auth.types.js";
import type { ChatRow, TeacherChatRepository } from "../../types/teacher/chat.types.js";
import {
  toChatView,
  toMaterialView,
  toMessageView,
  type ChatView,
  type MaterialView,
  type MessageView,
} from "./chat-views.js";

export const DEFAULT_CHAT_TITLE = "Percakapan baru";

/** A teacher's chats with the AI: create one, send text (and optionally a file), read the conversation. */
export interface TeacherChatService {
  create(auth: AuthContext, input: { title: string | null }): Promise<{ chat: ChatView }>;
  list(auth: AuthContext): Promise<{ items: ChatView[] }>;
  /** The teacher edits an AI reply (for example the mindmap in it). Only assistant messages can be edited. */
  editMessage(auth: AuthContext, chatId: string, messageId: string, content: string): Promise<{ message: MessageView }>;
  /** Stops the AI reply that is being written for this chat; the teacher's message stays. */
  stopReply(auth: AuthContext, chatId: string): Promise<void>;
  /** Deletes a chat, its messages and the files only it used. */
  remove(auth: AuthContext, chatId: string): Promise<void>;
  get(auth: AuthContext, chatId: string): Promise<{ chat: ChatView; materials: MaterialView[]; reply_pending: boolean }>;
  messages(auth: AuthContext, chatId: string, query: { limit: number; after?: string }): Promise<{ items: MessageView[]; reply_pending: boolean }>;
  material(auth: AuthContext, chatId: string, materialId: string): Promise<{ material: MaterialView; extracted_text: string | null }>;
  /** The stored file of a material, to show it to the teacher. */
  materialFile(auth: AuthContext, chatId: string, materialId: string): Promise<{ title: string; fileType: string; body: Buffer }>;
  send(
    auth: AuthContext,
    chatId: string,
    input: { text: string; file: ValidFile | null; model?: ChatModelId | null },
  ): Promise<{ message: MessageView; material: MaterialView | null; reply_pending: true }>;
}

export function createTeacherChatService(repository: TeacherChatRepository, storage: ObjectStorage): TeacherChatService {
  const assertStaff = (auth: AuthContext) => {
    if (auth.kind !== "teacher") throw new AppError(403, "forbidden", "You do not have access to this resource");
  };

  /** The chat, or 404 — also for another teacher's chat, so ids cannot be probed. An admin may open any chat. */
  const ownChat = async (auth: AuthContext, chatId: string): Promise<ChatRow> => {
    assertStaff(auth);
    const chat = await repository.findById(chatId);
    if (!chat || (auth.role === "TEACHER" && chat.teacherId !== auth.userId)) {
      throw new AppError(404, "chat_not_found", "Chat not found");
    }
    return chat;
  };

  return {
    async create(auth, { title }) {
      assertStaff(auth);
      return { chat: toChatView(await repository.create(auth.userId, title ?? DEFAULT_CHAT_TITLE)) };
    },

    async list(auth) {
      assertStaff(auth);
      const rows = await repository.list(auth.role === "ADMIN" ? null : auth.userId);
      return { items: rows.map(toChatView) };
    },

    async editMessage(auth, chatId, messageId, content) {
      const chat = await ownChat(auth, chatId);
      const row = await repository.updateAssistantContent(chat.id, messageId, content);
      if (!row) throw new AppError(404, "message_not_found", "Message not found");
      return { message: toMessageView(row) };
    },

    async stopReply(auth, chatId) {
      const chat = await ownChat(auth, chatId);
      await repository.cancelReply(chat.id);
    },

    async remove(auth, chatId) {
      const chat = await ownChat(auth, chatId);
      const keys = await repository.remove(chat.id);
      // the rows are gone; a file that cannot be removed now is only wasted space, not an error for the teacher
      await Promise.all(keys.map((key) => storage.remove(key).catch(() => {})));
    },

    async get(auth, chatId) {
      const chat = await ownChat(auth, chatId);
      const [materials, pending] = await Promise.all([repository.listMaterials(chat.id), repository.hasPendingReply(chat.id)]);
      return { chat: toChatView(chat), materials: materials.map(toMaterialView), reply_pending: pending };
    },

    async messages(auth, chatId, query) {
      const chat = await ownChat(auth, chatId);
      const [rows, pending] = await Promise.all([repository.listMessages(chat.id, query), repository.hasPendingReply(chat.id)]);
      return { items: rows.map(toMessageView), reply_pending: pending };
    },

    async material(auth, chatId, materialId) {
      const chat = await ownChat(auth, chatId);
      const row = await repository.findMaterial(chat.id, materialId);
      if (!row) throw new AppError(404, "material_not_found", "Material not found");
      return { material: toMaterialView(row), extracted_text: row.extractedText };
    },

    async materialFile(auth, chatId, materialId) {
      const chat = await ownChat(auth, chatId);
      const row = await repository.findMaterial(chat.id, materialId);
      if (!row) throw new AppError(404, "material_not_found", "Material not found");
      const body = await storage.get(row.filePath);
      if (!body) throw new AppError(404, "file_not_found", "The file is no longer in storage");
      return { title: row.title, fileType: row.fileType, body };
    },

    async send(auth, chatId, { text, file, model }) {
      const chat = await ownChat(auth, chatId);

      let key: string | null = null;
      if (file) {
        // the material belongs to the chat's owner, also when an admin sends it
        key = `materials/${chat.teacherId}/${randomUUID()}${file.extension}`;
        await storage.put(key, file.buffer, file.contentType);
      }

      try {
        const saved = await repository.addMessage({
          chatId: chat.id,
          content: text,
          material:
            file && key
              ? { teacherId: chat.teacherId, title: file.title, filePath: key, fileType: file.extension.slice(1) }
              : undefined,
          model: model ?? null,
        });
        return { message: toMessageView(saved.message), material: saved.material ? toMaterialView(saved.material) : null, reply_pending: true };
      } catch (err) {
        // nothing in the database points at the file, so do not leave it behind in storage
        if (key) await storage.remove(key).catch(() => {});
        throw err;
      }
    },
  };
}
