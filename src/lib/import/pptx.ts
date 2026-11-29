import { strFromU8, unzipSync } from "fflate";

const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

export interface PptxInfo {
  /** Slides shown (hidden ones are left out). */
  slides: number;
  /** Every slide's text, separated by blank lines; a title slide becomes "Title: …". */
  text: string;
  /** Slides with pictures, charts or videos of their own (backgrounds don't count). */
  pictures: number;
}

function parse(files: Record<string, Uint8Array>, name: string): Document | null {
  const data = files[name];
  if (!data) return null;
  const doc = new DOMParser().parseFromString(strFromU8(data), "application/xml");
  return doc.getElementsByTagName("parsererror").length ? null : doc;
}

/** Slide files in the order the presentation shows them. */
function slideOrder(files: Record<string, Uint8Array>): string[] {
  const presentation = parse(files, "ppt/presentation.xml");
  const rels = parse(files, "ppt/_rels/presentation.xml.rels");
  const targets = new Map<string, string>();
  for (const rel of Array.from(rels?.getElementsByTagName("Relationship") ?? [])) {
    const target = rel.getAttribute("Target") ?? "";
    targets.set(rel.getAttribute("Id") ?? "", target.startsWith("/") ? target.slice(1) : `ppt/${target}`);
  }
  const ordered = Array.from(presentation?.getElementsByTagNameNS(P, "sldId") ?? [])
    .map((id) => targets.get(id.getAttributeNS(R, "id") ?? id.getAttribute("r:id") ?? "") ?? "")
    .filter((path) => files[path]);
  if (ordered.length) return ordered;
  // No presentation.xml: by number.
  return Object.keys(files)
    .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
    .sort((a, b) => Number(a.match(/\d+/g)!.pop()) - Number(b.match(/\d+/g)!.pop()));
}

function paragraphText(p: Element): string {
  let text = "";
  for (const el of Array.from(p.children)) {
    if (el.localName === "r" || el.localName === "fld") text += Array.from(el.getElementsByTagNameNS(A, "t")).map((t) => t.textContent ?? "").join("");
    else if (el.localName === "br") text += "\n";
  }
  return text;
}

interface Shape {
  y: number;
  x: number;
  title: boolean;
  lines: string[];
}

/** Text shapes and tables, top to bottom, left to right. */
function shapes(slide: Document): Shape[] {
  const out: Shape[] = [];
  const bodies = [...Array.from(slide.getElementsByTagNameNS(P, "txBody")), ...Array.from(slide.getElementsByTagNameNS(A, "tc")).map((tc) => tc.getElementsByTagNameNS(A, "txBody")[0]).filter(Boolean)];
  for (const body of bodies) {
    const shape = body.closest("sp, graphicFrame") ?? body.parentElement!;
    const off = shape.getElementsByTagNameNS(A, "off")[0];
    const ph = shape.getElementsByTagNameNS(P, "ph")[0];
    const type = ph?.getAttribute("type") ?? "";
    const lines = Array.from(body.getElementsByTagNameNS(A, "p"))
      .flatMap((p) => paragraphText(p).split("\n"))
      .map((l) => l.replace(/\s+/g, " ").trim())
      .filter(Boolean);
    if (lines.length === 0) continue;
    out.push({ y: Number(off?.getAttribute("y") ?? 0), x: Number(off?.getAttribute("x") ?? 0), title: type === "ctrTitle" || type === "title", lines });
  }
  return out.sort((a, b) => a.y - b.y || a.x - b.x);
}

function hasPictures(slide: Document): boolean {
  const tree = slide.getElementsByTagNameNS(P, "spTree")[0];
  if (!tree) return false;
  if (tree.getElementsByTagNameNS(P, "pic").length > 0) return true;
  // Charts, diagrams (SmartArt) and other objects in frames.
  return Array.from(tree.getElementsByTagNameNS(A, "graphicData")).some((g) => !(g.getAttribute("uri") ?? "").endsWith("/table"));
}

export function readPptx(data: Uint8Array): PptxInfo {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data, { filter: (f) => f.name.startsWith("ppt/slides/slide") || f.name === "ppt/presentation.xml" || f.name === "ppt/_rels/presentation.xml.rels" });
  } catch {
    throw new Error("This is not a PowerPoint file (.pptx). Old .ppt files must be saved as .pptx (or PDF) first.");
  }
  const paragraphs: string[] = [];
  let slides = 0;
  let pictures = 0;
  slideOrder(files).forEach((path) => {
    const slide = parse(files, path);
    if (!slide) return;
    const root = slide.documentElement;
    if (root.getAttribute("show") === "0" || root.getAttribute("show") === "false") return;
    slides += 1;
    if (hasPictures(slide)) pictures += 1;
    const found = shapes(slide);
    if (found.length === 0) return;
    // A first slide with only a title (and subtitle) names the song.
    if (paragraphs.length === 0 && found.some((s) => s.title) && found.length <= 2 && found.every((s) => s.lines.length <= 2)) {
      const title = found.find((s) => s.title)!.lines.join(" ");
      paragraphs.push(`Title: ${title}`);
      return;
    }
    paragraphs.push(found.flatMap((s) => s.lines).join("\n"));
  });
  return { slides, text: paragraphs.join("\n\n"), pictures };
}
