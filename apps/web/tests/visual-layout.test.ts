import { describe, expect, it } from "vitest";
import { boundsOf, labelFontOf, labelWidthOf, overlaps, wrapToWidth } from "@/components/session/board/geometry";
import type { BoardElement, BoxElement, ImageElement, PointsElement } from "@/components/session/board/types";
import { parseVisual, visualElements } from "@/components/session/board/visual";

const isBox = (e: BoardElement): e is BoxElement => e.type === "rectangle" || e.type === "ellipse" || e.type === "diamond";
const isNodeBox = (e: BoardElement): e is BoxElement => isBox(e) && Boolean(e.diagram?.node) && !e.diagram?.deco;
// numbered circles of the nodes; the legend's "Mulai / Selesai" ellipse is not one
const isBadge = (e: BoardElement): e is BoxElement =>
  e.type === "ellipse" && Boolean(e.diagram?.node) && e.diagram?.node !== "legend" && e.diagram?.deco === true;
const isPill = (e: BoardElement): e is BoxElement => e.type === "rectangle" && Boolean(e.diagram?.from) && e.diagram?.deco === true;
const isEdge = (e: BoardElement): e is PointsElement => e.type === "arrow" || e.type === "line";

describe("flow layout fixes", () => {
  it("lays out an if/else flow with z-order, reading-order badges, and non-overlapping nodes and pills", () => {
    const visual = parseVisual({
      type: "flow",
      title: "Bandingkan dua angka",
      nodes: [
        { id: "start", kind: "start", label: "Mulai" },
        { id: "init", kind: "step", label: "x = 5, y = 10" },
        { id: "dec", kind: "decision", label: "y > x?" },
        { id: "a", kind: "step", label: "Cetak y lebih besar" },
        { id: "b", kind: "step", label: "Cetak x lebih besar" },
        { id: "end", kind: "end", label: "Selesai" },
      ],
      edges: [
        { from: "start", to: "init" },
        { from: "init", to: "dec" },
        { from: "dec", to: "a", label: "Ya" },
        { from: "dec", to: "b", label: "Tidak" },
        { from: "a", to: "end" },
        { from: "b", to: "end" },
      ],
    });
    expect(visual).not.toBeNull();
    const els = visualElements(visual!);

    const nodes = els.filter(isNodeBox);
    const badges = els.filter(isBadge);
    const pills = els.filter(isPill);
    expect(nodes).toHaveLength(6);
    expect(badges).toHaveLength(6);
    expect(pills).toHaveLength(2);

    // no two node boxes overlap
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        expect(overlaps(boundsOf(nodes[i]), boundsOf(nodes[j]))).toBe(false);
      }
    }

    // every arrow/line comes before every node box
    const edgeIndices = els.flatMap((e, idx) => (isEdge(e) ? [idx] : []));
    const nodeIndices = els.flatMap((e, idx) => (isNodeBox(e) ? [idx] : []));
    expect(edgeIndices.length).toBeGreaterThan(0);
    expect(Math.max(...edgeIndices)).toBeLessThan(Math.min(...nodeIndices));

    // badges are numbered 1..n in (y, x) reading order
    const sortedNodes = [...nodes].sort((a, b) => a.y - b.y || a.x - b.x);
    const badgeLabels = sortedNodes.map((n) => badges.find((b) => b.diagram?.node === n.diagram?.node)?.label);
    expect(badgeLabels).toEqual(["1", "2", "3", "4", "5", "6"]);

    // no pill overlaps any node box or badge
    const obstacles = [...nodes, ...badges].map(boundsOf);
    for (const pill of pills) {
      const pb = boundsOf(pill);
      for (const obs of obstacles) {
        expect(overlaps(pb, obs)).toBe(false);
      }
    }
  });

  it("routes a countdown loop back edge into the decision side vertex and keeps operator label on one line", () => {
    const visual = parseVisual({
      type: "flow",
      title: "Hitung mundur",
      nodes: [
        { id: "start", kind: "start", label: "Mulai" },
        { id: "init", kind: "step", label: "i = 100" },
        { id: "dec", kind: "decision", label: "i >= 1?" },
        { id: "print", kind: "step", label: "cetak i" },
        { id: "sub", kind: "step", label: "i = i - 3" },
        { id: "end", kind: "end", label: "Selesai" },
      ],
      edges: [
        { from: "start", to: "init" },
        { from: "init", to: "dec" },
        { from: "dec", to: "print", label: "Ya" },
        { from: "print", to: "sub" },
        { from: "sub", to: "dec", label: "Ulangi" },
        { from: "dec", to: "end", label: "Tidak" },
      ],
    });
    expect(visual).not.toBeNull();
    const els = visualElements(visual!);

    const decBox = els.find((e): e is BoxElement => isNodeBox(e) && e.diagram?.node === "dec");
    expect(decBox).toBeDefined();

    const backEdge = els.find((e): e is PointsElement => e.type === "arrow" && e.diagram?.from === "sub" && e.diagram?.to === "dec");
    expect(backEdge).toBeDefined();

    const last = backEdge!.points[backEdge!.points.length - 1];
    const endX = backEdge!.x + last[0];
    const endY = backEdge!.y + last[1];
    const leftDist = Math.abs(endX - decBox!.x);
    const rightDist = Math.abs(endX - (decBox!.x + decBox!.width));
    expect(Math.min(leftDist, rightDist)).toBeLessThanOrEqual(1);
    expect(Math.abs(endY - (decBox!.y + decBox!.height / 2))).toBeLessThanOrEqual(1);

    const wrapped = wrapToWidth(decBox!.label ?? "", labelFontOf(decBox!), labelWidthOf(decBox!));
    expect(wrapped).toHaveLength(1);
  });
});

