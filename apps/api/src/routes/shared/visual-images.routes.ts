import { AppError } from "../../http/errors.js";
import { parseUuidParam } from "../../http/validators/shared/common.js";
import type { ObjectStorage } from "../../lib/storage.js";
import { errorDoc } from "../docs-helpers.js";
import type { RouteGroup } from "../types.js";

const VISUAL_FILE_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$/;

const IMAGE_CONTENT_TYPES = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
} as const;

type ImageExtension = keyof typeof IMAGE_CONTENT_TYPES;

/** AI-generated visualization images stored under `visuals/{teacherId}/{file}` in object storage. */
export function visualImageRoutes(storage: ObjectStorage): RouteGroup {
  return {
    role: "shared",
    feature: "visual-images",
    description: "AI-generated visualization images stored by the worker, served for teacher chats and live session boards.",
    routes: [
      {
        method: "get",
        path: "/visual-images/:teacherId/:file",
        access: "authenticated",
        handler: async (req, res) => {
          const teacherId = parseUuidParam(req.params.teacherId, "teacherId");
          const file = req.params.file;
          const match = typeof file === "string" ? VISUAL_FILE_PATTERN.exec(file) : null;
          if (!match) throw new AppError(400, "validation_error", "Invalid file name");

          const body = await storage.get(`visuals/${teacherId}/${file}`);
          if (!body) throw new AppError(404, "image_not_found", "Image not found");

          const ext = match[1] as ImageExtension;
          res
            .status(200)
            .set({
              "Content-Type": IMAGE_CONTENT_TYPES[ext],
              "Content-Length": String(body.length),
              "Cache-Control": "private, max-age=31536000, immutable",
              "X-Content-Type-Options": "nosniff",
              "Content-Disposition": "inline",
            })
            .send(body);
        },
        doc: {
          summary: "An AI-generated picture of a visualization",
          description:
            "Streams an AI-generated visualization image from object storage. The Python worker writes these under " +
            "`visuals/{teacherId}/` and stores the key in the chat's visual JSON. Accessible to any logged-in account " +
            "because the image sits on a live board students see.",
          responses: {
            200: { description: "The image bytes", contentType: "application/octet-stream", schema: { type: "string", format: "binary" } },
            400: errorDoc("validation_error", "Malformed teacherId or file name.", "Invalid file name"),
            404: errorDoc("image_not_found", "The image does not exist in storage.", "Image not found"),
          },
        },
      },
    ],
  };
}
