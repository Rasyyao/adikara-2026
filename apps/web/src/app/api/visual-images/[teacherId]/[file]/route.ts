import type { NextRequest } from "next/server";
import { apiRaw } from "@/lib/api/client";
import { getToken } from "@/lib/auth/cookie";
import { isUuid } from "@/lib/validation/auth";

const FILE_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$/;

const FALLBACK_CONTENT_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
};

function problem(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

/** Streams a generated visual image from the API over a same-origin URL. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ teacherId: string; file: string }> }) {
  const { teacherId, file } = await params;
  const match = FILE_PATTERN.exec(file);
  if (!isUuid(teacherId) || !match) return problem(400, "validation_error", "Invalid image path");

  const token = await getToken();
  if (!token) return problem(401, "unauthorized", "Not logged in");

  let upstream: Response;
  try {
    upstream = await apiRaw(`/visual-images/${teacherId}/${file}`, token, request.signal);
  } catch {
    return problem(502, "network_error", "Could not reach the API");
  }

  if (!upstream.ok || !upstream.body) {
    const body = await upstream.json().catch(() => null);
    return Response.json(body ?? { error: { code: "unknown_error", message: "Could not load the image" } }, { status: upstream.status });
  }

  const fallbackType = FALLBACK_CONTENT_TYPES[match[1]] ?? "application/octet-stream";
  return new Response(upstream.body, {
    status: 200,
    headers: {
      "Content-Type": upstream.headers.get("Content-Type") || fallbackType,
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
