import Select from "@/components/ui/Select";
import { ToggleRow } from "@/components/ui/Toggle";
import { DesignPicker } from "@/components/pickers/pickers";
import type { ImportOptions } from "@/lib/import/build";
import { TITLE_LABELS, type TitleSource } from "@/lib/import/song";
import { SPLIT_LABELS, type SplitMode } from "@/lib/import/text";
import type { ConverterInfo, ImportTemplate, Library, Playlist } from "@/types";

/** How PDF and PowerPoint files come in. */
export type DocMode = "pictures" | "text";

/** What the user picks once for every song of an import. */
export interface ImportChoices extends ImportOptions {
  libraryId: string;
  playlistId: string;
  themeId: string;
  designId: string;
  /** Batch imports: leave out songs whose title is already in the library. */
  skipExisting: boolean;
  docMode: DocMode;
}

const STORAGE_KEY = "openpres.import";

export const DEFAULT_CHOICES: ImportChoices = {
  libraryId: "",
  playlistId: "",
  themeId: "",
  designId: "",
  template: "auto",
  split: "paragraph",
  stripMarkers: true,
  titleFrom: "verse",
  sungOrder: true,
  skipExisting: true,
  docMode: "pictures",
};

/** The last import's choices (the playlist is chosen again every time). */
export function loadChoices(): ImportChoices {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Partial<ImportChoices>;
    // 0.8 had "Automatic" for PDF and PowerPoint: they are picture slides now.
    const docMode = saved.docMode === "text" ? "text" : "pictures";
    return { ...DEFAULT_CHOICES, ...saved, docMode, playlistId: "" };
  } catch {
    return DEFAULT_CHOICES;
  }
}

export function saveChoices(choices: ImportChoices) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(choices));
  } catch {
    /* private mode */
  }
}

export default function ImportSettings({
  choices,
  onChange,
  libraries,
  playlists,
  templates,
  batch,
  docs,
  converter,
  songs = true,
  children,
}: {
  choices: ImportChoices;
  onChange: (patch: Partial<ImportChoices>) => void;
  libraries: Library[];
  playlists: Playlist[];
  templates: ImportTemplate[];
  batch?: boolean;
  /** PDF or PowerPoint files are in the list. */
  docs?: boolean;
  converter?: ConverterInfo | null;
  /** Songs are in the list (not only picture slides): show their choices. */
  songs?: boolean;
  /** Fields that go first (the title of a single song). */
  children?: React.ReactNode;
}) {
  const automatic = choices.template === "auto";
  return (
    <aside className="import-settings">
      {children}
      <div className="field">
        <label>Library (required)</label>
        <Select value={choices.libraryId || null} placeholder="Choose…" onChange={(libraryId) => onChange({ libraryId })} options={libraries.map((l) => ({ value: l.id, label: l.name }))} />
      </div>
      <div className="field">
        <label>Add to playlist (optional)</label>
        <Select value={choices.playlistId} onChange={(playlistId) => onChange({ playlistId })} options={[{ value: "", label: "None" }, ...playlists.map((p) => ({ value: p.id, label: p.name }))]} />
      </div>
      <div className="field">
        <label>Design</label>
        <DesignPicker
          value={choices.themeId ? { theme_id: choices.themeId, design_id: choices.designId } : null}
          noneLabel="Default look"
          onChange={(ref) => onChange({ themeId: ref?.theme_id ?? "", designId: ref?.design_id ?? "" })}
        />
      </div>
      {docs && (
        <div className="field">
          <label>PDF and PowerPoint</label>
          <Select<DocMode>
            value={choices.docMode}
            onChange={(docMode) => onChange({ docMode })}
            options={[
              { value: "pictures", label: "As picture slides" },
              { value: "text", label: "As text slides" },
            ]}
          />
          <span className="muted small">
            {choices.docMode === "pictures"
              ? "Every page as it looks, as the slides of a presentation."
              : "The text of every page, as slides with your design (numbers and choruses as for songs)."}
            {choices.docMode === "pictures" &&
              converter &&
              !converter.available &&
              " PowerPoint files come in as text: turning their slides into pictures needs PowerPoint or LibreOffice on the server's computer (or save them as PDF)."}
          </span>
        </div>
      )}
      {songs && (
        <>
          <div className="field">
            <label>Groups</label>
            <Select
              value={choices.template}
              onChange={(template) => onChange({ template })}
              options={[
                { value: "auto", label: "Automatic (the admin's template)" },
                { value: "builtin", label: "Own names (Verse 1, Chorus…)" },
                { value: "none", label: "One group" },
                ...templates.map((t) => ({ value: t.id, label: t.name })),
              ]}
            />
            <span className="muted small">
              {automatic
                ? "The numbers (1., 2., R. for the chorus) show how each song is built; it gets the template the admin chose for that in Settings → Import templates."
                : choices.template === "builtin"
                  ? "Verse 1, Verse 2, Chorus… by the numbers (or a paragraph that comes back is the chorus)."
                  : "The verses and choruses (by their numbers) are named in order by this template."}
            </span>
          </div>
          <div className="field">
            <label>Slides</label>
            <Select<SplitMode> value={choices.split} onChange={(split) => onChange({ split })} options={(Object.entries(SPLIT_LABELS) as [SplitMode, string][]).map(([value, label]) => ({ value, label }))} />
          </div>
          <div className="field">
            <label>Title from</label>
            <Select<TitleSource> value={choices.titleFrom} onChange={(titleFrom) => onChange({ titleFrom })} options={(Object.entries(TITLE_LABELS) as [TitleSource, string][]).map(([value, label]) => ({ value, label }))} />
          </div>
          <div className="import-toggles">
            <ToggleRow label="Remove the verse numbers" hint="“1.”, “2.”, “R.” don't show on the slides" checked={choices.stripMarkers} onChange={(stripMarkers) => onChange({ stripMarkers })} />
            {choices.template !== "none" && (
              <ToggleRow label="Add the sung order" hint="An arrangement with the chorus after every verse" checked={choices.sungOrder} onChange={(sungOrder) => onChange({ sungOrder })} />
            )}
          </div>
        </>
      )}
      {batch && (
        <div className="import-toggles">
          <ToggleRow label="Skip what's already there" hint="Same title in the library or in this import" checked={choices.skipExisting} onChange={(skipExisting) => onChange({ skipExisting })} />
        </div>
      )}
    </aside>
  );
}
