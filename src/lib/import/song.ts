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
 *
 * A chorus without a marker is found too: a stanza after a verse's own text that is typed
 * differently from the verses (italic, bold, indented, another style…; Word files and
 * indented lines), or that comes back after several verses.
 */
import { PAGE_BREAK } from "./docx";
import { normalizeText, type SplitMode } from "./text";
import type { SongStructure, Unit } from "./units";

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
  /** Add an arrangement in the order the song is sung (the chorus after every verse). */
  sungOrder: boolean;
}

export const DEFAULT_SONG_OPTIONS: SongOptions = { stripMarkers: true, titleFrom: "verse", split: "paragraph", sungOrder: true };

export type BlockKind = "verse" | "chorus" | "bridge";

export interface SongBlock {
  kind: BlockKind;
  /** How the marker's line looks, and each of `lines` (see lineLooks). */
  markerLook: string;
  looks: string[];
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
  /** How a chorus without a marker was found: it looks different, or it comes back. */
  chorusBy?: "format" | "repeats";
}

/** One song's text, and how each of its lines looks (Word files). */
export interface SongText {
  text: string;
  looks?: string[];
}

const VERSE_WORDS = "verse|vers|verset|strofa|strofă|strofe|stanza|estrofa|strophe|couplet";
const CHORUS_WORDS = "r|ref|refr|refren|refrenul|refrain|chorus|cho|cor|coro|estribillo|c";
const CHORUS_ONLY_WORDS = "refren|refrenul|refrain|chorus|coro|estribillo";
const BRIDGE_WORDS = "bridge|pod|puente|punte|pont";

/** "1." "1)" "1 -" "1:" "V1." "Strofa 1" (the punctuation can't be followed by a digit, so "3:16" isn't one). */
const VERSE_RE = new RegExp(`^\\s*(?:(?:${VERSE_WORDS})\\s*|v\\s*)?(\\d{1,2})\\s*(?:[.):\\-–—](?!\\d)\\s*(.*)|\\s*$)`, "iu");
/** "Strofa 1" without punctuation followed by text on the same line. */
const VERSE_WORD_RE = new RegExp(`^\\s*(?:${VERSE_WORDS})\\s+(\\d{1,2})\\b\\s*(.*)$`, "iu");
/**
 * What ends a chorus or bridge word: ".", ")", ":" or a dash, but not a dash joined to the
 * next word, which is a hyphen ("C-ai jertfit…", "C–am ajuns…", "Punte–Ți mâna…").
 */
const WORD_MARK_END = "(?:[.):]|[\\-–—](?![\\p{L}\\p{M}]))";
/** "R." "R:" "R2." "Ref." "Refren:" "R -" "Chorus" "[Chorus]" "(R)". */
const CHORUS_RE = new RegExp(`^\\s*(?:${CHORUS_WORDS})\\s*(\\d{0,2})\\s*${WORD_MARK_END}(?!\\d)\\s*(.*)$`, "iu");
const CHORUS_ALONE_RE = new RegExp(`^\\s*(?:${CHORUS_ONLY_WORDS})\\s*(\\d{0,2})\\s*$`, "iu");
const CHORUS_BRACKET_RE = new RegExp(`^\\s*[[(]\\s*(?:${CHORUS_WORDS})\\s*(\\d{0,2})\\s*[.:]?\\s*[\\])]\\s*(.*)$`, "iu");
const BRIDGE_RE = new RegExp(`^\\s*[[(]?\\s*(?:${BRIDGE_WORDS})\\s*(\\d{0,2})\\s*(?:(?:\\]|${WORD_MARK_END})(?!\\d)\\s*(.*)|\\s*$)`, "iu");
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
  return splitSongTexts(text).map((s) => s.text);
}

/** splitSongs, keeping how each line looks (`looks`, one per line of `text`). */
export function splitSongTexts(text: string, looks?: string[]): SongText[] {
  const all = text.replace(/\r\n/g, "\n").split("\n");
  const known = looks && looks.length === all.length ? looks : undefined;
  // The pieces between page breaks.
  const chunks: { lines: string[]; looks: string[] }[] = [{ lines: [], looks: [] }];
  all.forEach((line, i) => {
    const parts = line.split(PAGE_BREAK);
    parts.forEach((part, k) => {
      if (k > 0) chunks.push({ lines: [], looks: [] });
      if (part || parts.length === 1) {
        chunks[chunks.length - 1].lines.push(part);
        chunks[chunks.length - 1].looks.push(known?.[i] ?? "");
      }
    });
  });
  const songs: SongText[] = [];
  const add = (chunk: { lines: string[]; looks: string[] }, from: number, to: number) =>
    songs.push({ text: chunk.lines.slice(from, to).join("\n"), looks: known && chunk.looks.slice(from, to) });
  for (const chunk of chunks) {
    const { lines } = chunk;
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
          add(chunk, start, j);
          start = j;
          verses = 0;
        }
      }
      verses += 1;
    }
    add(chunk, start, lines.length);
  }
  return songs.filter((s) => s.text.trim());
}

