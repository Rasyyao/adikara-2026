-- AlterTable
ALTER TABLE "class_reports" ADD COLUMN     "session_id" UUID;

-- CreateIndex
CREATE INDEX "class_reports_session_id_created_at_idx" ON "class_reports"("session_id", "created_at");

-- AddForeignKey
ALTER TABLE "class_reports" ADD CONSTRAINT "class_reports_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "class_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