describe("comparison row alignment", () => {
  it("aligns the second point row across columns when one column has a long point", () => {
    const visual = parseVisual({
      type: "comparison",
      title: "Perbandingan for dan while",
      columns: [
        {
          title: "for",
          points: [
            "Jumlah ulang sudah pasti",
            "Cocok dipakai saat kita tahu persis berapa kali perulangan harus dijalankan dari nilai awal sampai batas akhir",
          ],
        },
        {
          title: "while",
          points: ["Selama kondisi benar", "Berhenti saat salah"],
        },
      ],
    });
    expect(visual).not.toBeNull();
    const els = visualElements(visual!);

    const pointBoxes = els.filter((e): e is BoxElement => e.type === "rectangle" && !e.diagram?.deco && e.diagram?.node !== "head");
    const xs = [...new Set(pointBoxes.map((b) => b.x))].sort((a, b) => a - b);
    expect(xs).toHaveLength(2);

    const colA = pointBoxes.filter((b) => b.x === xs[0]).sort((a, b) => a.y - b.y);
    const colB = pointBoxes.filter((b) => b.x === xs[1]).sort((a, b) => a.y - b.y);
    expect(colA).toHaveLength(2);
    expect(colB).toHaveLength(2);
    expect(colA[1].y).toBe(colB[1].y);
    expect(colA[1].height).toBe(colB[1].height);
    expect(colA[1].height).toBeGreaterThan(colA[0].height);
  });
});

describe("illustration visual", () => {
  const validKey = "visuals/11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222.png";
  const baseMapping = [
    { thing: "Label gelas", means: "Nama variabel", detail: "Penanda unik agar isi mudah dipanggil lagi." },
    { thing: "Air di gelas", means: "Nilai data", detail: null },
  ];

  it("rejects unsafe or external image keys", () => {
    expect(
      parseVisual({
        type: "illustration",
        title: "Analogi",
        image: { key: "https://evil/x.png" },
        mapping: baseMapping,
      }),
    ).toBeNull();
    expect(
      parseVisual({
        type: "illustration",
        title: "Analogi",
        image: { key: "../x.png" },
        mapping: baseMapping,
      }),
    ).toBeNull();
  });

  it("produces one proxied image element and places mapping arrows before boxes", () => {
    const visual = parseVisual({
      type: "illustration",
      title: "Variabel seperti gelas",
      image: { key: validKey, alt: "Ilustrasi gelas berlabel" },
      mapping: baseMapping,
      code: "let skor = 10;\nskor = 20;",
    });
    expect(visual).not.toBeNull();
    expect(visual?.type).toBe("illustration");

    const els = visualElements(visual!);
    const images = els.filter((e): e is ImageElement => e.type === "image");
    expect(images).toHaveLength(1);
    expect(images[0].src.startsWith("/api/visual-images/")).toBe(true);
    expect(images[0].src.includes("visuals/")).toBe(false);

    const arrowIndices = els.flatMap((e, idx) => (e.type === "arrow" ? [idx] : []));
    const boxIndices = els.flatMap((e, idx) => (isBox(e) ? [idx] : []));
    expect(arrowIndices).toHaveLength(2);
    expect(boxIndices.length).toBeGreaterThan(0);
    expect(Math.max(...arrowIndices)).toBeLessThan(Math.min(...boxIndices));
  });
});