/**
 * How each line of a song looks: what the file said (Word: "i", "b sz:28"…), plus "lead"
 * when the line is indented with spaces or tabs. Looks that don't match the lines are ignored.
 */
export function lineLooks(text: string, looks?: string[]): string[] {
  const lines = normalizeText(text).split("\n");
  const known = looks && looks.length === lines.length ? looks : undefined;
  return lines.map((line, i) => [known?.[i] ?? "", /^[\t ]+\S/.test(line) ? "lead" : ""].filter(Boolean).join(" "));
}

/** A line without the indent that set a chorus apart. */
export const unindent = (line: string) => line.replace(/^[\t ]+/, "");

/** The look most of these lines have (the first one on a tie). */
export function lookOf(looks: string[]): string {
  const counts = new Map<string, number>();
  for (const look of looks) counts.set(look, (counts.get(look) ?? 0) + 1);
  let best = looks[0] ?? "";
  for (const [look, n] of counts) if (n > (counts.get(best) ?? 0)) best = look;
  return best;
}

/** Lines and their looks, without blank lines at either end. */
function trimLooked(lines: string[], looks: string[]): { lines: string[]; looks: string[] } {
  let a = 0;
  let b = lines.length;
  while (a < b && !lines[a].trim()) a += 1;
  while (b > a && !lines[b - 1].trim()) b -= 1;
  return { lines: lines.slice(a, b), looks: looks.slice(a, b) };
}

interface Stanza {
  lines: string[];
  looks: string[];
  /** Where it starts in the lines it was cut from. */
  start: number;
}

/** The stanzas (separated by blank lines) of some lines. */
function stanzas(lines: string[], looks: string[]): Stanza[] {
  const out: Stanza[] = [];
  let current: Stanza | null = null;
  lines.forEach((line, i) => {
    if (!line.trim()) {
      current = null;
      return;
    }
    if (!current) out.push((current = { lines: [], looks: [], start: i }));
    current.lines.push(line);
    current.looks.push(looks[i] ?? "");
  });
  return out;
}

/**
 * A song whose verses are numbered but whose chorus isn't marked: the chorus is the stanza,
 * after a verse's own text, that looks different from the verses, or that comes back after
 * several verses (or the one before verse 1 that comes back, or is typed differently).
 * Returns how it was found, after cutting the choruses out of the verses.
 */
