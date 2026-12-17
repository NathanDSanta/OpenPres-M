import { Check, Copy, FolderInput, ListPlus, Megaphone, Palette, Pencil, Play, Plus, Presentation as PresentationIcon, Search, Trash2 } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { libraryApi, markChanged, playlistApi, presenterApi, themesApi, useLive } from "@/api";
import { useMenu, divider, type MenuEntry } from "@/components/ui/Menu";
import { designMenuEntries } from "@/components/pickers/pickers";
import { addToPlaylist, moveInPlaylist, moveToLibrary, renamePresentation, setPresentationDesign, setPresentationLayer, setSung } from "@/lib/presentations";
import { duplicatePresentation } from "@/lib/duplicate";
import { notifyError, useDialogs } from "@/state/Dialogs";
import type { Playlist, PresentationSummary } from "@/types";
import { PLAYLIST_ROW_DRAG, PRESENTATION_DRAG, draggedRow, dropAt } from "./SourceSelector";
import "./styles/PresentationList.css";

interface PresentationListProps {
  presentations: PresentationSummary[];
  selectedId: string | null;
  loading: boolean;
  hasSource: boolean;
  query: string;
  showLibrary: boolean;
  /** The library being listed, if one is (copies go there). */
  libraryId?: string | null;
  /** The playlist listed: its sung marks, and dragging rows to reorder it (with positions). */
  playlist?: { playlist: Playlist; positions?: number[] } | null;
  onQueryChange: (query: string) => void;
  onSelect: (id: string) => void;
  onPresent: (id: string) => void;
  /** Makes a new song where this list is. */
  onNew?: () => void;
}

/** Layer menu (presentation vs announcements), like the group picker. */
export function layerEntries(item: { id: string; layer: string }): MenuEntry[] {
  const set = (layer: "slides" | "announcements") => () => void setPresentationLayer(item.id, layer).catch(notifyError);
  return [
    { key: "slides", label: "Presentation (slides layer)", icon: <PresentationIcon size={13} />, checked: item.layer !== "announcements", onSelect: set("slides") },
    { key: "announcements", label: "Announcements layer", icon: <Megaphone size={13} />, checked: item.layer === "announcements", onSelect: set("announcements") },
  ];
}

/** Space between rows (as in the stylesheet). */
const ROW_GAP = 4;
/** Rows drawn above and below the visible ones, so fast scrolling doesn't show gaps. */
const OVERSCAN = 12;

/**
 * Which rows of a long list to draw: only those in view (and a few around them). A library
 * of 10,000 songs drawn whole is 80,000 page elements; typing a letter in the search then
 * took most of a second on a desktop and several on a tablet.
 */
export function useWindow(count: number) {
  const scroller = useRef<HTMLDivElement | null>(null);
  const firstRow = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState({ top: 0, height: 900 });
  const [rowHeight, setRowHeight] = useState(44);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const update = () => setView({ top: el.scrollTop, height: el.clientHeight });
    update();
    el.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, []);
  // Rows are all as tall (one line, or two with the library's name): measured from one.
  useLayoutEffect(() => {
    const h = firstRow.current?.offsetHeight;
    if (h && h + ROW_GAP !== rowHeight) setRowHeight(h + ROW_GAP);
  });
  const first = Math.max(0, Math.floor(view.top / rowHeight) - OVERSCAN);
  const last = Math.min(count, Math.ceil((view.top + view.height) / rowHeight) + OVERSCAN);
  return { scroller, firstRow, first, last, before: first * rowHeight, after: (count - last) * rowHeight };
}

