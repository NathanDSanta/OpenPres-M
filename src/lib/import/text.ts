import type { ImportTemplate } from "@/types";

export type SplitMode = "paragraph" | "1" | "2" | "3" | "4";

export const SPLIT_LABELS: Record<SplitMode, string> = {
  paragraph: "One slide per paragraph",
  "1": "Every line",
  "2": "Every 2 lines",
  "3": "Every 3 lines",
  "4": "Every 4 lines",
};

export interface ImportGroup {
  name: string;
  slides: { text: string }[];
}

/** Lines the .pres format would read as separators are softened. */
export function cleanLine(line: string): string {
  const t = line.trim();
  if (t === "###" || /^-{3,}.*-{3,}$/.test(t) || /^-{6,}$/.test(t)) return t.replace(/-/g, "—").replace(/#/g, "＃");
  return line.replace(/\s+$/, "");
}

/** Normalised line endings, no page breaks, no trailing spaces. */
export function normalizeText(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/\f/g, "\n").replace(/[\t ]+$/gm, "");
}

/** Lines into slides: one per paragraph (blank line), or every `mode` lines. */
export function splitLines(lines: string[], mode: SplitMode): string[] {
  const paragraphs: string[][] = [[]];
  for (const raw of lines) {
    const line = cleanLine(raw);
    if (line.trim()) paragraphs[paragraphs.length - 1].push(line);
    else if (paragraphs[paragraphs.length - 1].length) paragraphs.push([]);
  }
  const slides: string[] = [];
  for (const paragraph of paragraphs.filter((p) => p.length)) {
    if (mode === "paragraph") {
      slides.push(paragraph.join("\n"));
      continue;
    }
    const size = Number(mode);
    for (let i = 0; i < paragraph.length; i += size) slides.push(paragraph.slice(i, i + size).join("\n"));
  }
  return slides;
}

/** Paragraphs (separated by blank lines), each split into slides. */
export function splitText(text: string, mode: SplitMode): string[][] {
  return normalizeText(text)
    .split(/\n\s*\n/)
    .map((p) => splitLines(p.split("\n"), mode))
    .filter((slides) => slides.length > 0);
}

/** Group name for each paragraph following a template ({n} counts repetitions). */
export function templateNames(count: number, template: ImportTemplate | null): string[] {
  if (!template) return Array.from({ length: count }, () => "Slides");
  const names: string[] = [];
  for (const name of template.prefix) if (names.length < count) names.push(name);
  let n = template.start;
  while (names.length < count) {
    if (template.repeat.length === 0) {
      names.push(`Slides ${names.length + 1}`);
      continue;
    }
    for (const name of template.repeat) {
      if (names.length >= count) break;
      names.push(name.replace(/\{n\}/g, String(n)));
    }
    n += 1;
  }
  return names;
}

/** Turns paragraphs + names into unique groups (consecutive equal names merge). */
export function buildGroups(paragraphs: string[][], names: string[]): ImportGroup[] {
  const groups: ImportGroup[] = [];
  const used = new Map<string, number>();
  paragraphs.forEach((slides, i) => {
    const wanted = names[i] ?? "Slides";
    const last = groups[groups.length - 1];
    if (last && last.name === wanted) {
      last.slides.push(...slides.map((text) => ({ text })));
      return;
    }
    let name = wanted;
    const seen = used.get(wanted.toLowerCase()) ?? 0;
    if (seen > 0) name = `${wanted} (${seen + 1})`;
    used.set(wanted.toLowerCase(), seen + 1);
    groups.push({ name: safeGroupName(name), slides: slides.map((text) => ({ text })) });
  });
  return groups;
}

export function safeGroupName(name: string): string {
  return name.replace(/[,\n\r]/g, " ").trim() || "Slides";
}
