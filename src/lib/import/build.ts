import type { ImportTemplate } from "@/types";
import { cleanTitle, hasSongMarkers, importSong, matchMarker, type SongOptions } from "./song";
import { buildGroups, normalizeText, safeGroupName, splitLines, templateNames, type ImportGroup } from "./text";

/** "auto", "none" (one group) or the id of an import template. */
export type TemplateChoice = string;

export interface ImportOptions extends SongOptions {
  template: TemplateChoice;
  /** What plain paragraphs are called when nothing repeats ("Verse"; "Slide" for decks). */
  plainName?: string;
}

/** How the groups were found (shown next to each song). */
export type ImportMethod = "numbers" | "repeats" | "paragraphs" | "template" | "single";

export const METHOD_LABELS: Record<ImportMethod, string> = {
  numbers: "verse numbers",
  repeats: "repeated paragraph is the chorus",
  paragraphs: "one verse per paragraph",
  template: "template",
  single: "one group",
};

export type BuildResult =
  | { ok: true; title: string; groups: ImportGroup[]; order: string[] | null; method: ImportMethod }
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

/** Without numbers: a paragraph that comes back is the chorus, the others are verses. */
function byParagraphs(text: string, options: ImportOptions, templates: ImportTemplate[], fileName?: string): BuildResult {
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
  if (paragraphs.length === 0) return { ok: false, reason: "There is no text to import." };
  const slides = paragraphs.map((p) => splitLines(p, options.split));

  let names: string[];
  let method: ImportMethod;
  let order: string[] | null = null;
  let groups: ImportGroup[];
  if (options.template === "auto") {
    const keys = paragraphs.map(key);
    const repeated = [...new Set(keys.filter((k, i) => keys.indexOf(k) !== i))];
    let verse = 0;
    const plain = repeated.length ? "Verse" : options.plainName ?? "Verse";
    names = keys.map((k) => {
      const chorus = repeated.indexOf(k);
      if (chorus >= 0) return repeated.length === 1 ? "Chorus" : `Chorus ${chorus + 1}`;
      verse += 1;
      return `${plain} ${verse}`;
    });
    method = repeated.length ? "repeats" : "paragraphs";
    groups = [];
    names.forEach((name, i) => {
      if (!groups.some((g) => g.name === name)) groups.push({ name, slides: slides[i].map((t) => ({ text: t })) });
    });
    if (options.sungOrder && names.join("\n") !== groups.map((g) => g.name).join("\n")) order = names;
  } else {
    const template = templates.find((t) => t.id === options.template) ?? null;
    names = templateNames(paragraphs.length, template);
    method = template ? "template" : "single";
    groups = buildGroups(slides, names);
  }

  const firstOf = (match: (name: string) => boolean) => {
    const i = names.findIndex(match);
    return i >= 0 ? cleanTitle(paragraphs[i][0]) : "";
  };
  const verseLine = firstOf((n) => !n.startsWith("Chorus")) || cleanTitle(paragraphs[0][0]);
  let title = verseLine;
  if (options.titleFrom === "chorus") title = firstOf((n) => n.startsWith("Chorus")) || verseLine;
  if (options.titleFrom === "header") title = cleanTitle(headerTitle) || verseLine;
  if (options.titleFrom === "file" && fileName) title = cleanTitle(fileName.replace(/\.[^.]+$/, "")) || verseLine;
  return { ok: true, title: title || "Untitled", groups: groups.map((g) => ({ ...g, name: safeGroupName(g.name) })), order, method };
}

/**
 * Groups and title for one song. "Automatic" goes by the verse numbers when the text has
 * them (and reports a song that breaks the rules), else by its paragraphs.
 */
export function buildImport(text: string, options: ImportOptions, templates: ImportTemplate[], fileName?: string): BuildResult {
  if (!text.trim()) return { ok: false, reason: "There is no text to import." };
  if (options.template === "auto" && hasSongMarkers(text)) {
    const result = importSong(text, options, fileName);
    if (!result.ok) return result;
    return { ok: true, ...result.song, method: "numbers" };
  }
  return byParagraphs(text, options, templates, fileName);
}
