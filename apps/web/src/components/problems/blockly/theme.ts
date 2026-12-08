"use client";

import type * as BlocklyType from "blockly";
import type { BlockGroup } from "@/lib/block-program";

/** Category and block colours for each group: white text on every one has at least 4.5:1, and no two look alike. */
export const GROUP_COLOURS: Record<BlockGroup, string> = {
  fungsi: "#6D28D9",
  variabel: "#C2410C",
  nilai: "#495057",
  matematika: "#15803D",
  logika: "#1D62B5",
  jika: "#A05A00",
  ulangi: "#BE185D",
  teks: "#0E7490",
  daftar: "#4D7C0F",
  tampilkan: "#4338CA",
};

/**
 * Defines (or retrieves) the "adikara" Blockly theme built on top of Zelos:
 * crisp white workspace, rounded blocks, app font, and per-group colours.
 */
export function getAdikaraTheme(Blockly: typeof BlocklyType): BlocklyType.Theme {
  if (Blockly.registry.hasItem(Blockly.registry.Type.THEME, "adikara")) {
    const existing = Blockly.registry.getObject(Blockly.registry.Type.THEME, "adikara", false);
    if (existing) return existing;
  }

  return Blockly.Theme.defineTheme("adikara", {
    name: "adikara",
    base: Blockly.Themes.Zelos,
    blockStyles: {
      fungsi_hat_blocks: { colourPrimary: GROUP_COLOURS.fungsi, hat: "cap" },
      fungsi_blocks: { colourPrimary: GROUP_COLOURS.fungsi },
      variabel_blocks: { colourPrimary: GROUP_COLOURS.variabel },
      nilai_blocks: { colourPrimary: GROUP_COLOURS.nilai },
      matematika_blocks: { colourPrimary: GROUP_COLOURS.matematika },
      logika_blocks: { colourPrimary: GROUP_COLOURS.logika },
      jika_blocks: { colourPrimary: GROUP_COLOURS.jika },
      ulangi_blocks: { colourPrimary: GROUP_COLOURS.ulangi },
      teks_blocks: { colourPrimary: GROUP_COLOURS.teks },
      daftar_blocks: { colourPrimary: GROUP_COLOURS.daftar },
      tampilkan_blocks: { colourPrimary: GROUP_COLOURS.tampilkan },
    },
    categoryStyles: {
      fungsi_category: { colour: GROUP_COLOURS.fungsi },
      variabel_category: { colour: GROUP_COLOURS.variabel },
      nilai_category: { colour: GROUP_COLOURS.nilai },
      matematika_category: { colour: GROUP_COLOURS.matematika },
      logika_category: { colour: GROUP_COLOURS.logika },
      jika_category: { colour: GROUP_COLOURS.jika },
      ulangi_category: { colour: GROUP_COLOURS.ulangi },
      teks_category: { colour: GROUP_COLOURS.teks },
      daftar_category: { colour: GROUP_COLOURS.daftar },
      tampilkan_category: { colour: GROUP_COLOURS.tampilkan },
    },
    componentStyles: {
      workspaceBackgroundColour: "#FFFFFF",
      toolboxBackgroundColour: "#FFFFFF",
      toolboxForegroundColour: "#1F1B2E",
      flyoutBackgroundColour: "#F5F3FA",
      flyoutForegroundColour: "#1F1B2E",
      flyoutOpacity: 0.98,
      scrollbarColour: "#D5CFE3",
      scrollbarOpacity: 0.75,
      insertionMarkerColour: "#6D28D9",
      insertionMarkerOpacity: 0.35,
      selectedGlowColour: "#6D28D9",
      selectedGlowOpacity: 0.35,
    },
    fontStyle: {
      family: "var(--font-sans), Inter, system-ui, -apple-system, sans-serif",
      weight: "600",
      size: 12,
    },
  });
}
