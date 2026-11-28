import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ClipboardPaste, CopyCheck, FileText, FolderOpen, LoaderCircle, Plus } from "lucide-react";
import Modal from "@/components/ui/Modal";
import { libraryApi, markChanged, playlistApi, systemApi, themesApi } from "@/api";
import { buildImport, METHOD_LABELS, type BuildResult } from "@/lib/import/build";
import { splitSongs } from "@/lib/import/song";
import { IMPORT_ACCEPT, readSource } from "@/lib/import/sources";
import type { ImportTemplate, Library, Playlist, Theme } from "@/types";
import ImportSettings, { loadChoices, saveChoices, type ImportChoices } from "./ImportSettings";
import SongPreview, { shortName } from "./SongPreview";
import "./ImportSongDialog.css";

/** The arrangement that repeats the chorus after every verse. */
const SUNG_ORDER = "Sung order";

/** One song to import: a whole file, one song of a file holding several, or the clipboard. */
interface ImportItem {
  id: number;
  fileName: string;
  /** The original file, kept for the Import review folder. */
  file?: File;
  /** Which song of the file (0-based) and how many the file holds. */
  index: number;
  total: number;
  text: string;
  /** The user changed the text. */
  edited?: boolean;
  /** The user typed a title. */
  title?: string;
  /** The file couldn't be read at all. */
  readError?: string;
}

type Outcome =
  | { kind: "imported" }
  | { kind: "skipped"; reason: string }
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

function itemLabel(item: ImportItem) {
  return item.total > 1 ? `${item.fileName} · ${item.index + 1} of ${item.total}` : item.fileName;
}

/** The name the song gets in the Import review folder. */
function reviewName(item: ImportItem): string {
  if (item.file && item.total === 1 && !item.edited) return item.file.name;
  const base = item.fileName.replace(/\.[^.]+$/, "") || "Clipboard";
  return `${base}${item.total > 1 ? ` - song ${item.index + 1}` : ""}.txt`;
}

function errorText(err: unknown) {
  return err instanceof Error ? err.message : String(err);
}

