import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ClipboardPaste, CopyCheck, FileText, FolderOpen, Images, LoaderCircle, Plus } from "lucide-react";
import Modal from "@/components/ui/Modal";
import { libraryApi, markChanged, mediaApi, playlistApi, systemApi, themesApi } from "@/api";
import { buildImport, METHOD_LABELS, type BuildResult } from "@/lib/import/build";
import { SHAPE_LABELS } from "@/lib/import/units";
import Select from "@/components/ui/Select";
import { cleanTitle, splitSongTexts, type SongText } from "@/lib/import/song";
import { IMPORT_ACCEPT, readSource, type DocInfo } from "@/lib/import/sources";
import type { AutoTemplates, ConverterInfo, ImportTemplate, Library, Playlist, Theme } from "@/types";
import ImportSettings, { loadChoices, saveChoices, type DocMode, type ImportChoices } from "./ImportSettings";
import PicturesPreview from "./PicturesPreview";
import SongPreview, { shortName } from "./SongPreview";
import "./ImportSongDialog.css";

/** The arrangement that repeats the chorus after every verse ("main", like a new arrangement in the editor). */
const SUNG_ORDER = "main";
/** Pages are drawn to fit a 1080p screen. */
const PICTURE_SIZE = { width: 1920, height: 1080 };
/** The group of a picture presentation. */
const PICTURE_GROUP = "Slides";

/** A file (or the clipboard) the user gave. */
interface Source {
  id: number;
  fileName: string;
  /** The original file, kept for the Import review folder. */
  file?: File;
  text: string;
  /** Word files: how each line looks. */
  looks?: string[];
  /** PDF and presentations. */
  doc?: DocInfo;
  /** The file couldn't be read at all. */
  readError?: string;
}

/** What gets imported: one song (of a file holding one or several), or a file's pages as picture slides. */
interface Entry {
  key: string;
  source: Source;
  kind: "song" | "pictures";
  /** Which song of the file (0-based) and how many the file holds. */
  index: number;
  total: number;
  text: string;
  /** How each line looks (Word files; kept while an edit keeps the lines). */
  looks?: string[];
  /** The user changed the text. */
  edited: boolean;
  /** The user typed a title. */
  title?: string;
}

/** A file's pages, as the picture slides of a presentation. */
interface PicturesResult {
  ok: true;
  pictures: true;
  title: string;
  pages: number;
}
type EntryResult = (BuildResult & { pictures?: undefined }) | PicturesResult;

type Outcome =
  | { kind: "imported" }
  | { kind: "pictures"; folder: string; pages: number }
  | { kind: "review"; reason: string; saved: string | null; error?: string }
  | { kind: "failed"; reason: string };

let nextId = 1;

const normalizeTitle = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** A song's first lines, to tell whether two songs with the same title are the same song. */
function firstLines(texts: string[]): string[] {
  return texts
    .flatMap((t) => t.split("\n"))
    .map((l) => normalizeTitle(l).replace(/^\d+\s+/, ""))
    .filter(Boolean)
    .slice(0, 4);
}

const sameLines = (a: string[], b: string[]) => a.length > 0 && a.length === b.length && a.every((line, i) => line === b[i]);

/** Another song with the same title: in the library, or earlier in this import. */
type SameTitle = { in: "library"; ids: string[] } | { in: "import"; index: number };

function entryLabel(entry: Entry) {
  return entry.total > 1 ? `${entry.source.fileName} · ${entry.index + 1} of ${entry.total}` : entry.source.fileName;
}

/** The name the song gets in the Import review folder. */
function reviewName(entry: Entry): string {
  const { file, fileName } = entry.source;
  if (file && entry.total === 1 && !entry.edited) return file.name;
  const base = fileName.replace(/\.[^.]+$/, "") || "Clipboard";
  return `${base}${entry.total > 1 ? ` - song ${entry.index + 1}` : ""}.txt`;
}

function errorText(err: unknown) {
  return err instanceof Error ? err.message : String(err);
}

function fileTitle(name: string) {
  return cleanTitle(name.replace(/\.[^.]+$/, "")) || "Pictures";
}

