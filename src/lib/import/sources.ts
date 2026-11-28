import { docxToText } from "./docx";

/** The files the import window accepts (the file picker's filter). */
export const IMPORT_ACCEPT = ".txt,.text,.md,.lyrics,.docx,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export type SourceKind = "text" | "word";

export function sourceKind(name: string): SourceKind | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (["txt", "text", "md", "lyrics", ""].includes(ext)) return "text";
  if (ext === "docx" || ext === "docm") return "word";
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

/** The text of a file the user picked, or an error saying why it can't be read. */
export async function readSource(file: File): Promise<string> {
  const kind = sourceKind(file.name);
  const ext = file.name.toLowerCase().split(".").pop();
  if (ext === "doc") throw new Error("Old Word files (.doc) can't be read: open it in Word and save it as .docx.");
  if (ext === "odt" || ext === "rtf") throw new Error(`.${ext} files can't be read: save it as .docx or .txt.`);
  if (!kind) throw new Error("This kind of file can't be imported.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  return kind === "word" ? docxToText(bytes) : decodeText(bytes);
}
