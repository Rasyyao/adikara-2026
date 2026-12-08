import { describe, expect, it, vi } from "vitest";

// visual-card is a client component; its playback guard is pure, the React parts are not needed here
vi.mock("@/app/actions/chats", () => ({}));
vi.mock("@/app/actions/insights", () => ({}));

describe("samePlayback", () => {
  it("treats an equal playback as the same, so setting it again does not re-render (no update loop)", async () => {
    const { samePlayback } = await import("@/components/session/board/visual-card");
    const a = { target: "t", step: 2, playing: false };
    expect(samePlayback(a, { ...a })).toBe(true);
    expect(samePlayback(null, null)).toBe(true);
    expect(samePlayback(a, { ...a, step: 3 })).toBe(false);
    expect(samePlayback(a, { ...a, playing: true })).toBe(false);
    expect(samePlayback(a, { ...a, target: "u" })).toBe(false);
    expect(samePlayback(a, null)).toBe(false);
    expect(samePlayback(a, { ...a, speed: 2 })).toBe(false);
  });
});
