import type { PrismaClient } from "../../generated/prisma/client.js";
import type { StudentSessionRepository } from "../../types/student/session.types.js";
import { toParticipant, withStudent } from "../shared/session.repository.js";

export function createStudentSessionRepository(prisma: PrismaClient): StudentSessionRepository {
  return {
    async findStudentClassId(studentId) {
      const row = await prisma.student.findUnique({ where: { id: studentId }, select: { classId: true } });
      return row?.classId ?? null;
    },

    async findSessionByCode(code) {
      return prisma.classSession.findUnique({ where: { joinCode: code } });
    },

    async addParticipant(sessionId, studentId, joinedAt) {
      // ON CONFLICT DO NOTHING, so two tabs joining at the same moment still make one row (an upsert with `include` reads
      // first and then inserts, which fails on the unique key when both read before either wrote)
      await prisma.sessionParticipant.createMany({ data: [{ sessionId, studentId, joinedAt }], skipDuplicates: true });
      const row = await prisma.sessionParticipant.findUniqueOrThrow({
        where: { sessionId_studentId: { sessionId, studentId } },
        include: withStudent,
      });
      return toParticipant(row);
    },
  };
}