export default function PresentationList({ presentations, selectedId, loading, hasSource, query, showLibrary, libraryId, playlist, onQueryChange, onSelect, onPresent, onNew }: PresentationListProps) {
  const menu = useMenu();
  const [over, setOver] = useState<number | null>(null);
  const listId = playlist?.playlist.id;
  const marks = playlist?.playlist.sung;
  const positions = playlist?.positions;
  // A row (or a song from elsewhere) dropped between this playlist's rows.
  const dropOnRow = (e: React.DragEvent, to: number) => {
    setOver(null);
    const id = e.dataTransfer.getData(PRESENTATION_DRAG);
    if (!listId || !id) return;
    e.preventDefault();
    const row = draggedRow(e, listId);
    void (row !== null ? moveInPlaylist(listId, row, to) : addToPlaylist(listId, id, to)).catch(notifyError);
  };
  const { confirm, prompt } = useDialogs();
  const { data: themes } = useLive(() => themesApi.list("slides"), [], ["themes"]);
  const { data: playlists } = useLive(() => playlistApi.list(), [], ["playlists"]);
  const { data: libraries } = useLive(() => libraryApi.listLibraries(), [], ["libraries"]);

  // Where a copy goes: the song's own library.
  const libraryOf = (item: PresentationSummary) => item.library_id ?? libraries?.find((l) => l.name === item.library_name)?.id ?? libraryId ?? null;

  const rowMenu = (item: PresentationSummary): MenuEntry[] => [
    { key: "present", label: "Present", icon: <Play size={13} />, onSelect: () => onPresent(item.id) },
    divider("d0"),
    { key: "layer", label: "Layer", icon: item.layer === "announcements" ? <Megaphone size={13} /> : <PresentationIcon size={13} />, children: layerEntries(item) },
    {
      key: "design",
      label: "Design for every slide",
      icon: <Palette size={13} />,
      children: designMenuEntries(themes ?? [], null, (ref) => void setPresentationDesign(item.id, ref).catch(notifyError), "Default look"),
    },
    {
      key: "playlist",
      label: "Add to playlist",
      icon: <ListPlus size={13} />,
      children: (playlists ?? []).length
        ? (playlists ?? []).map((p) => ({ key: p.id, label: p.name, checked: p.presentation_ids.includes(item.id), onSelect: () => void addToPlaylist(p.id, item.id).catch(notifyError) }))
        : [{ key: "none", label: "No playlists yet", disabled: true }],
    },
    {
      key: "library",
      label: "Move to library",
      icon: <FolderInput size={13} />,
      children: (libraries ?? []).map((l) => ({ key: l.id, label: l.name, checked: l.name === item.library_name, onSelect: () => void moveToLibrary(item.id, l.id).catch(notifyError) })),
    },
    {
      key: "rename",
      label: "Rename",
      icon: <Pencil size={13} />,
      onSelect: () =>
        void prompt({ title: "Rename", value: item.title, confirmLabel: "Rename" }).then((title) => {
          if (title?.trim() && title.trim() !== item.title) void renamePresentation(item.id, title).catch(notifyError);
        }),
    },
    {
      key: "duplicate",
      label: "Duplicate",
      icon: <Copy size={13} />,
      disabled: !libraryOf(item),
      onSelect: () => {
        const lib = libraryOf(item);
        if (lib) void duplicatePresentation(item.id, lib).then((id) => (markChanged(), onSelect(id)), notifyError);
      },
    },
    divider("d1"),
    {
      key: "delete",
      label: "Delete",
      danger: true,
      icon: <Trash2 size={13} />,
      onSelect: () =>
        void confirm({ title: `Delete “${item.title}”?`, message: "The presentation file is deleted.", confirmLabel: "Delete", danger: true }).then((ok) => {
          if (ok) void libraryApi.deletePresentation(item.id).then(markChanged).catch(notifyError);
        }),
    },
  ];

  const shown = useWindow(presentations.length);
  return (
    <section className="panel presentation-list-panel">
      <header className="panel-header">
        <label className="presentation-search">
          <Search size={14} />
          <input value={query} onChange={(e) => onQueryChange(e.target.value)} placeholder="Search songs" title="Accents and punctuation are ignored" aria-label="Search presentations" />
        </label>
        <span className="presentation-count">{presentations.length}</span>
        {onNew && (
          <button className="icon-btn" onClick={onNew} title="New song" aria-label="New song">
            <Plus size={14} />
          </button>
        )}
      </header>

      <div className="presentation-list" ref={shown.scroller}>
        {loading && <p className="presentation-list-message">Loading presentations…</p>}
        {!loading && !hasSource && <p className="presentation-list-message">No libraries or playlists available.</p>}
        {!loading && hasSource && presentations.length === 0 && <p className="presentation-list-message">{query ? "Nothing matches your search." : "No presentations here."}</p>}

        {!loading && presentations.length > 0 && (
          <div className="presentation-rows" style={{ paddingTop: shown.before, paddingBottom: shown.after }}>
          {presentations.slice(shown.first, shown.last).map((item, i) => {
            const active = selectedId === item.id;
            const isAnnouncement = item.layer === "announcements";
            const at = positions?.[shown.first + i];
            const sung = marks?.includes(item.id);
            return (
              <div
                key={at ?? item.id}
                ref={i === 0 ? shown.firstRow : undefined}
                role="button"
                tabIndex={0}
                className={`presentation-row${active ? " active" : ""}${sung ? " sung" : ""}${at !== undefined && over === at ? " drop-before" : at !== undefined && over === at + 1 && shown.first + i === presentations.length - 1 ? " drop-after" : ""}`}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(PRESENTATION_DRAG, item.id);
                  if (at !== undefined) e.dataTransfer.setData(PLAYLIST_ROW_DRAG, `${listId}:${at}`);
                  e.dataTransfer.effectAllowed = "copyMove";
                }}
                onDragOver={(e) => {
                  if (at === undefined || !e.dataTransfer.types.includes(PRESENTATION_DRAG)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = e.dataTransfer.types.includes(PLAYLIST_ROW_DRAG) ? "move" : "copy";
                  setOver(dropAt(e, at));
                }}
                onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(null)}
                onDrop={(e) => at !== undefined && dropOnRow(e, dropAt(e, at))}
                onClick={() => onSelect(item.id)}
                onDoubleClick={() => onPresent(item.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") onPresent(item.id);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  onSelect(item.id);
                  menu.open({ x: e.clientX, y: e.clientY }, rowMenu(item));
                }}
                title="Click to preview, double-click to present, drag onto a playlist or library"
              >
                {listId && marks && (
                  <button
                    className="presentation-sung"
                    role="checkbox"
                    aria-checked={sung}
                    title={sung ? "Sung" : "Mark as sung"}
                    onClick={(e) => {
                      e.stopPropagation();
                      void setSung(listId, item.id, !sung).catch(notifyError);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                  >
                    {sung && <Check size={12} strokeWidth={3} />}
                  </button>
                )}
                <span className="presentation-title">
                  {item.title}
                  {showLibrary && item.library_name && <small className="presentation-library">{item.library_name}</small>}
                </span>
                <button
                  className={`layer-indicator ${isAnnouncement ? "announcement" : "slides"}`}
                  title={`${isAnnouncement ? "Announcements" : "Presentation"} layer (click to change)`}
                  onClick={(e) => {
                    e.stopPropagation();
                    menu.open(e.currentTarget, layerEntries(item));
                  }}
                  onDoubleClick={(e) => e.stopPropagation()}
                >
                  {isAnnouncement ? <Megaphone size={15} /> : <PresentationIcon size={15} />}
                </button>
              </div>
            );
          })}
          </div>
        )}
      </div>
      {menu.element}
    </section>
  );
}

export { presenterApi };
