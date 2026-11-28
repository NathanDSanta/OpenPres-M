import { unzipSync, strFromU8 } from "fflate";

/** A page break in the extracted text (Word "page break" / "new page" section). */
export const PAGE_BREAK = "\f";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

interface Level {
  start: number;
  format: string;
  text: string;
}

/** Word's list numbering: which label ("1.", "R.", "a)") each numbered paragraph shows. */
class Numbering {
  private levels = new Map<string, Map<number, Level>>(); // numId -> level -> definition
  private counters = new Map<string, number[]>();

  constructor(xml: Document | null) {
    if (!xml) return;
    const abstract = new Map<string, Map<number, Level>>();
    for (const node of Array.from(xml.getElementsByTagNameNS(W, "abstractNum"))) {
      abstract.set(attr(node, "abstractNumId") ?? "", readLevels(node));
    }
    for (const num of Array.from(xml.getElementsByTagNameNS(W, "num"))) {
      const id = attr(num, "numId");
      const abstractId = attr(child(num, "abstractNumId"), "val");
      if (!id || abstractId == null) continue;
      const levels = new Map(abstract.get(abstractId) ?? []);
      for (const override of children(num, "lvlOverride")) {
        const ilvl = Number(attr(override, "ilvl") ?? 0);
        const redefined = child(override, "lvl");
        const base = redefined ? readLevel(redefined) : levels.get(ilvl);
        if (!base) continue;
        const start = attr(child(override, "startOverride"), "val");
        levels.set(ilvl, { ...base, start: start != null ? Number(start) : base.start });
      }
      this.levels.set(id, levels);
    }
  }

  /** The label of the next paragraph in list `numId` at `ilvl`, or "" (bullets, no list). */
  next(numId: string, ilvl: number): string {
    const levels = this.levels.get(numId);
    const level = levels?.get(ilvl);
    if (!levels || !level || numId === "0") return "";
    const counters = this.counters.get(numId) ?? [];
    counters[ilvl] = counters[ilvl] == null ? level.start : counters[ilvl] + 1;
    counters.length = ilvl + 1; // deeper levels restart
    this.counters.set(numId, counters);
    if (level.format === "bullet" || level.format === "none") return level.format === "none" ? level.text.replace(/%\d/g, "") : "";
    return level.text.replace(/%(\d)/g, (_, k: string) => {
      const i = Number(k) - 1;
      const def = levels.get(i);
      return formatNumber(counters[i] ?? def?.start ?? 1, def?.format ?? "decimal");
    });
  }
}

function readLevels(node: Element): Map<number, Level> {
  const levels = new Map<number, Level>();
  for (const lvl of children(node, "lvl")) levels.set(Number(attr(lvl, "ilvl") ?? 0), readLevel(lvl));
  return levels;
}

function readLevel(lvl: Element): Level {
  return {
    start: Number(attr(child(lvl, "start"), "val") ?? 1),
    format: attr(child(lvl, "numFmt"), "val") ?? "decimal",
    text: attr(child(lvl, "lvlText"), "val") ?? "%1.",
  };
}

function formatNumber(n: number, format: string): string {
  switch (format) {
    case "upperLetter":
      return letters(n).toUpperCase();
    case "lowerLetter":
      return letters(n);
    case "upperRoman":
      return roman(n);
    case "lowerRoman":
      return roman(n).toLowerCase();
    default:
      return String(n);
  }
}

function letters(n: number): string {
  let out = "";
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) out = String.fromCharCode(97 + ((x - 1) % 26)) + out;
  return out;
}

function roman(n: number): string {
  const table: [number, string][] = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  let out = "";
  for (const [value, digits] of table) while (n >= value) (out += digits), (n -= value);
  return out;
}

function attr(node: Element | null | undefined, name: string): string | null {
  if (!node) return null;
  return node.getAttributeNS(W, name) ?? node.getAttribute(`w:${name}`);
}

function children(node: Element, name: string): Element[] {
  return Array.from(node.children).filter((c) => c.localName === name);
}

function child(node: Element | null | undefined, name: string): Element | null {
  if (!node) return null;
  return children(node, name)[0] ?? null;
}

