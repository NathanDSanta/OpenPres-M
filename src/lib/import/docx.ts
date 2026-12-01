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

interface StyleInfo {
  numId?: string;
  ilvl?: number;
  basedOn?: string;
  /** Space before and after the paragraph, in twentieths of a point. */
  before?: number;
  after?: number;
}

/** The list a paragraph belongs to: its own numPr, else its style's (following basedOn). */
function numberingOf(p: Element, styles: Map<string, StyleInfo>): { numId: string; ilvl: number } | null {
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

function twips(spacing: Element | null, side: "before" | "after"): number | undefined {
  const value = attr(spacing, side);
  return value != null && /^\d+$/.test(value) ? Number(value) : undefined;
}

/** The styles by id; "" holds the spacing of the default paragraph style (or the document's defaults). */
function readStyles(xml: Document | null) {
  const styles = new Map<string, StyleInfo>();
  if (!xml) return styles;
  const defaults = child(child(xml.getElementsByTagNameNS(W, "docDefaults")[0], "pPrDefault"), "pPr");
  const base: StyleInfo = { before: twips(child(defaults, "spacing"), "before") ?? 0, after: twips(child(defaults, "spacing"), "after") ?? 0 };
  styles.set("", base);
  for (const style of Array.from(xml.getElementsByTagNameNS(W, "style"))) {
    const id = attr(style, "styleId");
    if (!id) continue;
    const pPr = child(style, "pPr");
    const numPr = child(pPr, "numPr");
    const numId = attr(child(numPr, "numId"), "val") ?? undefined;
    const ilvl = attr(child(numPr, "ilvl"), "val");
    const spacing = child(pPr, "spacing");
    const info: StyleInfo = {
      numId,
      ilvl: ilvl != null ? Number(ilvl) : undefined,
      basedOn: attr(child(style, "basedOn"), "val") ?? undefined,
      before: twips(spacing, "before"),
      after: twips(spacing, "after"),
    };
    styles.set(id, info);
    if (attr(style, "type") === "paragraph" && attr(style, "default") === "1") styles.set("", { before: info.before ?? base.before, after: info.after ?? base.after });
  }
  return styles;
}

/** The space before or after a paragraph: its own, else its style's (following basedOn), else the default. */
function spaceOf(p: Element, side: "before" | "after", styles: Map<string, StyleInfo>): number {
  const pPr = child(p, "pPr");
  const own = twips(child(pPr, "spacing"), side);
  if (own != null) return own;
  let styleId = attr(child(pPr, "pStyle"), "val");
  for (let depth = 0; styleId && depth < 8; depth++) {
    const style = styles.get(styleId);
    if (!style) break;
    if (style[side] != null) return style[side]!;
    styleId = style.basedOn ?? null;
  }
  return styles.get("")?.[side] ?? 0;
}

const on = (el: Element | null) => !!el && !["0", "false", "off", "none"].includes(attr(el, "val") ?? "");

/** How a run looks: "b i u sz:28 color:C00000"… ("" for plain text). */
function runLook(rPr: Element | null): string {
  if (!rPr) return "";
  const parts: string[] = [];
  for (const flag of ["b", "i", "u", "caps", "smallCaps", "strike"]) if (on(child(rPr, flag))) parts.push(flag);
  const size = attr(child(rPr, "sz"), "val");
  if (size) parts.push(`sz:${size}`);
  const color = attr(child(rPr, "color"), "val");
  if (color && !/^(auto|0{6})$/i.test(color)) parts.push(`color:${color.toUpperCase()}`);
  const highlight = attr(child(rPr, "highlight"), "val") ?? attr(child(rPr, "shd"), "fill");
  if (highlight && !/^(none|auto|f{6})$/i.test(highlight)) parts.push(`bg:${highlight.toUpperCase()}`);
  const font = attr(child(rPr, "rFonts"), "ascii");
  if (font) parts.push(`font:${font}`);
  const style = attr(child(rPr, "rStyle"), "val");
  if (style) parts.push(`rs:${style}`);
  return parts.join(" ");
}

/**
 * How a paragraph looks, to tell a chorus typed differently from the verses: its style,
 * alignment, indent and the look of most of its text.
 */
function paragraphLook(p: Element): string {
  const pPr = child(p, "pPr");
  const parts: string[] = [];
  const style = attr(child(pPr, "pStyle"), "val");
  if (style) parts.push(`style:${style}`);
  const jc = attr(child(pPr, "jc"), "val");
  if (jc && !["left", "start", "both", "distribute"].includes(jc)) parts.push(`jc:${jc}`);
  const ind = child(pPr, "ind");
  const left = Number(attr(ind, "left") ?? attr(ind, "start") ?? 0) + Number(attr(ind, "firstLine") ?? 0);
  if (left >= 200) parts.push(`ind:${Math.round(left / 200)}`);
  const weights = new Map<string, number>();
  for (const run of Array.from(p.getElementsByTagNameNS(W, "r"))) {
    if (insideSkippedRun(run, p)) continue;
    let length = 0;
    for (const t of children(run, "t")) length += (t.textContent ?? "").trim().length;
    if (!length) continue;
    const look = runLook(child(run, "rPr"));
    weights.set(look, (weights.get(look) ?? 0) + length);
  }
  let best = "";
  let most = -1;
  for (const [look, weight] of weights) if (weight > most) (best = look), (most = weight);
  if (best) parts.push(best);
  return parts.join(" ");
}

function insideSkippedRun(run: Element, p: Element): boolean {
  for (let el = run.parentElement; el && el !== p; el = el.parentElement) if (el.localName === "del" || el.localName === "Fallback" || el.localName === "txbxContent") return true;
  return false;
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

/** The text of a Word document, and how each of its lines looks (see readDocx). */
export interface DocxText {
  text: string;
  /** One per line of `text`: "i", "b sz:28", "style:Refren ind:4"… ("" for plain text). */
  looks: string[];
}

/** The text of a Word (.docx) document (see readDocx). */
export function docxToText(data: ArrayBuffer | Uint8Array): string {
  return readDocx(data).text;
}

/**
 * The text of a Word (.docx) document, one paragraph per line, and how each line looks.
 * Numbered list paragraphs get the number Word shows ("1.", "R.") in front, page breaks
 * become a PAGE_BREAK line. A blank line goes between stanzas Word shows apart without one:
 * paragraphs of several lines (Shift+Enter), and paragraphs with clearly more space between
 * them than the others.
 */
export function readDocx(data: ArrayBuffer | Uint8Array): DocxText {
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

  const body = document.getElementsByTagNameNS(W, "body")[0];
  if (!body) return { text: "", looks: [] };
  const paragraphs: { p: Element; text: string }[] = [];
  for (const p of Array.from(body.getElementsByTagNameNS(W, "p"))) {
    if (p.closest("Fallback") || insideSkipped(p)) continue;
    let text = paragraphText(p);
    const list = numberingOf(p, styles);
    if (list && text.trim()) {
      const label = numbering.next(list.numId, list.ilvl);
      if (label) text = `${label} ${text.replace(/^\s+/, "")}`;
    }
    paragraphs.push({ p, text: text.replace(/\u00a0/g, " ") });
  }

  // The space between two paragraphs with text; a stanza break is clearly more than usual.
  const gaps: number[] = [];
  const gapAfter = paragraphs.map((cur, i) => {
    const next = paragraphs[i + 1];
    if (!next || !cur.text.trim() || !next.text.trim()) return 0;
    const gap = spaceOf(cur.p, "after", styles) + spaceOf(next.p, "before", styles);
    gaps.push(gap);
    return gap;
  });
  const usual = gaps.length ? [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] : 0;
  const stanzaGap = Math.max(240, usual * 2);

  const lines: string[] = [];
  const looks: string[] = [];
  const push = (line: string, look: string) => {
    lines.push(line);
    looks.push(look);
  };
  const blank = () => {
    const last = lines[lines.length - 1];
    if (last?.trim() && last !== PAGE_BREAK) push("", "");
  };
  paragraphs.forEach(({ p, text }, i) => {
    const pPr = child(p, "pPr");
    const pageBreakBefore = child(pPr, "pageBreakBefore");
    if (pageBreakBefore && attr(pageBreakBefore, "val") !== "0" && attr(pageBreakBefore, "val") !== "false") push(PAGE_BREAK, "");
    // A stanza typed as one paragraph (Shift+Enter between its lines) stands apart.
    if (text.trim() && (text.trim().includes("\n") || paragraphs[i - 1]?.text.trim().includes("\n"))) blank();
    const look = paragraphLook(p);
    for (const line of text.split("\n")) push(line, line === PAGE_BREAK ? "" : look);
    if (gapAfter[i] >= stanzaGap) blank();
    const section = child(pPr, "sectPr");
    const kind = attr(child(section, "type"), "val");
    if (section && kind !== "continuous") push(PAGE_BREAK, "");
  });
  return { text: lines.join("\n"), looks };
}

function insideSkipped(p: Element): boolean {
  for (let el = p.parentElement; el; el = el.parentElement) if (el.localName === "del" || el.localName === "Fallback") return true;
  return false;
}
