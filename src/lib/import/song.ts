/**
 * Songs written the way most song books are typed:
 *
 *   Author: …            header lines (ignored)
 *   Title: …
 *   1. first verse       a number starts a verse
 *   …
 *   R. chorus            "R." (Ref., Refren, Chorus, Cor…) starts a chorus
 *   …
 *   2. second verse
 *
 * The numbers are the reference: they must go 1, 2, 3… A song that doesn't follow the
 * rules is reported (with the reason) instead of being imported wrongly.
 */
import { PAGE_BREAK } from "./docx";
import { normalizeText, splitLines, type ImportGroup, type SplitMode } from "./text";

export type TitleSource = "verse" | "chorus" | "header" | "file";

export const TITLE_LABELS: Record<TitleSource, string> = {
  verse: "First line of the first verse",
  chorus: "First line of the first chorus",
  header: "“Title:” line of the document",
  file: "File name",
};

export interface SongOptions {
  /** Remove "1.", "R." and the like from the slides. */
  stripMarkers: boolean;
  titleFrom: TitleSource;
  split: SplitMode;
  /** Add an arrangement in the order the song is sung (chorus after every verse). */
  sungOrder: boolean;
}

export const DEFAULT_SONG_OPTIONS: SongOptions = { stripMarkers: true, titleFrom: "verse", split: "paragraph", sungOrder: true };

export type BlockKind = "verse" | "chorus" | "bridge";

export interface SongBlock {
  kind: BlockKind;
  /** The verse number, or the chorus/bridge number when the document gives one ("R2."). */
  number: number | null;
  /** The line as written, with its marker. */
  markerLine: string;
  /** The text after the marker on the marker's own line. */
  rest: string;
  lines: string[];
}

export interface ParsedSong {
  header: string[];
  fields: Record<string, string>;
  blocks: SongBlock[];
}

export interface BuiltSong {
  title: string;
  groups: ImportGroup[];
  /** Group names in sung order, when that differs from the groups' order. */
  order: string[] | null;
}

export type SongResult = { ok: true; song: BuiltSong; parsed: ParsedSong } | { ok: false; reason: string };

const VERSE_WORDS = "verse|vers|verset|strofa|strofă|strofe|stanza|estrofa|strophe|couplet";
const CHORUS_WORDS = "r|ref|refr|refren|refrenul|refrain|chorus|cho|cor|coro|estribillo|c";
const CHORUS_ONLY_WORDS = "refren|refrenul|refrain|chorus|coro|estribillo";
const BRIDGE_WORDS = "bridge|pod|puente|punte|pont";

/** "1." "1)" "1 -" "1:" "V1." "Strofa 1" (the punctuation can't be followed by a digit, so "3:16" isn't one). */
const VERSE_RE = new RegExp(`^\\s*(?:(?:${VERSE_WORDS})\\s*|v\\s*)?(\\d{1,2})\\s*(?:[.):\\-–—](?!\\d)\\s*(.*)|\\s*$)`, "iu");
/** "Strofa 1" without punctuation followed by text on the same line. */
const VERSE_WORD_RE = new RegExp(`^\\s*(?:${VERSE_WORDS})\\s+(\\d{1,2})\\b\\s*(.*)$`, "iu");
/** "R." "R:" "R2." "Ref." "Refren:" "Chorus" "[Chorus]" "(R)". */
const CHORUS_RE = new RegExp(`^\\s*(?:${CHORUS_WORDS})\\s*(\\d{0,2})\\s*[.):\\-–—](?!\\d)\\s*(.*)$`, "iu");
const CHORUS_ALONE_RE = new RegExp(`^\\s*(?:${CHORUS_ONLY_WORDS})\\s*(\\d{0,2})\\s*$`, "iu");
const CHORUS_BRACKET_RE = new RegExp(`^\\s*[[(]\\s*(?:${CHORUS_WORDS})\\s*(\\d{0,2})\\s*[.:]?\\s*[\\])]\\s*(.*)$`, "iu");
const BRIDGE_RE = new RegExp(`^\\s*[[(]?\\s*(?:${BRIDGE_WORDS})\\s*(\\d{0,2})\\s*(?:[.):\\]\\-–—](?!\\d)\\s*(.*)|\\s*$)`, "iu");
/** "Author: …", "Tonalitate: G". */
const FIELD_RE = /^\s*(\p{L}[\p{L}\p{M}.'’/-]*(?:\s+[\p{L}\p{M}.'’/-]+){0,2})\s*:\s*(\S.*)$/u;
const TITLE_KEYS = ["title", "titlu", "titel", "título", "titulo", "titre", "titolo", "name", "nume", "cântare", "cantare"];