/** The list a paragraph belongs to: its own numPr, else its style's (following basedOn). */
function numberingOf(p: Element, styles: Map<string, { numId?: string; ilvl?: number; basedOn?: string }>): { numId: string; ilvl: number } | null {
  const pPr = child(p, "pPr");
  const numPr = child(pPr, "numPr");
  const ownId = attr(child(numPr, "numId"), "val");
  const ownLvl = attr(child(numPr, "ilvl"), "val");
  let styleId = attr(child(pPr, "pStyle"), "val");
  let fromStyle: { numId?: string; ilvl?: number } = {};
  for (let depth = 0; styleId && depth < 8 && fromStyle.numId == null; depth++) {
    const style = styles.get(styleId);
    if (!style) break;
    if (style.numId != null) fromStyle = style;
    styleId = style.basedOn ?? null;
  }
  const numId = ownId ?? fromStyle.numId;
  if (numId == null) return null;
  return { numId, ilvl: ownLvl != null ? Number(ownLvl) : fromStyle.ilvl ?? 0 };
}

function readStyles(xml: Document | null) {
  const styles = new Map<string, { numId?: string; ilvl?: number; basedOn?: string }>();
  if (!xml) return styles;
  for (const style of Array.from(xml.getElementsByTagNameNS(W, "style"))) {
    const id = attr(style, "styleId");
    if (!id) continue;
    const numPr = child(child(style, "pPr"), "numPr");
    const numId = attr(child(numPr, "numId"), "val") ?? undefined;
    const ilvl = attr(child(numPr, "ilvl"), "val");
    styles.set(id, { numId, ilvl: ilvl != null ? Number(ilvl) : undefined, basedOn: attr(child(style, "basedOn"), "val") ?? undefined });
  }
  return styles;
}

/** Elements whose text is not part of the paragraph (deleted text, field codes, alternative copies). */
const SKIP = new Set(["del", "delText", "instrText", "Fallback", "rPr", "pPr", "txbxContent", "footnoteReference", "endnoteReference"]);

function paragraphText(p: Element): string {
  let out = "";
  const walk = (node: Element) => {
    for (const el of Array.from(node.children)) {
      const name = el.localName;
      if (SKIP.has(name)) continue;
      if (name === "t") out += el.textContent ?? "";
      else if (name === "tab") out += " ";
      else if (name === "br" || name === "cr") out += attr(el, "type") === "page" ? `\n${PAGE_BREAK}\n` : "\n";
      else if (name === "noBreakHyphen") out += "-";
      else if (name === "sym") out += String.fromCharCode(parseInt(attr(el, "char") ?? "20", 16) & 0xff || 32);
      else walk(el);
    }
  };
  walk(p);
  return out;
}

function parseXml(text: string | undefined): Document | null {
  if (!text) return null;
  const doc = new DOMParser().parseFromString(text, "application/xml");
  return doc.getElementsByTagName("parsererror").length ? null : doc;
}

/**
 * The text of a Word (.docx) document, one paragraph per line. Numbered list paragraphs
 * get the number Word shows ("1.", "R.") in front, page breaks become a PAGE_BREAK line.
 */
export function docxToText(data: ArrayBuffer | Uint8Array): string {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data instanceof Uint8Array ? data : new Uint8Array(data), {
      filter: (f) => f.name === "word/document.xml" || f.name === "word/numbering.xml" || f.name === "word/styles.xml",
    });
  } catch {
    throw new Error("This is not a Word document (.docx). Old .doc files must be saved as .docx first.");
  }
  const document = parseXml(files["word/document.xml"] && strFromU8(files["word/document.xml"]));
  if (!document) throw new Error("The Word document could not be read.");
  const numbering = new Numbering(parseXml(files["word/numbering.xml"] && strFromU8(files["word/numbering.xml"])));
  const styles = readStyles(parseXml(files["word/styles.xml"] && strFromU8(files["word/styles.xml"])));

  const lines: string[] = [];
  const body = document.getElementsByTagNameNS(W, "body")[0];
  if (!body) return "";
  for (const p of Array.from(body.getElementsByTagNameNS(W, "p"))) {
    if (p.closest("Fallback") || insideSkipped(p)) continue;
    let text = paragraphText(p);
    const list = numberingOf(p, styles);
    if (list && text.trim()) {
      const label = numbering.next(list.numId, list.ilvl);
      if (label) text = `${label} ${text.replace(/^\s+/, "")}`;
    }
    const pageBreakBefore = child(child(p, "pPr"), "pageBreakBefore");
    if (pageBreakBefore && attr(pageBreakBefore, "val") !== "0" && attr(pageBreakBefore, "val") !== "false") lines.push(PAGE_BREAK);
    lines.push(text);
    const section = child(child(p, "pPr"), "sectPr");
    const kind = attr(child(section, "type"), "val");
    if (section && kind !== "continuous") lines.push(PAGE_BREAK);
  }
  return lines.join("\n").replace(/ /g, " ");
}

function insideSkipped(p: Element): boolean {
  for (let el = p.parentElement; el; el = el.parentElement) if (el.localName === "del" || el.localName === "Fallback") return true;
  return false;
}