function findUnmarkedChoruses(song: { header: string[]; headerLooks: string[]; blocks: SongBlock[] }): "format" | "repeats" | null {
  const { blocks } = song;
  if (blocks.length === 0 || blocks.some((b) => b.kind !== "verse")) return null;
  const parts = blocks.map((b) => stanzas(b.lines, b.looks));
  if (!parts.some((p) => p.length > 1) && !song.header.some((l) => l.trim())) return null;
  // How each verse's own text looks (with the marker's line when it has text), and most verses.
  const verseLooks = blocks.map((b, i) => lookOf([...(b.rest ? [b.markerLook] : []), ...(parts[i][0]?.looks ?? [])]));
  const usual = lookOf(verseLooks);
  const later = parts.flatMap((p) => p.slice(1).map((st) => key(st.lines)));
  const comesBack = (k: string) => later.filter((x) => x === k).length;

  let by: "format" | "repeats" | null = null;
  const found = (differs: boolean) => {
    if (differs) by = "format";
    else by ??= "repeats";
  };
  const choruses = new Set<string>();
  const out: SongBlock[] = [];
  blocks.forEach((block, i) => {
    const own = parts[i];
    let at = -1;
    for (let j = 1; j < own.length && at < 0; j++) {
      const look = lookOf(own[j].looks);
      const k = key(own[j].lines);
      const differs = look !== verseLooks[i] && look !== usual && own[j].lines.length >= 2;
      if (differs || comesBack(k) >= 2 || choruses.has(k)) {
        at = j;
        found(differs);
      }
    }
    if (at < 0) {
      out.push(block);
      return;
    }
    const cut = own[at].start;
    out.push({ ...block, ...trimLooked(block.lines.slice(0, cut), block.looks.slice(0, cut)) });
    const chorus = trimLooked(block.lines.slice(cut), block.looks.slice(cut));
    for (const st of own.slice(at)) choruses.add(key(st.lines));
    out.push({ kind: "chorus", number: null, markerLine: "", markerLook: "", rest: "", looks: chorus.looks, lines: chorus.lines.map(unindent) });
  });

  // A chorus sung first: the header's last stanza, when it comes back later or (3 lines or
  // more, which a header isn't) it's typed differently from the verses.
  const head = stanzas(song.header, song.headerLooks);
  const last = head[head.length - 1];
  if (last && last.lines.length >= 2 && !last.lines.some(isField)) {
    const k = key(last.lines);
    const differs = last.lines.length >= 3 && lookOf(last.looks) !== usual;
    if (differs || comesBack(k) >= 1 || choruses.has(k)) {
      found(differs);
      out.unshift({ kind: "chorus", number: null, markerLine: "", markerLook: "", rest: "", lines: last.lines.map(unindent), looks: last.looks });
      song.header = song.header.slice(0, last.start);
      song.headerLooks = song.headerLooks.slice(0, last.start);
    }
  }
  if (by) song.blocks = out;
  return by;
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

/**
 * Reads the header and the numbered blocks, or says why the song can't be read. `looks`
 * (one per line, from a Word file) helps find a chorus that has no marker.
 */
export function parseSong(text: string, looks?: string[]): { ok: true; parsed: ParsedSong } | { ok: false; reason: string } {
  const lines = normalizeText(text).split("\n");
  const lineLook = lineLooks(text, looks);
  let header: string[] = [];
  let headerLooks: string[] = [];
  let blocks: SongBlock[] = [];
  let current: SongBlock | null = null;
  lines.forEach((line, i) => {
    const marker = matchMarker(line);
    if (marker) {
      current = { kind: marker.kind, number: marker.number, markerLine: line.trim(), markerLook: lineLook[i], rest: marker.rest, lines: [], looks: [] };
      blocks.push(current);
    } else if (current) {
      current.lines.push(line);
      current.looks.push(lineLook[i]);
    } else {
      header.push(line);
      headerLooks.push(lineLook[i]);
    }
  });
  for (const block of blocks) Object.assign(block, trimLooked(block.lines, block.looks));

  // Trailing "Text: …, Music: …" lines after the last verse belong to nobody.
  const last = blocks[blocks.length - 1];
  if (last) {
    const parts = paragraphs(last.lines);
    if (parts.length > 1 && parts[parts.length - 1].every(isField)) {
      const tail = parts[parts.length - 1];
      const index = last.lines.lastIndexOf(tail[0]);
      Object.assign(last, trimLooked(last.lines.slice(0, index), last.looks.slice(0, index)));
    }
  }

  const song = { header, headerLooks, blocks };
  const chorusBy = findUnmarkedChoruses(song);
  ({ header, headerLooks, blocks } = song);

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
  return { ok: true, parsed: { header, fields, blocks, ...(chorusBy ? { chorusBy } : {}) } };
}

/** The lines a block shows: the marker removed (or kept as written). */
function blockLines(block: SongBlock, stripMarkers: boolean): string[] {
  if (!stripMarkers && block.markerLine) return [block.markerLine, ...block.lines];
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

/**
 * The song's parts: every verse, and every different chorus or bridge (the same text is the
 * same chorus; an empty "R." repeats the one before), named "Verse 1", "Chorus"…
 */
export function songUnits(parsed: ParsedSong, stripMarkers: boolean): SongStructure {
  const { blocks } = parsed;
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

  // "Chorus"; "Chorus" + "Final chorus" when a different one closes the song; else "Chorus 1"…
  const lastBlock = blocks[blocks.length - 1];
  const finalChorus = !explicitNumbers && chorusTexts.length === 2 && lastBlock.kind === "chorus" && occurrence[blocks.length - 1] === 1 && chorusUses[1] === 1;
  const chorusName = (i: number) => (chorusTexts.length === 1 ? "Chorus" : finalChorus ? (i === 0 ? "Chorus" : "Final chorus") : `Chorus ${i + 1}`);
  const bridgeName = (i: number) => (bridgeTexts.length === 1 ? "Bridge" : `Bridge ${i + 1}`);

  const units: Unit[] = [];
  const keys: string[] = [];
  const sequence: number[] = [];
  blocks.forEach((block, i) => {
    const id = block.kind === "verse" ? `verse:${block.number}` : `${block.kind}:${occurrence[i]}`;
    let unit = keys.indexOf(id);
    if (unit < 0) {
      const name = block.kind === "verse" ? `Verse ${block.number}` : block.kind === "chorus" ? chorusName(occurrence[i]) : bridgeName(occurrence[i]);
      unit = units.push({ kind: block.kind, name, lines: blockLines(block, stripMarkers) }) - 1;
      keys.push(id);
    }
    sequence.push(unit);
  });
  return { units, sequence };
}

/** The title, as the user chose: a first line, the "Title:" line or the file name. */
export function songTitle(parsed: ParsedSong, titleFrom: TitleSource, fileName?: string): string {
  const { blocks } = parsed;
  const verse = firstLine(blocks.find((b) => b.kind === "verse"));
  let title = verse;
  if (titleFrom === "chorus") title = firstLine(blocks.find((b) => b.kind === "chorus" && (b.rest || b.lines.length))) || verse;
  if (titleFrom === "header") {
    const field = TITLE_KEYS.map((k) => parsed.fields[k]).find(Boolean);
    title = field ? cleanTitle(field) : verse;
  }
  if (titleFrom === "file" && fileName) title = cleanTitle(fileName.replace(/\.[^.]+$/, "")) || verse;
  return title || "Untitled";
}