const MAX_BLOCK_LINES = 24;

interface Marker {
  kind: BlockKind;
  number: number | null;
  rest: string;
}

export function matchMarker(line: string): Marker | null {
  let m = VERSE_RE.exec(line);
  if (m) return { kind: "verse", number: Number(m[1]), rest: (m[2] ?? "").trim() };
  m = VERSE_WORD_RE.exec(line);
  if (m) return { kind: "verse", number: Number(m[1]), rest: (m[2] ?? "").trim() };
  m = CHORUS_BRACKET_RE.exec(line) ?? CHORUS_RE.exec(line);
  if (m) return { kind: "chorus", number: m[1] ? Number(m[1]) : null, rest: (m[2] ?? "").trim() };
  m = CHORUS_ALONE_RE.exec(line);
  if (m) return { kind: "chorus", number: m[1] ? Number(m[1]) : null, rest: "" };
  m = BRIDGE_RE.exec(line);
  if (m) return { kind: "bridge", number: m[1] ? Number(m[1]) : null, rest: (m[2] ?? "").trim() };
  return null;
}

function isField(line: string): boolean {
  return FIELD_RE.test(line) && !matchMarker(line);
}

/** True when the text has verse numbers to go by (at least "1." and one more marker). */
export function hasSongMarkers(text: string): boolean {
  let verses = 0;
  let others = 0;
  for (const line of normalizeText(text).split("\n")) {
    const marker = matchMarker(line);
    if (!marker) continue;
    if (marker.kind === "verse") verses += 1;
    else others += 1;
  }
  return verses >= 2 || (verses >= 1 && others >= 1);
}

/**
 * Splits a document holding several songs: at page breaks, and where the numbering starts
 * again at "1." after header lines ("Title: …").
 */
export function splitSongs(text: string): string[] {
  const chunks = text.replace(/\r\n?/g, "\n").split(new RegExp(`\\n?${PAGE_BREAK}\\n?`));
  const songs: string[] = [];
  for (const chunk of chunks) {
    const lines = chunk.split("\n");
    let start = 0;
    let verses = 0;
    for (let i = 0; i < lines.length; i++) {
      const marker = matchMarker(lines[i]);
      if (marker?.kind !== "verse") continue;
      if (marker.number === 1 && verses > 0) {
        // Walk back over the new song's header.
        let j = i;
        let fields = 0;
        while (j > start && (isField(lines[j - 1]) || !lines[j - 1].trim())) {
          j -= 1;
          if (isField(lines[j])) fields += 1;
        }
        if (fields > 0) {
          while (j < i && !lines[j].trim()) j += 1;
          songs.push(lines.slice(start, j).join("\n"));
          start = j;
          verses = 0;
        }
      }
      verses += 1;
    }
    songs.push(lines.slice(start).join("\n"));
  }
  return songs.filter((s) => s.trim());
}

function trimBlank(lines: string[]): string[] {
  let a = 0;
  let b = lines.length;
  while (a < b && !lines[a].trim()) a += 1;
  while (b > a && !lines[b - 1].trim()) b -= 1;
  return lines.slice(a, b);
}

function paragraphs(lines: string[]): string[][] {
  const out: string[][] = [[]];
  for (const line of lines) {
    if (line.trim()) out[out.length - 1].push(line);
    else if (out[out.length - 1].length) out.push([]);
  }
  return out.filter((p) => p.length);
}

function blockName(block: SongBlock): string {
  if (block.kind === "verse") return `Verse ${block.number}`;
  return block.kind === "chorus" ? "Chorus" : "Bridge";
}

