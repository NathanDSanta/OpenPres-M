/**
 * PDF files with pdf.js (loaded only when a PDF is imported): their text, whether they
 * hold pictures, and their pages drawn as pictures.
 */
import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";

type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");

let loading: Promise<PdfJs> | null = null;

/** The "legacy" build also runs in older system webviews (Linux, older macOS). */
function pdfjs(): Promise<PdfJs> {
  loading ??= (async () => {
    const [lib, worker] = await Promise.all([import("pdfjs-dist/legacy/build/pdf.mjs"), import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url")]);
    lib.GlobalWorkerOptions.workerSrc = worker.default;
    return lib;
  })();
  return loading;
}

export async function openPdf(data: Uint8Array): Promise<PDFDocumentProxy> {
  const lib = await pdfjs();
  try {
    // pdf.js takes the buffer over: give it a copy.
    return await lib.getDocument({ data: data.slice() }).promise;
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    if (name === "PasswordException") throw new Error("The PDF is protected with a password.");
    throw new Error("The PDF could not be read.");
  }
}

interface TextPiece {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One page's text: lines in reading order, a blank line where the text leaves a gap. */
export async function pageText(doc: PDFDocumentProxy, n: number): Promise<string> {
  const page = await doc.getPage(n);
  const content = await page.getTextContent();
  const pieces: TextPiece[] = [];
  for (const item of content.items) {
    if (!("str" in item) || !item.str.trim()) continue;
    const [a, b, , , x, y] = item.transform as number[];
    pieces.push({ str: item.str, x, y, width: item.width, height: item.height || Math.hypot(a, b) || 10 });
  }
  pieces.sort((p, q) => q.y - p.y || p.x - q.x);

  // Pieces on the same baseline make a line.
  const lines: { y: number; height: number; pieces: TextPiece[] }[] = [];
  for (const piece of pieces) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line.y - piece.y) < Math.max(2, Math.min(line.height, piece.height) * 0.5)) line.pieces.push(piece);
    else lines.push({ y: piece.y, height: piece.height, pieces: [piece] });
  }
  const texts = lines.map((line) => {
    line.pieces.sort((p, q) => p.x - q.x);
    let text = "";
    let end = -Infinity;
    for (const piece of line.pieces) {
      if (text && piece.x - end > piece.height * 0.15 && !/\s$/.test(text) && !/^\s/.test(piece.str)) text += " ";
      text += piece.str;
      end = piece.x + piece.width;
    }
    return text.replace(/\s+/g, " ").trim();
  });

  // A gap clearly bigger than the usual line spacing starts a new paragraph.
  const gaps = lines.slice(1).map((line, i) => lines[i].y - line.y);
  const usual = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] ?? 0;
  const out: string[] = [];
  texts.forEach((text, i) => {
    if (i > 0 && usual > 0 && gaps[i - 1] > usual * 1.45) out.push("");
    out.push(text);
  });
  return out.join("\n");
}

/** Whether a page draws pictures (photos, scans, drawings saved as images). */
export async function pageHasPictures(doc: PDFDocumentProxy, n: number): Promise<boolean> {
  const lib = await pdfjs();
  const page = await doc.getPage(n);
  const ops = await page.getOperatorList();
  const images = new Set([lib.OPS.paintImageXObject, lib.OPS.paintInlineImageXObject, lib.OPS.paintImageXObjectRepeat, lib.OPS.paintImageMaskXObject]);
  return ops.fnArray.some((fn) => images.has(fn));
}

export interface PdfInfo {
  pages: number;
  /** The pages' text, separated by blank lines. */
  text: string;
  /** Pages with pictures. */
  pictures: number;
}

export async function readPdf(data: Uint8Array): Promise<PdfInfo> {
  const doc = await openPdf(data);
  try {
    const texts: string[] = [];
    let pictures = 0;
    for (let n = 1; n <= doc.numPages; n++) {
      texts.push(await pageText(doc, n));
      if (await pageHasPictures(doc, n)) pictures += 1;
    }
    return { pages: doc.numPages, text: texts.filter((t) => t.trim()).join("\n\n"), pictures };
  } finally {
    void doc.loadingTask.destroy();
  }
}

/** A page drawn as a PNG that fits in `width` × `height`. */
export async function renderPage(doc: PDFDocumentProxy, n: number, width: number, height: number): Promise<Blob> {
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(width / base.width, height / base.height);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  await page.render({ canvas, viewport, background: "#ffffff" }).promise;
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  page.cleanup();
  if (!blob) throw new Error("The page could not be drawn.");
  return blob;
}