/** Picture slides or text slides for a PDF / PowerPoint file. */
function docMode(source: Source, choice: DocMode, converter: ConverterInfo | null): "song" | "pictures" {
  const doc = source.doc;
  if (!doc || source.readError) return "song";
  if (doc.noText) return "pictures";
  if (choice === "text") return "song";
  // The server turns PowerPoint into pictures; when it can't, the slides' text comes in.
  if (doc.kind === "powerpoint" && converter && !converter.available) return "song";
  return "pictures";
}

export default function ImportSongDialog({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState<"source" | "review" | "done">("source");
  const [sources, setSources] = useState<Source[]>([]);
  const [edits, setEdits] = useState<Map<string, string>>(new Map());
  const [titles, setTitles] = useState<Map<string, string>>(new Map());
  const [selected, setSelected] = useState(0);
  const [choices, setChoices] = useState<ImportChoices>(loadChoices);
  const [pasteMode, setPasteMode] = useState(false);
  const [pasted, setPasted] = useState("");
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [templates, setTemplates] = useState<ImportTemplate[]>([]);
  const [auto, setAuto] = useState<AutoTemplates | null>(null);
  /** A template chosen for one song (its key), over the one for all. */
  const [songTemplates, setSongTemplates] = useState<Map<string, string>>(new Map());
  const [converter, setConverter] = useState<ConverterInfo | null>(null);
  const [theme, setTheme] = useState<Theme | null>(null);
  /** The library's songs by title (normalized). */
  const [existing, setExisting] = useState<Map<string, string[]>>(new Map());
  /** The first lines of library songs with a title an imported song has too (null: unreadable). */
  const [libraryLines, setLibraryLines] = useState<Map<string, string[] | null>>(new Map());
  const asked = useRef(new Set<string>());
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState<{ done: number; total: number } | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number; detail?: string } | null>(null);
  const [outcomes, setOutcomes] = useState<Map<string, Outcome>>(new Map());
  const [reviewFolder, setReviewFolder] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  // PDFs of the sources shown as pictures (presentations are converted by the server).
  const pdfs = useRef(new Map<number, Promise<Uint8Array>>());

  const change = (patch: Partial<ImportChoices>) => setChoices((c) => ({ ...c, ...patch }));

  useEffect(() => {
    void Promise.all([libraryApi.listLibraries(), playlistApi.list(), systemApi.getTemplates()])
      .then(([libs, pls, tpl]) => {
        setLibraries(libs);
        setPlaylists(pls);
        setTemplates(tpl.templates);
        setAuto(tpl.auto ?? null);
        setChoices((c) => ({
          ...c,
          libraryId: libs.some((l) => l.id === c.libraryId) ? c.libraryId : libs[0]?.id ?? "",
          template: ["auto", "builtin", "none"].includes(c.template) || tpl.templates.some((t) => t.id === c.template) ? c.template : "auto",
        }));
      })
      .catch((err) => setError(errorText(err)));
    // Older servers can't convert presentations.
    void systemApi
      .converter()
      .then(setConverter)
      .catch(() => setConverter({ available: false, with: null }));
  }, []);

  useEffect(() => {
    if (!choices.themeId) {
      setTheme(null);
      return;
    }
    void themesApi
      .get(choices.themeId)
      .then((t) => {
        setTheme(t);
        setChoices((c) => (t.designs.some((d) => d.id === c.designId) ? c : { ...c, designId: t.designs[0]?.id ?? "" }));
      })
      .catch(() => change({ themeId: "", designId: "" }));
  }, [choices.themeId]);

  // Titles already in the library: a song with one of them gets a number.
  useEffect(() => {
    if (!choices.libraryId) return;
    let cancelled = false;
    void libraryApi
      .listPresentations(choices.libraryId)
      .then((list) => {
        if (cancelled) return;
        const byTitle = new Map<string, string[]>();
        for (const p of list) byTitle.set(normalizeTitle(p.title), [...(byTitle.get(normalizeTitle(p.title)) ?? []), p.id]);
        setExisting(byTitle);
      })
      .catch(() => !cancelled && setExisting(new Map()));
    return () => {
      cancelled = true;
    };
  }, [choices.libraryId]);

  // Every source gives its songs (a file may hold several), or one set of pictures.
  const splits = useRef(new Map<number, SongText[]>());
  const entries = useMemo<Entry[]>(
    () =>
      sources.flatMap((source): Entry[] => {
        if (docMode(source, choices.docMode, converter) === "pictures") {
          const key = `${source.id}:pictures`;
          return [{ key, source, kind: "pictures", index: 0, total: 1, text: "", edited: false, title: titles.get(key) }];
        }
        let songs = splits.current.get(source.id);
        if (!songs) {
          songs = source.readError ? [{ text: "" }] : splitSongTexts(source.text, source.looks);
          if (songs.length === 0) songs = [{ text: "" }];
          splits.current.set(source.id, songs);
        }
        const total = songs.length;
        return songs.map((song, index) => {
          const key = `${source.id}:${index}`;
          const text = edits.get(key) ?? song.text;
          const looks = song.looks && text.split("\n").length === song.looks.length ? song.looks : undefined;
          return { key, source, kind: "song", index, total, text, looks, edited: edits.has(key), title: titles.get(key) };
        });
      }),
    [sources, edits, titles, choices.docMode, converter],
  );

  // Each song is read again only when its text or the choices change (not on every title key).
  const cache = useRef(new Map<string, { text: string; looks?: string[]; key: string; result: BuildResult }>());
  const results = useMemo<EntryResult[]>(() => {
    const shared = JSON.stringify([choices.split, choices.stripMarkers, choices.titleFrom, choices.sungOrder, templates, auto]);
    return entries.map((entry): EntryResult => {
      const { source } = entry;
      if (source.readError) return { ok: false, reason: source.readError };
      if (entry.kind === "pictures") {
        if (source.doc?.kind === "powerpoint" && converter && !converter.available) {
          return { ok: false, reason: "This kind of PowerPoint file can only come in as pictures, which needs PowerPoint or LibreOffice on the server's computer. Save it as .pptx or PDF." };
        }
        return { ok: true, pictures: true, title: fileTitle(source.fileName), pages: source.doc?.pages ?? 0 };
      }
      if (!entry.text.trim() && source.doc) return { ok: false, reason: "No text was found in this file. Import it as picture slides." };
      const template = songTemplates.get(entry.key) ?? choices.template;
      const key = `${template}|${shared}`;
      const hit = cache.current.get(entry.key);
      if (hit && hit.text === entry.text && hit.key === key && hit.looks === entry.looks) return hit.result;
      const options = { ...choices, template, auto, plainName: source.doc ? "Slide" : undefined };
      const result = buildImport(entry.text, options, templates, source.file ? source.fileName : undefined, entry.looks);
      cache.current.set(entry.key, { text: entry.text, looks: entry.looks, key, result });
      return result;
    });
  }, [entries, choices, templates, auto, songTemplates, converter]);

  // A title the library (or an earlier song of this import) has already: both are kept, this
  // one gets a number, "Title (2)". A title the user typed is kept as typed.
  const named = useMemo(() => {
    const titles = new Map<number, string>();
    const same = new Map<number, SameTitle>();
    const taken = new Set(existing.keys());
    const first = new Map<string, number>();
    entries.forEach((entry, i) => {
      const r = results[i];
      if (!r?.ok) return;
      const base = (entry.title ?? r.title).trim();
      const key = normalizeTitle(base);
      const inLibrary = existing.get(key);
      const earlier = first.get(key);
      if (inLibrary?.length) {
        // Its numbered versions too ("Title (2)"): one of them may be this very song.
        const ids = [...existing].flatMap(([title, list]) => (title === key || (title.startsWith(`${key} `) && /^\d+$/.test(title.slice(key.length + 1))) ? list : []));
        same.set(i, { in: "library", ids });
      }
      else if (earlier != null) same.set(i, { in: "import", index: earlier });
      else first.set(key, i);
      let title = base;
      if (taken.has(key) && entry.title == null) {
        for (let n = 2; ; n++) {
          if (taken.has(normalizeTitle(`${base} (${n})`))) continue;
          title = `${base} (${n})`;
          break;
        }
      }
      taken.add(normalizeTitle(title));
      titles.set(i, title);
    });
    return { titles, same };
  }, [entries, results, existing]);

  const titleOf = (i: number) => {
    const r = results[i];
    return (named.titles.get(i) ?? entries[i]?.title ?? (r?.ok ? r.title : "")).trim();
  };

  // The first lines of the library songs with the same title, to compare the lyrics.
  useEffect(() => {
    for (const same of named.same.values()) {
      if (same.in !== "library") continue;
      for (const id of same.ids) {
        if (asked.current.has(id)) continue;
        asked.current.add(id);
        void libraryApi
          .getSlides(id)
          .then((r) => firstLines(r.slides.map((slide) => slide.text)))
          .catch(() => null)
          .then((lines) => setLibraryLines((map) => new Map(map).set(id, lines)));
      }
    }
  }, [named]);

  /** "Same title in the library, other lyrics"… for a song that got a number (or typed a taken title). */
  const sameTitleNote = (i: number): string | null => {
    const same = named.same.get(i);
    const r = results[i];
    if (!same || !r?.ok) return null;
    const mine = r.pictures ? undefined : firstLines(r.groups.flatMap((g) => g.slides.map((slide) => slide.text)));
    let theirs: (string[] | null | undefined)[];
    if (same.in === "library") theirs = same.ids.map((id) => libraryLines.get(id));
    else {
      const other = results[same.index];
      theirs = [other?.ok && !other.pictures ? firstLines(other.groups.flatMap((g) => g.slides.map((slide) => slide.text))) : undefined];
    }
    // The same lyrics as any of them; other lyrics once all could be read.
    const lyrics = !mine ? null : theirs.some((t) => t && sameLines(mine, t)) ? "same" : theirs.every((t) => t) ? "other" : null;
    const where = same.in === "library" ? "in the library" : `as ${entryLabel(entries[same.index])}`;
    const note = lyrics === "same" ? `Same title and lyrics ${where}` : lyrics === "other" ? `Same title ${where}, other lyrics` : `Same title ${where}`;
    return entries[i]?.title != null ? `${note} (kept as typed)` : note;
  };

  const batch = entries.length > 1;
  const hasDocs = sources.some((s) => s.doc);
  const readyCount = entries.filter((_, i) => results[i]?.ok).length;
  const problemCount = results.filter((r) => !r.ok).length;
  const numberedCount = [...named.same.keys()].filter((i) => entries[i]?.title == null).length;

  const setMapValue = (set: typeof setEdits, key: string, value: string) =>
    set((map) => {
      const next = new Map(map);
      next.set(key, value);
      return next;
    });

  /** The PDF to draw a source's pages from. */
  const pdfOf = (source: Source): Promise<Uint8Array> => {
    let pdf = pdfs.current.get(source.id);
    if (!pdf) {
      const file = source.file!;
      pdf = source.doc?.kind === "pdf" ? file.arrayBuffer().then((b) => new Uint8Array(b)) : systemApi.convertToPdf(file);
      pdf.catch(() => pdfs.current.delete(source.id));
      pdfs.current.set(source.id, pdf);
    }
    return pdf;
  };

  /** Reads the files and adds them to the list. */
  const addFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setError(null);
    const added: Source[] = [];
    for (const [n, file] of files.entries()) {
      setReading({ done: n, total: files.length });
      try {
        const read = await readSource(file);
        const empty = !read.text.trim() && !read.doc;
        added.push({ id: nextId++, fileName: file.name, file, ...read, readError: empty ? "The file has no text." : undefined });
      } catch (err) {
        added.push({ id: nextId++, fileName: file.name, file, text: "", readError: errorText(err) });
      }
    }
    setReading(null);
    if (sources.length === 0) setSelected(0);
    setSources((list) => [...list, ...added]);
    setStep("review");
  };

  const addText = (text: string) => {
    setSources([{ id: nextId++, fileName: "Clipboard", text }]);
    setSelected(0);
    setStep("review");
  };

  const fromClipboard = async () => {
    setError(null);
    try {
      const content = await navigator.clipboard.readText();
      if (content.trim()) {
        addText(content);
        return;
      }
    } catch {
      /* permission denied: paste by hand */
    }
    setPasteMode(true);
  };

  const back = () => {
    setSources([]);
    setEdits(new Map());
    setTitles(new Map());
    setSongTemplates(new Map());
    setOutcomes(new Map());
    splits.current.clear();
    pdfs.current.clear();
    setPasteMode(false);
    setPasted("");
    setError(null);
    setStep("source");
  };

  /**
   * Draws every page, keeps the pictures in a Media folder named after the file, and makes a
   * presentation whose slides show them.
   */
  const importPictures = async (entry: Entry, title: string, report: (detail: string) => void): Promise<{ outcome: Outcome; id: string }> => {
    const { openPdf, renderPage } = await import("@/lib/import/pdf");
    report(entry.source.doc?.kind === "powerpoint" ? `Converting ${entry.source.fileName}…` : `Opening ${entry.source.fileName}…`);
    const doc = await openPdf(await pdfOf(entry.source));
    try {
      const taken = new Set((await mediaApi.playlists()).map((p) => p.name.toLowerCase()));
      const base = title || "Slides";
      let name = base;
      for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (${n})`;
      const folder = await mediaApi.createPlaylist({ name, kind: "image", items: [], end_action: "stop", bus: 1, mono: false, fit: "contain", image_seconds: 0 });
      const digits = String(doc.numPages).length;
      const images: string[] = [];
      for (let n = 1; n <= doc.numPages; n++) {
        report(`${entry.source.fileName}: page ${n} of ${doc.numPages}`);
        const blob = await renderPage(doc, n, PICTURE_SIZE.width, PICTURE_SIZE.height);
        const file = new File([blob], `${name} ${String(n).padStart(Math.max(2, digits), "0")}.png`, { type: "image/png" });
        images.push((await mediaApi.import(file, { id: folder.id })).id);
      }
      const metadata: Record<string, string> = { title: base.replace(/\n/g, " ") };
      if (choices.themeId) metadata.theme = choices.themeId;
      if (choices.themeId && choices.designId) metadata.design = choices.designId;
      const presentation = await libraryApi.createPresentation(choices.libraryId, {
        nameid: base,
        metadata,
        groups: [{ name: PICTURE_GROUP, slides: images.map((image) => ({ text: "", image })) }],
      });
      return { outcome: { kind: "pictures", folder: name, pages: doc.numPages }, id: presentation.id };
    } finally {
      void doc.loadingTask.destroy();
    }
  };

  const runImport = async () => {
    if (entries.some((_, i) => results[i]?.ok) && !choices.libraryId) {
      setError("Choose the library to import into.");
      return;
    }
    if (!batch && !titleOf(0)) {
      setError("Enter a title.");
      return;
    }
    setError(null);
    saveChoices(choices);
    const total = entries.length;
    setProgress({ done: 0, total });
    const done = new Map<string, Outcome>();
    const created: string[] = [];
    // Problems are saved for review at the end; a set of pictures that fails joins them.
    const problems: { entry: Entry; reason: string }[] = [];
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const result = results[i];
      if (!result.ok) {
        problems.push({ entry, reason: result.reason });
      } else if (result.pictures) {
        try {
          const made = await importPictures(entry, titleOf(i), (detail) => setProgress({ done: i, total, detail }));
          created.push(made.id);
          done.set(entry.key, made.outcome);
        } catch (err) {
          problems.push({ entry, reason: errorText(err) });
        }
      } else {
        try {
          const metadata: Record<string, string> = { title: titleOf(i).replace(/\n/g, " ") };
          if (choices.themeId) metadata.theme = choices.themeId;
          if (choices.themeId && choices.designId) metadata.design = choices.designId;
          const presentation = await libraryApi.createPresentation(choices.libraryId, { nameid: titleOf(i), metadata, groups: result.groups });
          if (result.order) await libraryApi.setArrangement(presentation.id, SUNG_ORDER, { order: result.order }).catch(() => undefined);
          created.push(presentation.id);
          done.set(entry.key, { kind: "imported" });
        } catch (err) {
          done.set(entry.key, { kind: "failed", reason: errorText(err) });
        }
      }
      setProgress({ done: i + 1, total });
    }
    // What couldn't be imported is kept on the server, to be added by hand.
    for (const { entry, reason } of problems) {
      const body = entry.source.file && entry.total === 1 && !entry.edited ? entry.source.file : new Blob([entry.text], { type: "text/plain;charset=utf-8" });
      try {
        const saved = await systemApi.saveForReview(reviewName(entry), reason, body);
        done.set(entry.key, { kind: "review", reason, saved: saved.name });
      } catch (err) {
        done.set(entry.key, { kind: "review", reason, saved: null, error: errorText(err) });
      }
    }
    let folder: string | null = null;
    if ([...done.values()].some((o) => o.kind === "review" && o.saved)) {
      folder = await systemApi.importReview().then((r) => r.folder).catch(() => null);
    }
    if (choices.playlistId && created.length) {
      try {
        const playlist = await playlistApi.get(choices.playlistId);
        await playlistApi.update(choices.playlistId, { name: playlist.name, presentation_ids: [...playlist.presentation_ids, ...created] });
      } catch (err) {
        setError(`The songs were imported but not added to the playlist: ${errorText(err)}`);
      }
    }
    if (created.length) markChanged();
    setProgress(null);
    setOutcomes(done);
    setReviewFolder(folder);
    const only = done.get(entries[0].key)?.kind;
    if (!batch && (only === "imported" || only === "pictures")) {
      onClose();
      return;
    }
    setStep("done");
  };

  const openReview = async () => {
    try {
      await systemApi.openReviewFolder();
    } catch (err) {
      setError(reviewFolder ? `It can only be opened on the server's computer: ${reviewFolder}` : errorText(err));
    }
  };

  const dropZone = {
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      setDragging(true);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (e.currentTarget === e.target) setDragging(false);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      void addFiles(Array.from(e.dataTransfer.files));
    },
  };

  const filePicker = (
    <input
      ref={fileInput}
      type="file"
      multiple
      accept={IMPORT_ACCEPT}
      hidden
      onChange={(e) => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = "";
        void addFiles(files);
      }}
    />
  );

  if (step === "source") {
    return (
      <Modal title="Import" onClose={onClose}>
        {filePicker}
        {!pasteMode ? (
          <div className={`import-drop${dragging ? " dragging" : ""}`} {...dropZone}>
            <div className="import-sources">
              <button className="import-source" disabled={reading !== null} onClick={() => fileInput.current?.click()}>
                {reading ? <LoaderCircle size={28} className="spin" /> : <FileText size={28} />}
                <strong>From files</strong>
                <span>{reading ? `Reading ${reading.done + 1} of ${reading.total}…` : "Word, PDF, PowerPoint or text files, one or many"}</span>
              </button>
              <button className="import-source" onClick={() => void fromClipboard()}>
                <ClipboardPaste size={28} />
                <strong>From the clipboard</strong>
                <span>Lyrics you copied</span>
              </button>
            </div>
            <p className="muted small import-drop-hint">You can also drop files here.</p>
          </div>
        ) : (
          <div className="field">
            <label>Paste the lyrics (Ctrl/⌘ + V)</label>
            <textarea className="textarea" rows={12} autoFocus value={pasted} onChange={(e) => setPasted(e.target.value)} />
            <div className="page-actions" style={{ justifyContent: "flex-end" }}>
              <button className="btn" onClick={() => setPasteMode(false)}>Back</button>
              <button className="btn btn-primary" disabled={!pasted.trim()} onClick={() => addText(pasted)}>
                Continue
              </button>
            </div>
          </div>
        )}
        {error && <div className="alert alert-error" style={{ marginTop: 12 }}>{error}</div>}
      </Modal>
    );
  }

  if (step === "done") {
    const list = entries.map((entry) => ({ entry, outcome: outcomes.get(entry.key) }));
    const imported = list.filter((x) => x.outcome?.kind === "imported" || x.outcome?.kind === "pictures").length;
    const pictures = list.filter((x) => x.outcome?.kind === "pictures");
    const problems = list.filter((x) => x.outcome && x.outcome.kind !== "imported" && x.outcome.kind !== "pictures");
    const library = libraries.find((l) => l.id === choices.libraryId)?.name ?? "the library";
    const savedForReview = problems.some((x) => x.outcome?.kind === "review" && x.outcome.saved);
    return (
      <Modal title="Import" onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Done</button>}>
        <div className="import-done">
          <p className="import-done-summary">
            <CheckCircle2 size={18} />
            <span>
              {imported} presentation{imported === 1 ? "" : "s"} imported into <strong>{library}</strong>.
            </span>
          </p>
          {pictures.length > 0 && (
            <p className="import-done-summary">
              <Images size={18} />
              <span>
                The pages of {pictures.length === 1 ? pictures[0].entry.source.fileName : `${pictures.length} files`} are picture slides; the pictures are kept in Media
                {pictures.length === 1 && pictures[0].outcome?.kind === "pictures" ? (
                  <>
                    {" "}
                    (folder <strong>{pictures[0].outcome.folder}</strong>)
                  </>
                ) : (
                  " (a folder for each file)"
                )}
                .
              </span>
            </p>
          )}
          {savedForReview && (
            <div className="import-review-note">
              <span>
                What couldn't be imported was saved in the <strong>Import review</strong> folder of the server, with the reasons in problems.txt, to add by hand.
              </span>
              <button className="btn btn-small" onClick={() => void openReview()}>
                <FolderOpen size={14} /> Open the folder
              </button>
              {reviewFolder && <code className="import-folder">{reviewFolder}</code>}
            </div>
          )}
          {problems.length > 0 && (
            <ul className="import-done-list">
              {problems.map(({ entry, outcome }) => (
                <li key={entry.key}>
                  <AlertTriangle size={14} />
                  <span className="import-done-name">{entryLabel(entry)}</span>
                  <span className="muted small">
                    {outcome?.kind === "review"
                      ? outcome.saved
                        ? `${outcome.reason} Saved as ${outcome.saved}.`
                        : `${outcome.reason} Not saved: ${outcome.error}`
                      : outcome && "reason" in outcome
                        ? outcome.reason
                        : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {error && <div className="alert alert-error">{error}</div>}
        </div>
      </Modal>
    );
  }

  const current = Math.min(selected, entries.length - 1);
  const entry = entries[current];
  const result: EntryResult = results[current] ?? { ok: false, reason: "Nothing to import." };
  const busy = progress !== null;
  const importLabel = busy
    ? `Importing ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…`
    : batch
      ? readyCount === 0
        ? `Save ${problemCount} for review`
        : `Import ${readyCount}`
      : result.ok
        ? result.pictures
          ? `Import ${result.pages || ""} picture slides`.replace("  ", " ")
          : `Import ${result.groups.reduce((n, g) => n + g.slides.length, 0)} slides`
        : "Import";

  return (
    <Modal
      title={batch ? `Import ${entries.length} items` : entry?.kind === "pictures" ? "Import picture slides" : "Import song"}
      onClose={onClose}
      wide
      footer={
        <>
          {filePicker}
          {error ? (
            <span className="import-footer-error">{error}</span>
          ) : busy && progress.detail ? (
            <span className="import-footer-note">{progress.detail}</span>
          ) : batch ? (
            <span className="import-footer-note">
              {problemCount > 0 && `${problemCount} to review (saved on the server, not imported)`}
              {problemCount > 0 && numberedCount > 0 && " · "}
              {numberedCount > 0 && `${numberedCount} with a number (same title)`}
            </span>
          ) : (
            <span className="import-footer-note" />
          )}
          <button className="btn" disabled={busy || reading !== null} onClick={() => fileInput.current?.click()}>
            {reading ? <LoaderCircle size={14} className="spin" /> : <Plus size={14} />} Add files
          </button>
          <button className="btn" disabled={busy} onClick={back}>Back</button>
          <button className="btn btn-primary" disabled={busy || (batch ? readyCount === 0 && problemCount === 0 : !result.ok)} onClick={() => void runImport()}>
            {importLabel}
          </button>
        </>
      }
    >
      <div className={`import-layout${dragging ? " dragging" : ""}`} {...dropZone}>
        <ImportSettings choices={choices} onChange={change} libraries={libraries} playlists={playlists} templates={templates} docs={hasDocs} converter={converter} songs={entries.some((e) => e.kind === "song")}>
          {!batch && (
            <div className="field">
              <label>Title</label>
              <input className="input" value={entry?.title ?? (result.ok ? titleOf(current) : "")} onChange={(e) => entry && setMapValue(setTitles, entry.key, e.target.value)} />
              {sameTitleNote(current) && <span className="import-same-title small">{sameTitleNote(current)}.</span>}
            </div>
          )}
        </ImportSettings>
        <section className="import-main">
          {batch && (
            <div className="import-list" role="listbox" aria-label="Songs">
              {entries.map((it, i) => {
                const r = results[i];
                const note = sameTitleNote(i);
                return (
                  <div
                    key={it.key}
                    role="option"
                    aria-selected={i === current}
                    className={`import-row${i === current ? " selected" : ""}${!r.ok ? " problem" : ""}${note ? " numbered" : ""}`}
                    onClick={() => setSelected(i)}
                  >
                    <span className="import-row-icon">
                      {!r.ok ? <AlertTriangle size={15} /> : note ? <CopyCheck size={15} /> : r.pictures ? <Images size={15} /> : <CheckCircle2 size={15} />}
                    </span>
                    <span className="import-row-title">
                      <input
                        className="input input-small"
                        value={it.title ?? (r.ok ? titleOf(i) : "")}
                        placeholder={r.ok ? "" : "Not imported"}
                        disabled={!r.ok}
                        onFocus={() => setSelected(i)}
                        onChange={(e) => setMapValue(setTitles, it.key, e.target.value)}
                      />
                      <span className="muted small" title={note ?? undefined}>
                        {entryLabel(it)}
                        {note && <span className="import-same-title"> · {note}</span>}
                      </span>
                    </span>
                    <span className="import-row-info small">
                      {!r.ok ? (
                        r.reason
                      ) : r.pictures ? (
                        <>
                          {r.pages ? `${r.pages} picture slides` : "Picture slides"}
                          <span className="muted"> · pages as they look</span>
                        </>
                      ) : (
                        <>
                          <span className="import-row-groups">{(r.order ?? r.groups.map((g) => g.name)).map(shortName).join(" ")}</span>
                          <span className="muted" title={`Read by ${METHOD_LABELS[r.method]}: ${SHAPE_LABELS[r.shape].toLowerCase()}`}>
                            {" "}
                            · {r.template ? r.template.name : r.groups.length === 1 && r.groups[0].name === "Slides" ? "one group" : "own names"}
                          </span>
                        </>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          <div className="import-preview">
            {entry && entry.kind === "pictures" && result.ok && result.pictures ? (
              <PicturesPreview
                key={entry.key}
                pdf={() => pdfOf(entry.source)}
                converting={entry.source.doc?.kind === "powerpoint" ? converter?.with ?? "the server" : null}
              />
            ) : entry ? (
              <>
                {result.ok && !result.pictures && (
                  <div className="import-song-template">
                    <span className="muted small">
                      Read by {METHOD_LABELS[result.method]}: <strong>{SHAPE_LABELS[result.shape].toLowerCase()}</strong>.
                    </span>
                    <Select
                      small
                      value={songTemplates.get(entry.key) ?? ""}
                      onChange={(v) =>
                        setSongTemplates((map) => {
                          const next = new Map(map);
                          if (v) next.set(entry.key, v);
                          else next.delete(entry.key);
                          return next;
                        })
                      }
                      options={[
                        { value: "", label: `As for all${result.template ? ` (${result.template.name})` : ""}` },
                        { value: "auto", label: "The admin's template for its shape" },
                        { value: "builtin", label: "Own names (Verse 1, Chorus…)" },
                        { value: "none", label: "One group" },
                        ...templates.map((t) => ({ value: t.id, label: t.name })),
                      ]}
                      title="Template for this song"
                    />
                  </div>
                )}
                <SongPreview result={result.ok && result.pictures ? { ok: false, reason: "" } : (result as BuildResult)} title={titleOf(current)} theme={theme} designId={choices.designId} batch={batch} />
                {!entry.source.readError && entry.kind === "song" && (
                  <details className="import-text-details" key={entry.key}>
                    <summary>Edit the text{batch ? " of this song" : ""}</summary>
                    <textarea className="textarea" rows={12} value={entry.text} onChange={(e) => setMapValue(setEdits, entry.key, e.target.value)} />
                  </details>
                )}
              </>
            ) : null}
          </div>
        </section>
      </div>
    </Modal>
  );
}