/** Reads the header and the numbered blocks, or says why the song can't be read. */
export function parseSong(text: string): { ok: true; parsed: ParsedSong } | { ok: false; reason: string } {
  const lines = normalizeText(text).split("\n");
  const header: string[] = [];
  const blocks: SongBlock[] = [];
  let current: SongBlock | null = null;
  for (const line of lines) {
    const marker = matchMarker(line);
    if (marker) {
      current = { kind: marker.kind, number: marker.number, markerLine: line.trim(), rest: marker.rest, lines: [] };
      blocks.push(current);
    } else if (current) current.lines.push(line);
    else header.push(line);
  }
  for (const block of blocks) block.lines = trimBlank(block.lines);

  // Trailing "Text: …, Music: …" lines after the last verse belong to nobody.
  const last = blocks[blocks.length - 1];
  if (last) {
    const parts = paragraphs(last.lines);
    if (parts.length > 1 && parts[parts.length - 1].every(isField)) {
      const tail = parts[parts.length - 1];
      const index = last.lines.lastIndexOf(tail[0]);
      last.lines = trimBlank(last.lines.slice(0, index));
    }
  }

  const fields: Record<string, string> = {};
  for (const line of header) {
    const m = FIELD_RE.exec(line);
    if (m) fields[m[1].trim().toLowerCase()] = m[2].trim();
  }

  const verses = blocks.filter((b) => b.kind === "verse");
  if (verses.length === 0) return { ok: false, reason: "No numbered verses (1., 2., …) were found." };
  const numbers = verses.map((v) => v.number ?? 0);
  if (numbers[0] !== 1) return { ok: false, reason: `The verses start at ${numbers[0]}, not at 1 (is the first verse numbered?).` };
  for (let i = 1; i < numbers.length; i++) {
    if (numbers[i] !== numbers[i - 1] + 1) return { ok: false, reason: `The verse numbers go ${numbers.join(", ")}.` };
  }
  for (const part of paragraphs(header)) {
    if (part.length >= 3 && !part.some(isField)) return { ok: false, reason: "There is text before verse 1 that doesn't look like a header (author, title…)." };
  }
  for (const block of blocks) {
    const count = block.lines.filter((l) => l.trim()).length + (block.rest ? 1 : 0);
    if (count === 0 && block.kind === "verse") return { ok: false, reason: `Verse ${block.number} has no text.` };
    if (count > MAX_BLOCK_LINES) return { ok: false, reason: `${blockName(block)} has ${count} lines; a number may be missing.` };
  }
  let chorusSeen = false;
  for (const block of blocks) {
    const empty = !block.rest && block.lines.length === 0;
    if (block.kind === "chorus" && empty && !chorusSeen) return { ok: false, reason: "A chorus marker has no text and there is no chorus before it to repeat." };
    if (block.kind === "bridge" && empty) return { ok: false, reason: "A bridge marker has no text." };
    if (block.kind === "chorus") chorusSeen = true;
  }
  return { ok: true, parsed: { header, fields, blocks } };
}