export default function ImportSongDialog({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState<"source" | "review" | "done">("source");
  const [items, setItems] = useState<ImportItem[]>([]);
  const [selected, setSelected] = useState(0);
  const [choices, setChoices] = useState<ImportChoices>(loadChoices);
  const [pasteMode, setPasteMode] = useState(false);
  const [pasted, setPasted] = useState("");
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [templates, setTemplates] = useState<ImportTemplate[]>([]);
  const [theme, setTheme] = useState<Theme | null>(null);
  const [existing, setExisting] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState<{ done: number; total: number } | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [outcomes, setOutcomes] = useState<Map<number, Outcome>>(new Map());
  const [reviewFolder, setReviewFolder] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const change = (patch: Partial<ImportChoices>) => setChoices((c) => ({ ...c, ...patch }));

  useEffect(() => {
    void Promise.all([libraryApi.listLibraries(), playlistApi.list(), systemApi.getTemplates()])
      .then(([libs, pls, tpl]) => {
        setLibraries(libs);
        setPlaylists(pls);
        setTemplates(tpl.templates);
        setChoices((c) => ({
          ...c,
          libraryId: libs.some((l) => l.id === c.libraryId) ? c.libraryId : libs[0]?.id ?? "",
          template: c.template === "auto" || c.template === "none" || tpl.templates.some((t) => t.id === c.template) ? c.template : "auto",
        }));
      })
      .catch((err) => setError(errorText(err)));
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

  // Titles already in the library, to leave those songs out.
  useEffect(() => {
    if (!choices.libraryId) return;
    let cancelled = false;
    void libraryApi
      .listPresentations(choices.libraryId)
      .then((list) => !cancelled && setExisting(new Set(list.map((p) => normalizeTitle(p.title)))))
      .catch(() => !cancelled && setExisting(new Set()));
    return () => {
      cancelled = true;
    };
  }, [choices.libraryId]);

  // Each song is read again only when its text or the choices change (not on every title key).
  const cache = useRef(new Map<number, { text: string; key: string; result: BuildResult }>());
  const results = useMemo<BuildResult[]>(() => {
    const key = JSON.stringify([choices.template, choices.split, choices.stripMarkers, choices.titleFrom, choices.sungOrder, templates]);
    return items.map((item) => {
      if (item.readError) return { ok: false, reason: item.readError };
      const hit = cache.current.get(item.id);
      if (hit && hit.text === item.text && hit.key === key) return hit.result;
      const result = buildImport(item.text, choices, templates, item.file ? item.fileName : undefined);
      cache.current.set(item.id, { text: item.text, key, result });
      return result;
    });
  }, [items, choices, templates]);
  const titleOf = (i: number) => {
    const r = results[i];
    return (items[i]?.title ?? (r?.ok ? r.title : "")).trim();
  };
  const batch = items.length > 1;
  // Songs to leave out: the title is in the library already, or earlier in this import.
  const duplicates = useMemo(() => {
    const out = new Map<number, string>();
    if (!batch || !choices.skipExisting) return out;
    const seen = new Map<string, number>();
    items.forEach((item, i) => {
      const r = results[i];
      if (!r?.ok) return;
      const title = normalizeTitle((item.title ?? r.title).trim());
      if (existing.has(title)) out.set(i, "Already in the library");
      else if (seen.has(title)) out.set(i, `Same title as ${itemLabel(items[seen.get(title)!])}`);
      else seen.set(title, i);
    });
    return out;
  }, [batch, choices.skipExisting, items, results, existing]);
  const isExisting = (i: number) => duplicates.has(i);
  const ready = items.map((_, i) => results[i]?.ok && !isExisting(i));
  const readyCount = ready.filter(Boolean).length;
  const problemCount = results.filter((r) => !r.ok).length;
  const existingCount = items.filter((_, i) => isExisting(i)).length;

  const updateItem = (i: number, patch: Partial<ImportItem>) => setItems((list) => list.map((item, j) => (j === i ? { ...item, ...patch } : item)));

  /** Reads the files (each may hold several songs) and adds them to the list. */
  const addFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setError(null);
    setReading({ done: 0, total: files.length });
    const added: ImportItem[] = [];
    for (const [n, file] of files.entries()) {
      setReading({ done: n, total: files.length });
      try {
        const songs = splitSongs(await readSource(file));
        if (songs.length === 0) {
          added.push({ id: nextId++, fileName: file.name, file, index: 0, total: 1, text: "", readError: "The file has no text." });
          continue;
        }
        songs.forEach((text, index) => added.push({ id: nextId++, fileName: file.name, file, index, total: songs.length, text }));
      } catch (err) {
        added.push({ id: nextId++, fileName: file.name, file, index: 0, total: 1, text: "", readError: errorText(err) });
      }
    }
    setReading(null);
    if (items.length === 0) setSelected(0);
    setItems((list) => [...list, ...added]);
    setStep("review");
  };

  const addText = (text: string) => {
    const songs = splitSongs(text);
    setItems(songs.map((t, index) => ({ id: nextId++, fileName: "Clipboard", index, total: songs.length, text: t })));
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
    setItems([]);
    setOutcomes(new Map());
    setPasteMode(false);
    setPasted("");
    setError(null);
    setStep("source");
  };

  const runImport = async () => {
    if (!choices.libraryId) {
      setError("Choose the library to import into.");
      return;
    }
    if (!batch && !titleOf(0)) {
      setError("Enter a title.");
      return;
    }
    setError(null);
    saveChoices(choices);
    const total = items.length;
    setProgress({ done: 0, total });
    const done = new Map<number, Outcome>();
    const created: string[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const result = results[i];
      if (!result.ok) {
        // Kept for the end: they go to the Import review folder.
      } else if (isExisting(i)) {
        done.set(item.id, { kind: "skipped", reason: `${duplicates.get(i)}.` });
      } else {
        try {
          const metadata: Record<string, string> = { title: titleOf(i).replace(/\n/g, " ") };
          if (choices.themeId) metadata.theme = choices.themeId;
          if (choices.themeId && choices.designId) metadata.design = choices.designId;
          const presentation = await libraryApi.createPresentation(choices.libraryId, { nameid: titleOf(i), metadata, groups: result.groups });
          if (result.order) await libraryApi.setArrangement(presentation.id, SUNG_ORDER, { order: result.order }).catch(() => undefined);
          created.push(presentation.id);
          done.set(item.id, { kind: "imported" });
        } catch (err) {
          done.set(item.id, { kind: "failed", reason: errorText(err) });
        }
      }
      setProgress({ done: i + 1, total });
    }
    // Songs that don't follow the rules are kept on the server, to be added by hand.
    let folder: string | null = null;
    for (let i = 0; i < items.length; i++) {
      const result = results[i];
      if (result.ok) continue;
      const item = items[i];
      const body = item.file && item.total === 1 && !item.edited ? item.file : new Blob([item.text], { type: "text/plain;charset=utf-8" });
      try {
        const saved = await systemApi.saveForReview(reviewName(item), result.reason, body);
        done.set(item.id, { kind: "review", reason: result.reason, saved: saved.name });
      } catch (err) {
        done.set(item.id, { kind: "review", reason: result.reason, saved: null, error: errorText(err) });
      }
    }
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
    if (!batch && results[0]?.ok && done.get(items[0].id)?.kind === "imported") {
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
      <Modal title="Import songs" onClose={onClose}>
        {filePicker}
        {!pasteMode ? (
          <div className={`import-drop${dragging ? " dragging" : ""}`} {...dropZone}>
            <div className="import-sources">
              <button className="import-source" disabled={reading !== null} onClick={() => fileInput.current?.click()}>
                {reading ? <LoaderCircle size={28} className="spin" /> : <FileText size={28} />}
                <strong>From files</strong>
                <span>{reading ? `Reading ${reading.done + 1} of ${reading.total}…` : "Word (.docx) or text files, one or many"}</span>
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
    const list = items.map((item) => ({ item, outcome: outcomes.get(item.id) }));
    const imported = list.filter((x) => x.outcome?.kind === "imported").length;
    const problems = list.filter((x) => x.outcome && x.outcome.kind !== "imported");
    const library = libraries.find((l) => l.id === choices.libraryId)?.name ?? "the library";
    const savedForReview = problems.some((x) => x.outcome?.kind === "review" && x.outcome.saved);
    return (
      <Modal title="Import songs" onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Done</button>}>
        <div className="import-done">
          <p className="import-done-summary">
            <CheckCircle2 size={18} />
            <span>
              {imported} song{imported === 1 ? "" : "s"} imported into <strong>{library}</strong>.
            </span>
          </p>
          {savedForReview && (
            <div className="import-review-note">
              <span>
                Songs that don't follow the rules were saved in the <strong>Import review</strong> folder of the server, with the reasons in problems.txt, to add by hand.
              </span>
              <button className="btn btn-small" onClick={() => void openReview()}>
                <FolderOpen size={14} /> Open the folder
              </button>
              {reviewFolder && <code className="import-folder">{reviewFolder}</code>}
            </div>
          )}
          {problems.length > 0 && (
            <ul className="import-done-list">
              {problems.map(({ item, outcome }) => (
                <li key={item.id}>
                  {outcome?.kind === "skipped" ? <CopyCheck size={14} /> : <AlertTriangle size={14} />}
                  <span className="import-done-name">{itemLabel(item)}</span>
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

  const current = Math.min(selected, items.length - 1);
  const item = items[current];
  const result = results[current] ?? { ok: false, reason: "Nothing to import." };
  const busy = progress !== null;
  const importLabel = busy
    ? `Importing ${progress.done} of ${progress.total}…`
    : batch
      ? readyCount === 0
        ? `Save ${problemCount} for review`
        : `Import ${readyCount} song${readyCount === 1 ? "" : "s"}`
      : result.ok
        ? `Import ${result.groups.reduce((n, g) => n + g.slides.length, 0)} slides`
        : "Import";

  return (
    <Modal
      title={batch ? `Import ${items.length} songs` : "Import song"}
      onClose={onClose}
      wide
      footer={
        <>
          {filePicker}
          {error ? (
            <span className="import-footer-error">{error}</span>
          ) : batch ? (
            <span className="import-footer-note">
              {problemCount > 0 && `${problemCount} to review (saved on the server, not imported)`}
              {problemCount > 0 && existingCount > 0 && " · "}
              {existingCount > 0 && `${existingCount} left out (same title)`}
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
        <ImportSettings choices={choices} onChange={change} libraries={libraries} playlists={playlists} templates={templates} batch={batch}>
          {!batch && (
            <div className="field">
              <label>Title</label>
              <input className="input" value={item?.title ?? (result.ok ? result.title : "")} onChange={(e) => updateItem(current, { title: e.target.value })} />
            </div>
          )}
        </ImportSettings>
        <section className="import-main">
          {batch && (
            <div className="import-list" role="listbox" aria-label="Songs">
              {items.map((it, i) => {
                const r = results[i];
                const already = isExisting(i);
                return (
                  <div
                    key={it.id}
                    role="option"
                    aria-selected={i === current}
                    className={`import-row${i === current ? " selected" : ""}${!r.ok ? " problem" : ""}${already ? " existing" : ""}`}
                    onClick={() => setSelected(i)}
                  >
                    <span className="import-row-icon">
                      {!r.ok ? <AlertTriangle size={15} /> : already ? <CopyCheck size={15} /> : <CheckCircle2 size={15} />}
                    </span>
                    <span className="import-row-title">
                      <input
                        className="input input-small"
                        value={it.title ?? (r.ok ? r.title : "")}
                        placeholder={r.ok ? "" : "Not imported"}
                        disabled={!r.ok}
                        onFocus={() => setSelected(i)}
                        onChange={(e) => updateItem(i, { title: e.target.value })}
                      />
                      <span className="muted small">{itemLabel(it)}</span>
                    </span>
                    <span className="import-row-info small">
                      {r.ok ? (
                        already ? (
                          duplicates.get(i)
                        ) : (
                          <>
                            <span className="import-row-groups">{(r.order ?? r.groups.map((g) => g.name)).map(shortName).join(" ")}</span>
                            <span className="muted"> · {METHOD_LABELS[r.method]}</span>
                          </>
                        )
                      ) : (
                        r.reason
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          <div className="import-preview">
            {item && (
              <>
                {!batch && result.ok && <p className="muted small import-method">Groups found by {METHOD_LABELS[result.method]}.</p>}
                <SongPreview result={result} title={titleOf(current)} theme={theme} designId={choices.designId} batch={batch} />
                {!item.readError && (
                  <details className="import-text-details" key={item.id}>
                    <summary>Edit the text{batch ? " of this song" : ""}</summary>
                    <textarea className="textarea" rows={12} value={item.text} onChange={(e) => updateItem(current, { text: e.target.value, edited: true })} />
                  </details>
                )}
              </>
            )}
          </div>
        </section>
      </div>
    </Modal>
  );
}
