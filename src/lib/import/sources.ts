import { readDocx } from "./docx";
import { readPptx } from "./pptx";

/** The files the import window accepts (the file picker's filter). */
export const IMPORT_ACCEPT = [
  ".txt,.text,.md,.lyrics,.docx,.pdf,.pptx,.ppsx,.ppt,.pps,.odp",
  "text/plain",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
].join(",");

export type SourceKind = "text" | "word" | "pdf" | "powerpoint";

export function sourceKind(name: string): SourceKind | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (!name.includes(".") || ["txt", "text", "md", "lyrics"].includes(ext)) return "text";
  if (ext === "docx" || ext === "docm") return "word";
  if (ext === "pdf") return "pdf";
  if (["pptx", "pptm", "ppsx", "ppt", "pps", "odp"].includes(ext)) return "powerpoint";
  return null;
}

/** Text files may be UTF-8, UTF-16 (with a BOM) or the old Windows encodings. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "");
  } catch {
    // Romanian and other Central European song books were often typed in Windows-1250.
    return new TextDecoder("windows-1250").decode(bytes);
  }
}

/** A PDF or a presentation: it can come in as text slides or as pictures. */
export interface DocInfo {
  kind: "pdf" | "powerpoint";
  pages: number;
  /** Pages with pictures of their own. */
  pictures: number;
  /** The text can't be read here (old .ppt, .odp): only pictures, through the server. */
  noText?: boolean;
}

export interface SourceRead {
  text: string;
  /** Word files: how each line of `text` looks (a chorus is often typed differently). */
  looks?: string[];
  doc?: DocInfo;
}

/** The text of a file the user picked, or an error saying why it can't be read. */
export async function readSource(file: File): Promise<SourceRead> {
  const kind = sourceKind(file.name);
  const ext = file.name.toLowerCase().split(".").pop();
  if (ext === "doc") throw new Error("Old Word files (.doc) can't be read: open it in Word and save it as .docx.");
  if (ext === "odt" || ext === "rtf") throw new Error(`.${ext} files can't be read: save it as .docx or .txt.`);
  if (!kind) throw new Error("This kind of file can't be imported.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  switch (kind) {
    case "word":
      return readDocx(bytes);
    case "pdf": {
      const { readPdf } = await import("./pdf");
      const info = await readPdf(bytes);
      return { text: info.text, doc: { kind: "pdf", pages: info.pages, pictures: info.pictures } };
    }
    case "powerpoint": {
      if (!["pptx", "pptm", "ppsx"].includes(ext ?? "")) return { text: "", doc: { kind: "powerpoint", pages: 0, pictures: 0, noText: true } };
      const info = readPptx(bytes);
      return { text: info.text, doc: { kind: "powerpoint", pages: info.slides, pictures: info.pictures } };
    }
    default:
      return { text: decodeText(bytes) };
  }
}
