/**
 * A song as its distinct parts ("units": each verse, each different chorus), in the order
 * they first appear, and the order they are sung in. From that: its shape (what the admin
 * picks a template for), the group names (a template's, or "Verse 1", "Chorus"…) and the
 * sung order.
 */
import type { AutoTemplates, ImportTemplate } from "@/types";
import { safeGroupName, templateNames } from "./text";

export type UnitKind = "verse" | "chorus" | "bridge";

export interface Unit {
  kind: UnitKind;
  /** The name it gets without a template ("Verse 2", "Chorus", "Final chorus"). */
  name: string;
  /** Its text, line by line (a blank line between slides). */
  lines: string[];
}

export interface SongStructure {
  units: Unit[];
  /** Units in the order of the text (a chorus written or repeated with "R." comes again). */
  sequence: number[];
}

/** How a song is built, as its numbers show it. */
export type SongShape = keyof AutoTemplates;

export const SHAPES: SongShape[] = ["verses", "chorus_second", "chorus_each", "other"];

export const SHAPE_LABELS: Record<SongShape, string> = {
  verses: "Only verses, no chorus",
  chorus_second: "The chorus comes second (after verse 1)",
  chorus_each: "Every verse has its own chorus",
  other: "Anything else",
};

export const SHAPE_EXAMPLES: Record<SongShape, string> = {
  verses: "1. … 2. … 3. …",
  chorus_second: "1. … R. … 2. … 3. …",
  chorus_each: "1. … R. … 2. … R. … (a different chorus each time)",
  other: "the chorus first, a different last chorus, a bridge…",
};

export function shapeOf(units: Unit[]): SongShape {
  const kinds = units.map((u) => u.kind);
  if (kinds.includes("bridge")) return "other";
  const choruses = kinds.filter((k) => k === "chorus").length;
  if (choruses === 0) return "verses";
  if (choruses === 1 && kinds[0] === "verse" && kinds[1] === "chorus") return "chorus_second";
  if (choruses >= 2 && choruses * 2 === kinds.length && kinds.every((k, i) => k === (i % 2 === 0 ? "verse" : "chorus"))) return "chorus_each";
  return "other";
}

/** The group name of every unit: the template's, one after another, or their own. */
export function unitNames(units: Unit[], template: ImportTemplate | null): string[] {
  const names = template ? templateNames(units.length, template) : units.map((u) => u.name);
  const seen = new Map<string, number>();
  return names.map((name) => {
    const clean = safeGroupName(name);
    const count = (seen.get(clean.toLowerCase()) ?? 0) + 1;
    seen.set(clean.toLowerCase(), count);
    return count > 1 ? `${clean} (${count})` : clean;
  });
}

/**
 * The order the song is sung in: as written, and when it has one main chorus, that chorus
 * again after every verse that isn't already followed by one (once it has been sung).
 */
export function sungOrder({ units, sequence }: SongStructure, names: string[]): string[] {
  const choruses = units.flatMap((u, i) => (u.kind === "chorus" ? [i] : []));
  let main: number | null = null;
  if (choruses.length === 1) main = choruses[0];
  // A different chorus that only closes the song replaces the main one at the end.
  else if (choruses.length === 2 && sequence[sequence.length - 1] === choruses[1] && sequence.filter((i) => i === choruses[1]).length === 1) main = choruses[0];
  const out: number[] = [];
  let sung = false;
  sequence.forEach((unit, i) => {
    out.push(unit);
    if (units[unit].kind === "chorus") sung = true;
    const next = sequence[i + 1];
    if (main !== null && sung && units[unit].kind === "verse" && (next === undefined || units[next].kind === "verse")) out.push(main);
  });
  return out.map((i) => names[i]);
}