/** The lines a block shows: the marker removed (or kept as written). */
function blockLines(block: SongBlock, stripMarkers: boolean): string[] {
  if (!stripMarkers) return [block.markerLine, ...block.lines];
  return block.rest ? [block.rest, ...block.lines] : block.lines;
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

export function cleanTitle(line: string): string {
  return line
    .replace(/\s+/g, " ")
    .replace(/^["'“”„«»‘’\s]+|["'“”„«»‘’\s]+$/g, "")
    .replace(/[\s,.;:!?…\-–—]+$/u, "")
    .replace(/^["'“”„«»‘’\s]+|["'“”„«»‘’\s]+$/g, "")
    .slice(0, 80)
    .trim();
}

function firstLine(block: SongBlock | undefined): string {
  if (!block) return "";
  return cleanTitle(block.rest || block.lines.find((l) => l.trim()) || "");
}

/** Turns a parsed song into groups (one per verse/chorus) and its sung order. */
export function buildSong(parsed: ParsedSong, options: SongOptions, fileName?: string): BuiltSong {
  const { blocks } = parsed;

  // Choruses: the same text is the same chorus; an empty "R." repeats the one before.
  const chorusTexts: string[] = [];
  const bridgeTexts: string[] = [];
  const occurrence: number[] = []; // per block: index into chorusTexts/bridgeTexts (-1 for verses)
  const chorusUses: number[] = [];
  let lastChorus = -1;
  let explicitNumbers = false;
  for (const block of blocks) {
    if (block.kind === "verse") {
      occurrence.push(-1);
      continue;
    }
    const lines = blockLines(block, true);
    if (block.kind === "chorus" && lines.length === 0) {
      occurrence.push(lastChorus);
      chorusUses[lastChorus] += 1;
      continue;
    }
    const list = block.kind === "chorus" ? chorusTexts : bridgeTexts;
    const k = key(lines);
    let index = list.indexOf(k);
    if (index < 0) index = list.push(k) - 1;
    occurrence.push(index);
    if (block.kind === "chorus") {
      chorusUses[index] = (chorusUses[index] ?? 0) + 1;
      lastChorus = index;
      if (block.number != null) explicitNumbers = true;
    }
  }

  // Names: "Chorus"; "Chorus" + "Final chorus" when a different one closes the song;
  // otherwise "Chorus 1", "Chorus 2"…
  const lastBlock = blocks[blocks.length - 1];
  const finalChorus =
    !explicitNumbers &&
    chorusTexts.length === 2 &&
    lastBlock.kind === "chorus" &&
    occurrence[blocks.length - 1] === 1 &&
    chorusUses[1] === 1;
  const chorusName = (i: number) => (chorusTexts.length === 1 ? "Chorus" : finalChorus ? (i === 0 ? "Chorus" : "Final chorus") : `Chorus ${i + 1}`);
  const bridgeName = (i: number) => (bridgeTexts.length === 1 ? "Bridge" : `Bridge ${i + 1}`);
  const nameOf = (i: number) => {
    const block = blocks[i];
    if (block.kind === "verse") return `Verse ${block.number}`;
    return block.kind === "chorus" ? chorusName(occurrence[i]) : bridgeName(occurrence[i]);
  };

  const groups: ImportGroup[] = [];
  const sung: string[] = [];
  blocks.forEach((block, i) => {
    const name = nameOf(i);
    sung.push(name);
    if (groups.some((g) => g.name === name)) return;
    const slides = splitLines(blockLines(block, options.stripMarkers), options.split);
    groups.push({ name, slides: slides.map((text) => ({ text })) });
  });

  // Sung order: once the chorus has been sung, it comes back after every verse that
  // isn't already followed by a chorus (only when the song has one main chorus).
  let order: string[] | null = null;
  if (options.sungOrder && chorusTexts.length > 0 && (chorusTexts.length === 1 || finalChorus)) {
    const main = chorusName(0);
    const out: string[] = [];
    let seen = false;
    blocks.forEach((block, i) => {
      out.push(sung[i]);
      if (block.kind === "chorus") seen = true;
      const next = blocks[i + 1];
      if (block.kind === "verse" && seen && (!next || next.kind === "verse")) out.push(main);
    });
    order = out;
  } else if (options.sungOrder) {
    order = sung;
  }
  if (order && order.join("\n") === groups.map((g) => g.name).join("\n")) order = null;

  const verse = firstLine(blocks.find((b) => b.kind === "verse"));
  let title = verse;
  if (options.titleFrom === "chorus") title = firstLine(blocks.find((b) => b.kind === "chorus" && (b.rest || b.lines.length))) || verse;
  if (options.titleFrom === "header") {
    const field = TITLE_KEYS.map((k) => parsed.fields[k]).find(Boolean);
    title = field ? cleanTitle(field) : verse;
  }
  if (options.titleFrom === "file" && fileName) title = cleanTitle(fileName.replace(/\.[^.]+$/, "")) || verse;
  return { title: title || "Untitled", groups, order };
}

export function importSong(text: string, options: SongOptions, fileName?: string): SongResult {
  const result = parseSong(text);
  if (!result.ok) return result;
  return { ok: true, parsed: result.parsed, song: buildSong(result.parsed, options, fileName) };
}
