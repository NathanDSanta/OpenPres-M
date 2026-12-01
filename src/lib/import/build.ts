import type { AutoTemplates, ImportTemplate } from "@/types";
import { cleanTitle, hasSongMarkers, matchMarker, parseSong, songTitle, songUnits, type SongOptions } from "./song";
import { normalizeText, splitLines, type ImportGroup } from "./text";
import { shapeOf, sungOrder, unitNames, type SongShape, type SongStructure, type Unit } from "./units";

/**
 * "auto" (the admin's template for the song's shape), "builtin" (Verse 1, Chorus…),
 * "none" (one group) or the id of an import template.
 */
export type TemplateChoice = string;

export interface ImportOptions extends SongOptions {
  template: TemplateChoice;
  /** The admin's template for each shape (Settings → Import templates). */
  auto?: AutoTemplates | null;
  /** What plain paragraphs are called when nothing repeats ("Verse"; "Slide" for decks). */
  plainName?: string;
}

/** How the verses and choruses were found (shown next to each song). */
export type ImportMethod = "numbers" | "repeats" | "paragraphs";

export const METHOD_LABELS: Record<ImportMethod, string> = {
  numbers: "verse numbers",
  repeats: "repeated paragraph is the chorus",
  paragraphs: "one per paragraph",
};

export type BuildResult =
  | {
      ok: true;
      title: string;
      groups: ImportGroup[];
      order: string[] | null;
      method: ImportMethod;
      shape: SongShape;
      /** The template that named the groups (null: their own names, or one group). */
      template: ImportTemplate | null;
    }
  | { ok: false; reason: string };

const FIELD_LINE = /^\s*\p{L}[\p{L}\p{M}.'’/-]*(?:\s+[\p{L}\p{M}.'’/-]+){0,2}\s*:\s*\S/u;
const TITLE_FIELD = /^\s*(?:title|titlu|titel|t[ií]tulo|titre|titolo|name|nume)\s*:\s*(.+)$/iu;

function paragraphsOf(text: string): string[][] {
  return normalizeText(text)
    .split(/\n\s*\n/)
    .map((p) => p.split("\n").filter((l) => l.trim()))
    .filter((p) => p.length > 0);
}

function key(lines: string[]): string {
  return lines
    .join(" ")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

interface Read {
  structure: SongStructure;
  title: string;
  method: ImportMethod;
}

/** Without numbers: a paragraph that comes back is the chorus, the others are verses. */
function byParagraphs(text: string, options: ImportOptions, fileName?: string): Read | { reason: string } {
  let paragraphs = paragraphsOf(text);
  let headerTitle = "";
  // A first paragraph made only of "Author: …" lines is a header.
  if (paragraphs.length > 1 && paragraphs[0].every((l) => FIELD_LINE.test(l) && !matchMarker(l))) {
    headerTitle = paragraphs[0].map((l) => TITLE_FIELD.exec(l)?.[1] ?? "").find(Boolean) ?? "";
    paragraphs = paragraphs.slice(1);
  }
  if (options.stripMarkers) {
    paragraphs = paragraphs
      .map(([first, ...rest]) => {
        const marker = matchMarker(first);
        if (!marker) return [first, ...rest];
        return marker.rest ? [marker.rest, ...rest] : rest;
      })
      .filter((p) => p.length > 0);
  }
  if (paragraphs.length === 0) return { reason: "There is no text to import." };

  const keys = paragraphs.map(key);
  const repeated = [...new Set(keys.filter((k, i) => keys.indexOf(k) !== i))];
  const plain = repeated.length ? "Verse" : options.plainName ?? "Verse";
  const units: Unit[] = [];
  const unitKeys: string[] = [];
  const sequence: number[] = [];
  let verses = 0;
  paragraphs.forEach((lines, i) => {
    const chorus = repeated.indexOf(keys[i]);
    let unit = chorus >= 0 ? unitKeys.indexOf(keys[i]) : -1;
    if (unit < 0) {
      if (chorus < 0) verses += 1;
      const name = chorus >= 0 ? (repeated.length === 1 ? "Chorus" : `Chorus ${chorus + 1}`) : `${plain} ${verses}`;
      unit = units.push({ kind: chorus >= 0 ? "chorus" : "verse", name, lines }) - 1;
      unitKeys.push(keys[i]);
    }
    sequence.push(unit);
  });

  const firstOf = (kind: Unit["kind"]) => {
    const unit = units.find((u) => u.kind === kind);
    return unit ? cleanTitle(unit.lines[0]) : "";
  };
  const verseLine = firstOf("verse") || cleanTitle(paragraphs[0][0]);
  let title = verseLine;
  if (options.titleFrom === "chorus") title = firstOf("chorus") || verseLine;
  if (options.titleFrom === "header") title = cleanTitle(headerTitle) || verseLine;
  if (options.titleFrom === "file" && fileName) title = cleanTitle(fileName.replace(/\.[^.]+$/, "")) || verseLine;
  return { structure: { units, sequence }, title: title || "Untitled", method: repeated.length ? "repeats" : "paragraphs" };
}

/** The template for a song: the one chosen, or the admin's one for its shape. */
export function templateFor(choice: TemplateChoice, shape: SongShape, auto: AutoTemplates | null | undefined, templates: ImportTemplate[]): ImportTemplate | null {
  const id = choice === "auto" ? auto?.[shape] ?? null : choice;
  return templates.find((t) => t.id === id) ?? null;
}

/**
 * Groups and title for one song. The verses and choruses come from the numbers (1., 2., R.)
 * when the text has them (a song that breaks their rules is reported), else from its
 * paragraphs; the template (the one chosen, or the admin's one for the song's shape) names
 * them, and the sung order becomes an arrangement.
 */
export function buildImport(text: string, options: ImportOptions, templates: ImportTemplate[], fileName?: string): BuildResult {
  if (!text.trim()) return { ok: false, reason: "There is no text to import." };
  let read: Read | { reason: string };
  if (hasSongMarkers(text)) {
    const parsed = parseSong(text);
    if (parsed.ok) {
      read = { structure: songUnits(parsed.parsed, options.stripMarkers), title: songTitle(parsed.parsed, options.titleFrom, fileName), method: "numbers" };
    } else if (options.template === "auto" || options.template === "builtin") {
      return parsed;
    } else {
      // A template or one group was chosen on purpose: go by the paragraphs instead.
      read = byParagraphs(text, options, fileName);
    }
  } else {
    read = byParagraphs(text, options, fileName);
  }
  if ("reason" in read) return { ok: false, reason: read.reason };

  const { structure, title, method } = read;
  const shape = shapeOf(structure.units);
  if (options.template === "none") {
    const slides = structure.sequence.flatMap((i) => splitLines(structure.units[i].lines, options.split));
    return { ok: true, title, groups: [{ name: "Slides", slides: slides.map((t) => ({ text: t })) }], order: null, method, shape, template: null };
  }
  const template = options.template === "builtin" ? null : templateFor(options.template, shape, options.auto, templates);
  const names = unitNames(structure.units, template);
  const groups = structure.units.map((unit, i) => ({ name: names[i], slides: splitLines(unit.lines, options.split).map((t) => ({ text: t })) })).filter((g) => g.slides.length);
  let order = options.sungOrder ? sungOrder(structure, names) : null;
  if (order && order.join("\n") === groups.map((g) => g.name).join("\n")) order = null;
  return { ok: true, title, groups, order, method, shape, template };
}
