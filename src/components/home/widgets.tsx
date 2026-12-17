import { useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useBuses } from "@/hooks/useBuses";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Clock3,
  Copy,
  Eraser,
  Film,
  FilePenLine,
  FolderInput,
  FolderOpen,
  Image as ImageIcon,
  LayoutDashboard,
  Layers,
  Library,
  ListPlus,
  ListMusic,
  ListX,
  Megaphone,
  MonitorCog,
  MonitorPlay,
  Music2,
  Pause,
  Pencil,
  Play,
  Plus,
  Presentation,
  Radio,
  RotateCcw,
  Search,
  Shapes,
  SlidersVertical,
  Square,
  Timer,
  Trash2,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  Wallpaper,
  X,
  Zap,
} from "lucide-react";
import {
  audioApi,
  bibleApi,
  cameraMjpegUrl,
  devicesApi,
  libraryApi,
  liveApi,
  markChanged,
  markTopicsChanged,
  mediaApi,
  playlistApi,
  presenterApi,
  screensApi,
  streamApi,
  themesApi,
  timersApi,
  useLive,
} from "@/api";
import { LIBRARY_TOPICS, LIST_GAP_MS, SHOW_TOPICS } from "@/api/events";
import MacrosWidget from "./MacrosWidget";
import SceneCanvas from "@/components/canvas/SceneCanvas";
import MonitorTiles from "@/components/canvas/MonitorTiles";
import BibleWidget from "./BibleWidget";
import { Toggle } from "@/components/ui/Toggle";
import { useManager } from "@/state/Manager";
import { can, canOpen } from "@/lib/manager";
import ClearWidget from "./ClearWidget";
import LiveSlidesWidget from "./LiveSlidesWidget";
import ScreenPresetsWidget from "./ScreenPresetsWidget";
import BackgroundsWidget, { BackgroundsSettings } from "./BackgroundsWidget";
import DashboardsWidget from "./DashboardsWidget";
import Transport from "@/components/media/Transport";
import { BusStrip } from "@/components/audio/BusStrip";
import Select, { type SelectOption } from "@/components/ui/Select";
import { Meter } from "@/components/ui/audio";
import { useMeters } from "@/hooks/useMeters";
import { divider, heading, type MenuEntry } from "@/components/ui/Menu";
import { usePageEntry, useWidgetMenu } from "./widgetMenu";
import { duplicatePresentation, nextName } from "@/lib/duplicate";
import { contextEntries } from "@/components/global/ContextMenu";
import { addToPlaylist, moveInPlaylist, moveToLibrary, newSong, removeFromPlaylist, renamePresentation, setSung } from "@/lib/presentations";
import { PLAYLIST_ROW_DRAG, PRESENTATION_DRAG, draggedRow, dropAt } from "@/components/songs/SourceSelector";
import { useApp } from "@/state/AppContext";
import { useScene, useNow } from "@/hooks/useScene";
import { formatClock, formatDuration, timerValue } from "@/lib/format";
import { search } from "@/lib/search";
import { notifyError, useDialogs } from "@/state/Dialogs";
import type { AudioView, PlayerSlot, PresenterTarget } from "@/types";

export interface WidgetProps {
  config: Record<string, unknown>;
  setConfig: (patch: Record<string, unknown>) => void;
  w: number;
  h: number;
  /** Size of one grid square in pixels. */
  cell: number;
  /**
   * The room for the widget's content in pixels. Widgets lay themselves out for it, like a
   * phone's widgets: the essentials when small, more controls and information when bigger.
   */
  width: number;
  height: number;
}

export interface WidgetDef {
  type: string;
  title: string;
  description: string;
  icon: typeof Play;
  /** Its size when added; it can be resized to any size. */
  size: [number, number];
  render: (props: WidgetProps) => ReactNode;
  /** Settings shown in edit mode. */
  settings?: (props: WidgetProps) => ReactNode;
  /** Draws edge to edge, without the title bar. */
  bare?: boolean;
  /** Kept for old layouts, not offered in "Add widget". */
  hidden?: boolean;
}

const run = (p: Promise<unknown>) =>
  void p.then(markChanged).catch((e) => {
    if (String(e?.message ?? e).startsWith("nothing is live")) return;
    notifyError(e);
  });

const str = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback);
const num = (v: unknown, fallback: number) => (typeof v === "number" ? v : fallback);

/** One row of controls is all that fits: the widget is a single short square or strip. */
const isShort = (height: number) => height < 100;

// ---------------- presentation control ----------------

const PRESENTER_TARGETS = [
  { value: "all", label: "Slides or Bible, and announcements together" },
  { value: "slides", label: "Slides only" },
  { value: "announcements", label: "Announcements only" },
];

function PresenterWidget({ config, setConfig, width, height }: WidgetProps) {
  const target = str(config.target, "all") as PresenterTarget;
  const { data } = useLive(() => presenterApi.getState(), [], SHOW_TOPICS);
  const { data: bible } = useLive(() => bibleApi.live(), [], SHOW_TOPICS);
  const layers = target === "all" ? (["slides", "announcements"] as const) : ([target] as const);
  const active = layers.map((l) => ({ layer: l, state: data?.[l] ?? null }));
  const main = active.find((a) => a.state)?.state ?? null;
  const short = isShort(height);
  const labels = width >= 220;
  const titled = width >= 200 || height >= 100;
  // Big enough: what's on screen now and what comes next, to follow along.
  const roomy = width >= 300 && height >= 300;
  const { data: slides } = useLive(
    () => (roomy && main ? libraryApi.getSlides(main.presentation_id, main.arrangement) : Promise.resolve(null)),
    [roomy, main?.presentation_id, main?.arrangement],
    SHOW_TOPICS,
  );
  const now = main ? slides?.slides[main.slide_index] : undefined;
  const next = main ? slides?.slides[main.slide_index + 1] : undefined;
  const { setSongsSelection } = useApp();
  const navigate = useNavigate();
  const { mode } = useManager();
  useWidgetMenu(() => [
    { key: "pr-previous", label: "Previous", icon: <ChevronLeft size={13} />, onSelect: () => run(presenterApi.previous(target)) },
    { key: "pr-next", label: "Next", icon: <ChevronRight size={13} />, onSelect: () => run(presenterApi.next(target)) },
    { key: "pr-clear", label: "Clear", icon: <Eraser size={13} />, disabled: !main, onSelect: () => run(presenterApi.clear(target)) },
    ...(main && canOpen(mode, "/songs")
      ? [{ key: "pr-songs", label: "Open the live song in Songs", icon: <Library size={13} />, onSelect: () => (setSongsSelection(main.presentation_id), navigate("/songs")) }]
      : []),
    { key: "pr-target", label: "Controls", icon: <Presentation size={13} />, children: PRESENTER_TARGETS.map((t) => ({ key: t.value, label: t.label, checked: t.value === target, onSelect: () => setConfig({ target: t.value }) })) },
  ]);
  const count = main && (
    <span className="wg-big">
      {main.slide_index + 1}
      <small>/{main.total_slides}</small>
    </span>
  );
  const prev = (
    <button className="btn wg-step" onClick={() => run(presenterApi.previous(target))} title="Previous (← key)">
      <ChevronLeft size={22} />
    </button>
  );
  const forward = (
    <button className="btn wg-step btn-primary" onClick={() => run(presenterApi.next(target))} title="Next (→ key)">
      <ChevronRight size={22} />
    </button>
  );
  const clear = (
    <button className="btn btn-small btn-danger wg-clear" onClick={() => run(presenterApi.clear(target))} title="Clear">
      <Eraser size={13} />
      {labels && !short && " Clear"}
    </button>
  );
  // One strip: where it is (when there's room), the arrows and clear side by side.
  if (short) {
    return (
      <div className="wg-presenter short">
        {width >= 200 && (
          <div className="wg-presenter-status" title={main?.title}>
            {count ?? <span className="wg-sub">Nothing live</span>}
            {main && width >= 360 && <span className="wg-sub">{main.title}</span>}
          </div>
        )}
        {prev}
        {forward}
        {clear}
      </div>
    );
  }
  return (
    <div className="wg-presenter">
      <div className="wg-presenter-status">
        {main ? (
          <>
            {count}
            {titled && (
              <span className="wg-sub" title={main.title}>
                {main.title}
              </span>
            )}
          </>
        ) : (
          <span className="wg-sub">Nothing live</span>
        )}
        {target === "all" && bible && titled && (
          <span className="wg-bible-live" title="On the Bible layer (the arrows move it when it was shown last)">
            <BookOpen size={12} /> {bible.label}
          </span>
        )}
      </div>
      {target === "all" && width >= 200 && height >= 130 && (
        <div className="wg-layers">
          {active.map(({ layer, state }) => (
            <span key={layer} className={state ? "on" : ""}>
              {layer === "slides" ? <Presentation size={12} /> : <Megaphone size={12} />}
              {state ? `${state.slide_index + 1}/${state.total_slides}` : "–"}
            </span>
          ))}
        </div>
      )}
      {roomy && now && (
        <div className="wg-presenter-text">
          <span className="wg-group">Now · {now.group}</span>
          <p>{now.text}</p>
          {next && (
            <>
              <span className="wg-group wg-group-next">Next · {next.group}</span>
              <p className="wg-next">{next.text}</p>
            </>
          )}
        </div>
      )}
      <div className={`wg-presenter-buttons${roomy ? " big" : ""}`}>
        {prev}
        {forward}
      </div>
      {clear}
    </div>
  );
}

function PresenterSettings({ config, setConfig }: WidgetProps) {
  return (
    <div className="field">
      <label>Controls</label>
      <Select
        value={str(config.target, "all")}
        options={PRESENTER_TARGETS}
        onChange={(target) => setConfig({ target })}
      />
    </div>
  );
}

// ---------------- clear ----------------

// ---------------- songs ----------------

type SongItem = { id: string; title: string; hint?: string; /** Position in the playlist. */ at?: number; libraryId?: string | null };

/** What a playlist's rows add: sung marks and dragging to reorder. */
interface PlaylistRows {
  id: string;
  /** Absent with a server without marks. */
  sung?: string[];
  /** A song or a row dropped to stand before position `to`. */
  onDrop: (e: React.DragEvent, to: number) => void;
  /** How many songs it has. */
  length: number;
}

/** Click selects, double-click presents (from the first slide); right-click for more. */
function SongRows({ items, liveIds, playlist }: { items: SongItem[]; liveIds: string[]; playlist?: PlaylistRows }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const { data: playlists } = useLive(() => playlistApi.list(), [], ["playlists"]);
  const { setSongsSelection, setReflowSelection } = useApp();
  const { prompt } = useDialogs();
  const navigate = useNavigate();
  const present = (id: string) => run(presenterApi.load({ presentation_id: id, index: 0, playlist_id: playlist?.id }));
  const { data: libraries } = useLive(() => (playlist ? Promise.resolve(null) : libraryApi.listLibraries()), [!!playlist], ["libraries"]);
  const { confirm } = useDialogs();
  const { mode } = useManager();
  const open = (path: string, id: string) => {
    if (path === "/songs") setSongsSelection(id);
    else setReflowSelection(id);
    navigate(path);
  };
  // A playlist's rows: its order and marks; a library's: the song's file.
  const menuFor = (p: SongItem, at: number): MenuEntry[] => [
    heading("song", p.title),
    { key: "present", label: "Present", icon: <Play size={13} />, hint: "double-click", onSelect: () => present(p.id) },
    ...(playlist
      ? [
          ...(playlist.sung
            ? [{ key: "sung", label: playlist.sung.includes(p.id) ? "Not sung yet" : "Mark as sung", icon: <Check size={13} />, onSelect: () => void setSung(playlist.id, p.id, !playlist.sung?.includes(p.id)).catch(notifyError) }]
            : []),
          { key: "up", label: "Move up", icon: <ArrowUp size={13} />, disabled: at === 0, onSelect: () => void moveInPlaylist(playlist.id, at, at - 1).catch(notifyError) },
          { key: "down", label: "Move down", icon: <ArrowDown size={13} />, disabled: at >= playlist.length - 1, onSelect: () => void moveInPlaylist(playlist.id, at, at + 2).catch(notifyError) },
          { key: "remove", label: "Remove from the playlist", icon: <ListX size={13} />, danger: true, onSelect: () => void removeFromPlaylist(playlist.id, at).catch(notifyError) },
          divider("d-song"),
        ]
      : []),
    {
      key: "playlist",
      label: playlist ? "Add to another playlist" : "Add to playlist",
      icon: <ListPlus size={13} />,
      children: (playlists ?? []).filter((pl) => pl.id !== playlist?.id).length
        ? (playlists ?? []).filter((pl) => pl.id !== playlist?.id).map((pl) => ({ key: pl.id, label: pl.name, checked: pl.presentation_ids.includes(p.id), onSelect: () => void addToPlaylist(pl.id, p.id).then(markChanged).catch(notifyError) }))
        : [{ key: "none", label: "No other playlists", disabled: true }],
    },
    ...(!playlist && libraries && libraries.length > 1
      ? [{ key: "library", label: "Move to library", icon: <FolderInput size={13} />, children: libraries.map((l) => ({ key: l.id, label: l.name, checked: l.id === p.libraryId, onSelect: () => void moveToLibrary(p.id, l.id).catch(notifyError) })) }]
      : []),
    ...(canOpen(mode, "/songs") ? [{ key: "songs", label: "Open in Songs", icon: <Library size={13} />, onSelect: () => open("/songs", p.id) }] : []),
    ...(canOpen(mode, "/reflow") ? [{ key: "edit", label: "Edit text", icon: <FilePenLine size={13} />, onSelect: () => open("/reflow", p.id) }] : []),
    {
      key: "rename",
      label: "Rename",
      icon: <Pencil size={13} />,
      onSelect: () =>
        void prompt({ title: "Rename", value: p.title, confirmLabel: "Rename" }).then((title) => {
          if (title?.trim() && title.trim() !== p.title) void renamePresentation(p.id, title).catch(notifyError);
        }),
    },
    ...(!playlist && p.libraryId
      ? [
          { key: "duplicate", label: "Duplicate", icon: <Copy size={13} />, onSelect: () => void duplicatePresentation(p.id, p.libraryId!).then(markChanged, notifyError) },
          {
            key: "delete",
            label: "Delete",
            icon: <Trash2 size={13} />,
            danger: true,
            onSelect: () =>
              void confirm({ title: `Delete “${p.title}”?`, message: "The presentation file is deleted.", confirmLabel: "Delete", danger: true }).then((ok) => {
                if (ok) void libraryApi.deletePresentation(p.id).then(markChanged).catch(notifyError);
              }),
          },
        ]
      : []),
  ];
  return (
    <div className="wg-list" onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(null)}>
      {items.map((p, i) => {
        const sung = playlist?.sung?.includes(p.id);
        const at = p.at ?? i;
        return (
        <button
          key={p.at ?? p.id}
          ref={(el) => contextEntries(el, () => (setSelected(p.id), menuFor(p, at)))}
          className={`list-row${p.id === selected ? " active" : ""}${liveIds.includes(p.id) ? " live" : ""}${sung ? " sung" : ""}${over === at ? " drop-before" : over === at + 1 && i === items.length - 1 ? " drop-after" : ""}`}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(PRESENTATION_DRAG, p.id);
            if (playlist) e.dataTransfer.setData(PLAYLIST_ROW_DRAG, `${playlist.id}:${at}`);
            e.dataTransfer.effectAllowed = "copyMove";
          }}
          onDragOver={(e) => {
            if (!playlist || !e.dataTransfer.types.includes(PRESENTATION_DRAG)) return;
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = e.dataTransfer.types.includes(PLAYLIST_ROW_DRAG) ? "move" : "copy";
            setOver(dropAt(e, at));
          }}
          onDrop={(e) => {
            if (!playlist) return;
            e.stopPropagation();
            setOver(null);
            playlist.onDrop(e, dropAt(e, at));
          }}
          onClick={() => setSelected(p.id)}
          onDoubleClick={() => present(p.id)}
          onKeyDown={(e) => {
            if (e.key === "Enter") present(p.id);
          }}
          title="Double-click to present"
        >
          {playlist?.sung && (
            <span
              className="wg-sung"
              role="checkbox"
              aria-checked={sung}
              title={sung ? "Sung" : "Mark as sung"}
              onClick={(e) => {
                e.stopPropagation();
                void setSung(playlist.id, p.id, !sung).catch(notifyError);
              }}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              {sung && <Check size={11} strokeWidth={3} />}
            </span>
          )}
          <span className={`wg-live-dot${liveIds.includes(p.id) ? "" : " off"}`} />
          <span className="grow">{p.title}</span>
          {p.hint && <span className="muted small">{p.hint}</span>}
        </button>
        );
      })}
      {items.length === 0 && <div className="muted small wg-empty">Nothing here.</div>}
    </div>
  );
}

function PlaylistWidget({ config, setConfig }: WidgetProps) {
  const { data: playlists } = useLive(() => playlistApi.list(), [], ["playlists"]);
  const id = str(config.playlistId) || playlists?.[0]?.id || "";
  const { data } = useLive(() => (id ? playlistApi.resolve(id) : Promise.resolve(null)), [id], LIBRARY_TOPICS, { minGapMs: LIST_GAP_MS });
  const { data: live } = useLive(() => presenterApi.getState(), [], SHOW_TOPICS);
  const liveIds = [live?.slides?.presentation_id, live?.announcements?.presentation_id].filter(Boolean) as string[];
  const [dropping, setDropping] = useState(false);
  const count = data?.playlist.presentation_ids.length ?? 0;
  // A song dragged here (from a library widget or the Songs page) is added where it's
  // dropped, at the end below the rows; a row of the list moves there.
  const drop = (e: React.DragEvent, to: number) => {
    setDropping(false);
    const presentation = e.dataTransfer.getData(PRESENTATION_DRAG);
    if (!id || !presentation) return;
    e.preventDefault();
    const row = draggedRow(e, id);
    void (row !== null ? moveInPlaylist(id, row, to) : addToPlaylist(id, presentation, to)).catch(notifyError);
  };
  const sung = data?.playlist.sung;
  const { prompt, confirm } = useDialogs();
  const current = playlists?.find((p) => p.id === id);
  const newPlaylist = () =>
    void prompt({ title: "New playlist", label: "Name", placeholder: "e.g. Sunday 17 Nov", confirmLabel: "Create" }).then((name) => {
      if (name?.trim()) void playlistApi.create({ name: name.trim(), presentation_ids: [] }).then((p) => (markChanged(), setConfig({ playlistId: p.id })), notifyError);
    });
  useWidgetMenu(() => [
    ...((playlists ?? []).length > 1
      ? [{ key: "pl-switch", label: "Show playlist", icon: <ListMusic size={13} />, children: (playlists ?? []).map((p) => ({ key: p.id, label: p.name, checked: p.id === id, onSelect: () => setConfig({ playlistId: p.id }) })) }]
      : []),
    { key: "pl-new", label: "New playlist…", icon: <Plus size={13} />, onSelect: newPlaylist },
    ...(current
      ? [
          {
            key: "pl-rename",
            label: "Rename playlist…",
            icon: <Pencil size={13} />,
            onSelect: () =>
              void prompt({ title: "Rename playlist", value: current.name, confirmLabel: "Rename" }).then((name) => {
                if (name?.trim()) void playlistApi.update(current.id, { name: name.trim(), presentation_ids: current.presentation_ids }).then(markChanged).catch(notifyError);
              }),
          },
          {
            key: "pl-duplicate",
            label: "Duplicate playlist",
            icon: <Copy size={13} />,
            onSelect: () =>
              void playlistApi
                .create({ name: nextName(current.name, (playlists ?? []).map((p) => p.name)), presentation_ids: current.presentation_ids })
                .then((copy) => (markChanged(), setConfig({ playlistId: copy.id })), notifyError),
          },
          ...(sung ? [{ key: "pl-unsung", label: "Clear the sung marks", icon: <RotateCcw size={13} />, disabled: !sung.length, onSelect: () => void setSung(current.id).catch(notifyError) }] : []),
          {
            key: "pl-delete",
            label: "Delete playlist…",
            icon: <Trash2 size={13} />,
            danger: true,
            onSelect: () =>
              void confirm({ title: `Delete “${current.name}”?`, message: "The songs stay in their libraries.", confirmLabel: "Delete", danger: true }).then((ok) => {
                if (ok) void playlistApi.remove(current.id).then(markChanged).catch(notifyError);
              }),
          },
        ]
      : []),
  ]);
  return (
    <div
      className={`wg-column${dropping ? " drop-target" : ""}`}
      onDragOver={(e) => {
        if (!id || !e.dataTransfer.types.includes(PRESENTATION_DRAG)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setDropping(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropping(false)}
      onDrop={(e) => drop(e, count)}
    >
      <div className="wg-row wg-playlist-head">
        <div>
          <Select small value={id} placeholder="No playlists" options={(playlists ?? []).map((p) => ({ value: p.id, label: p.name }))} onChange={(playlistId) => setConfig({ playlistId })} />
        </div>
        {!!sung?.length && (
          <button className="icon-btn" title="Clear the sung marks" onClick={() => void setSung(id).catch(notifyError)}>
            <RotateCcw size={13} />
          </button>
        )}
      </div>
      <SongRows
        liveIds={liveIds}
        playlist={id ? { id, sung, onDrop: drop, length: count } : undefined}
        items={(data?.items ?? []).flatMap((i, at) => (i.missing ? [] : [{ id: i.summary.id, title: i.summary.title, at }]))}
      />
    </div>
  );
}

function LibraryWidget({ config, setConfig, width, height }: WidgetProps) {
  const { data: libraries } = useLive(() => libraryApi.listLibraries(), [], ["libraries"]);
  const lib = str(config.libraryId);
  const { data } = useLive(() => (lib ? libraryApi.listPresentations(lib) : libraryApi.listAllPresentations()), [lib], LIBRARY_TOPICS, { minGapMs: LIST_GAP_MS });
  const { data: live } = useLive(() => presenterApi.getState(), [], SHOW_TOPICS);
  const [query, setQuery] = useState("");
  const results = useMemo(() => search(data ?? [], query, (p) => p.title).slice(0, 200), [data, query]);
  const liveIds = [live?.slides?.presentation_id, live?.announcements?.presentation_id].filter(Boolean) as string[];
  const stacked = width < 280;
  // A short, narrow one keeps the search (it looks in every library).
  const withLibraries = !stacked || !isShort(height);
  const { prompt } = useDialogs();
  const { setReflowSelection } = useApp();
  const navigate = useNavigate();
  // The library shown, or the first one with "All libraries".
  const target = (libraries ?? []).find((l) => l.id === lib) ?? libraries?.[0];
  const makeSong = () => {
    if (!target) return;
    void prompt({ title: `New song in ${target.name}`, label: "Title", confirmLabel: "Create" }).then((title) => {
      if (!title?.trim()) return;
      void newSong(target.id, title.trim()).then((song) => {
        setReflowSelection(song.id);
        navigate("/reflow");
      }, notifyError);
    });
  };
  useWidgetMenu(() => [
    { key: "lib-new", label: target ? `New song in ${target.name}…` : "New song…", icon: <Plus size={13} />, disabled: !target, onSelect: makeSong },
    ...((libraries ?? []).length > 1
      ? [{ key: "lib-switch", label: "Show library", icon: <FolderOpen size={13} />, children: [{ value: "", label: "All libraries" }, ...(libraries ?? []).map((l) => ({ value: l.id, label: l.name }))].map((o) => ({ key: o.value || "all", label: o.label, checked: o.value === lib, onSelect: () => setConfig({ libraryId: o.value }) })) }]
      : []),
    ...(query ? [{ key: "lib-clear", label: "Clear the search", icon: <X size={13} />, onSelect: () => setQuery("") }] : []),
  ]);
  const searchBox = (
    <label className="wg-search">
      <Search size={13} />
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" />
    </label>
  );
  const librarySelect = <Select small value={lib} options={[{ value: "", label: "All libraries" }, ...(libraries ?? []).map((l) => ({ value: l.id, label: l.name }))]} onChange={(libraryId) => setConfig({ libraryId })} />;
  const rows = <SongRows liveIds={liveIds} items={results.map((p) => ({ id: p.id, title: p.title, hint: lib || width < 200 ? undefined : p.library_name, libraryId: p.library_id ?? (lib || null) }))} />;
  // Tall: the library on top, the songs, and the search at the bottom, near the hands.
  if (height >= 300) {
    return (
      <div className="wg-column wg-library-tall">
        {librarySelect}
        {rows}
        {searchBox}
      </div>
    );
  }
  return (
    <div className="wg-column">
      <div className={stacked ? "wg-column wg-tight" : "wg-row"}>
        {searchBox}
        {withLibraries && <div className={stacked ? "" : "wg-row-select"}>{librarySelect}</div>}
      </div>
      {rows}
    </div>
  );
}

// ---------------- screens ----------------

/** The screen as big as the widget allows, with a thin selector under it. */
function PreviewWidget({ config, setConfig }: WidgetProps) {
  const { data: screens } = useLive(() => screensApi.list(), [], ["screens"]);
  // "follow: stream": whichever screen the stream shows (the Livestream dashboard).
  const follows = !str(config.screenId) && config.follow === "stream";
  const { data: stream } = useLive(() => (follows ? streamApi.settings() : Promise.resolve(null)), [follows], ["stream"]);
  const id = str(config.screenId) || (follows ? stream?.screen_id : null) || screens?.[0]?.id || null;
  const { scene, offset } = useScene(id);
  const page = usePageEntry();
  useWidgetMenu(() => [
    ...((screens ?? []).length > 1
      ? [{ key: "pv-screen", label: "Show screen", icon: <MonitorPlay size={13} />, children: (screens ?? []).map((sc) => ({ key: sc.id, label: sc.name, checked: sc.id === id, onSelect: () => setConfig({ screenId: sc.id }) })) }]
      : []),
    ...(config.follow === "stream" || !str(config.screenId) ? [] : [{ key: "pv-follow", label: "Follow the stream's screen", icon: <Radio size={13} />, onSelect: () => setConfig({ screenId: "", follow: "stream" }) }]),
    ...page("pv-screens", "Screens page", "/screens", <MonitorCog size={13} />),
  ]);
  return (
    <div className="wg-preview">
      <div className="wg-preview-canvas">
        {scene?.screen.kind === "monitor" ? (
          <MonitorTiles small ids={scene.screen.monitor_screens ?? []} empty={<span className="monitor-empty">No screens chosen</span>} />
        ) : scene ? (
          <SceneCanvas scene={scene} offset={offset} />
        ) : (
          <span className="muted small">No screen</span>
        )}
      </div>
      <div className="wg-preview-bar">
        <Select small value={id ?? ""} placeholder="Choose a screen" options={(screens ?? []).map((s) => ({ value: s.id, label: s.name }))} onChange={(screenId) => setConfig({ screenId })} />
      </div>
    </div>
  );
}

/** The video inputs set up in OpenPres (not every camera the computer has). */
function VideoInputWidget({ height }: WidgetProps) {
  const { data: inputs } = useLive(() => devicesApi.inputs(), [], ["devices", "video-inputs"]);
  const { data: cams } = useLive(() => devicesApi.listVideo(), [], ["devices", "video-inputs"]);
  const { data: live } = useLive(() => liveApi.get(), [], SHOW_TOPICS);
  const current = live?.video_input ?? null;
  const connected = new Set((cams ?? []).map((c) => c.id));
  const page = usePageEntry();
  useWidgetMenu(() => [
    { key: "vi-off", label: "Take the camera off the video layer", icon: <VideoOff size={13} />, disabled: !current, onSelect: () => run(liveApi.setVideoInput(null)) },
    ...page("vi-media", "Set up video inputs", "/media", <Video size={13} />),
  ]);
  return (
    <div className="wg-column">
      {current && height >= 150 && <img className="wg-camera" src={cameraMjpegUrl(current, { w: 640, fps: 15 })} alt="Live camera" />}
      <div className="wg-list">
        {(inputs ?? []).map((input) => {
          const on = input.device_id === current;
          const missing = cams !== null && cams !== undefined && !connected.has(input.device_id);
          return (
            <button
              key={input.id}
              className={`list-row${on ? " active" : ""}`}
              disabled={missing && !on}
              onClick={() => run(liveApi.setVideoInput(on ? null : input.device_id))}
              title={missing ? "Its camera isn't connected" : on ? "Take it off the video layer" : "Put it on the video layer"}
            >
              {missing ? <VideoOff size={14} /> : <Video size={14} />}
              <span className="grow">{input.name}</span>
              <span className={`badge-live${on ? "" : " off"}`} />
            </button>
          );
        })}
        {inputs?.length === 0 && <div className="muted small wg-empty">Add video inputs in Media → Video inputs.</div>}
      </div>
    </div>
  );
}

// ---------------- audio ----------------

/** The buses a bus widget shows, in order (older widgets only have `bus`). */
function widgetBuses(config: Record<string, unknown>): number[] {
  const list = Array.isArray(config.buses) ? config.buses.map((n) => num(n, 1)) : [num(config.bus, 1)];
  return list.map((n) => Math.min(16, Math.max(1, n)));
}

/** `bus` stays the first one, so an older manager still shows that. */
const busesPatch = (buses: number[]) => ({ buses, bus: buses[0] });

function BusWidget({ config, setConfig, height }: WidgetProps) {
  const { data: view, setData } = useLive(() => audioApi.get(), [], ["audio", "devices"]);
  const buses = useBuses(view);
  const list = widgetBuses(config);
  const page = usePageEntry();
  useWidgetMenu(() => [
    {
      key: "bus-shown",
      label: "Buses shown",
      icon: <SlidersVertical size={13} />,
      children: [...new Set([...buses.shown, ...list])].sort((a, b) => a - b).map((n) => ({
        key: String(n),
        label: `${n}. ${view?.config.buses[n - 1]?.name ?? `Bus ${n}`}`,
        checked: list.includes(n),
        disabled: list.length === 1 && list.includes(n),
        onSelect: () => setConfig(busesPatch(list.includes(n) ? list.filter((x) => x !== n) : [...list, n].sort((a, b) => a - b))),
      })),
    },
    ...page("bus-audio", "Audio page", "/audio", <SlidersVertical size={13} />),
  ]);
  if (!view) return null;
  const choose = (i: number) => (v: string) => setConfig(busesPatch(list.map((n, j) => (j === i ? Number(v) : n))));
  // Too short for the strip: a row per bus with its meter and mute.
  if (height < 260) {
    return (
      <div className="wg-list wg-bus-rows">
        {list.map((number, i) => (
          <BusRow key={i} number={number} view={view} options={buses.options(number)} onChoose={choose(i)} onChange={setData} />
        ))}
      </div>
    );
  }
  return (
    <div className="wg-buses">
      {list.map((number, i) => (
        <div className="wg-column" key={i}>
          <Select small value={String(number)} options={buses.options(number)} onChange={choose(i)} />
          <BusStrip number={number} view={view} compact onChange={setData} />
        </div>
      ))}
    </div>
  );
}

function BusRow({ number, view, options, onChoose, onChange }: { number: number; view: AudioView; options: SelectOption[]; onChoose: (v: string) => void; onChange: (next: AudioView) => void }) {
  const meters = useMeters();
  const bus = view.config.buses[number - 1];
  if (!bus) return null;
  const mute = () =>
    void audioApi
      .setLevels(number, { muted: !bus.muted })
      .then((next) => {
        onChange(next);
        markTopicsChanged(["audio"]);
      })
      .catch(notifyError);
  return (
    <div className={`wg-bus-row${bus.muted ? " muted" : ""}`}>
      <Select small value={String(number)} options={options} onChange={onChoose} />
      <Meter levels={meters.buses[number - 1]} vertical={false} length="fill" />
      <button className={`btn btn-small btn-icon mute-btn${bus.muted ? " on" : ""}`} onClick={mute} title={bus.muted ? "Unmute" : "Mute"}>
        {bus.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
      </button>
    </div>
  );
}

function BusSettings({ config, setConfig }: WidgetProps) {
  const { data: view } = useLive(() => audioApi.get(), [], ["audio", "devices"]);
  const buses = useBuses(view);
  const list = widgetBuses(config);
  // Kept while the settings are open, so a bus that is unticked stays in the list.
  const [opened] = useState(list);
  const choices = [...new Set([...buses.shown, ...opened, ...list])].sort((a, b) => a - b);
  const toggle = (n: number) => {
    const next = list.includes(n) ? list.filter((x) => x !== n) : [...list, n].sort((a, b) => a - b);
    if (next.length) setConfig(busesPatch(next));
  };
  return (
    <div className="field">
      <label>Buses</label>
      {choices.map((n) => (
        <label key={n} className="check">
          <input type="checkbox" checked={list.includes(n)} onChange={() => toggle(n)} />
          {n}. {view?.config.buses[n - 1]?.name ?? `Bus ${n}`}
        </label>
      ))}
    </div>
  );
}

// ---------------- media ----------------

function useServerOffset() {
  const sent = useRef(0);
  const [offset, setOffset] = useState(0);
  const { data } = useLive(async () => {
    sent.current = Date.now();
    const p = await mediaApi.player();
    setOffset(p.now_ms - (sent.current + Date.now()) / 2);
    return p;
  }, [], SHOW_TOPICS);
  return { player: data, offset };
}

function MediaWidget({ config, setConfig, height }: WidgetProps) {
  const slot = str(config.slot, "audio") as PlayerSlot;
  const { player, offset } = useServerOffset();
  const playing = player?.[slot];
  useWidgetMenu(() => [
    ...(playing
      ? [
          { key: "mp-toggle", label: playing.playing ? "Pause" : "Play", icon: playing.playing ? <Pause size={13} /> : <Play size={13} />, onSelect: () => run(mediaApi.toggle(slot)) },
          { key: "mp-previous", label: "Previous", icon: <ChevronLeft size={13} />, onSelect: () => run(mediaApi.previous(slot)) },
          { key: "mp-next", label: "Next", icon: <ChevronRight size={13} />, onSelect: () => run(mediaApi.next(slot)) },
          { key: "mp-clear", label: "Clear", icon: <Eraser size={13} />, onSelect: () => run(mediaApi.clear(slot)) },
        ]
      : []),
    {
      key: "mp-slot",
      label: "Player",
      icon: <Clapperboard size={13} />,
      children: [
        { key: "visual", label: "Media", checked: slot === "visual", onSelect: () => setConfig({ slot: "visual" }) },
        { key: "audio", label: "Audio", checked: slot === "audio", onSelect: () => setConfig({ slot: "audio" }) },
      ],
    },
  ]);
  return (
    <div className="wg-column wg-media">
      {/* Short: the player alone (which one is in the widget's settings). */}
      <div className="btn-group wg-tabs">
        <button className={`btn btn-small${slot === "visual" ? " btn-active" : ""}`} onClick={() => setConfig({ slot: "visual" })}>
          Media
        </button>
        <button className={`btn btn-small${slot === "audio" ? " btn-active" : ""}`} onClick={() => setConfig({ slot: "audio" })}>
          Audio
        </button>
      </div>
      <Transport slot={slot} player={player} offset={offset} compact showVolume={height >= 130} />
    </div>
  );
}

function MediaSettings({ config, setConfig }: WidgetProps) {
  return (
    <div className="field">
      <label>Plays</label>
      <Select
        value={str(config.slot, "audio")}
        options={[
          { value: "visual", label: "Media (pictures and videos on the screens)" },
          { value: "audio", label: "Audio" },
        ]}
        onChange={(slot) => setConfig({ slot })}
      />
    </div>
  );
}

function MediaFolderWidget({ config, setConfig }: WidgetProps) {
  const { data: folders } = useLive(() => mediaApi.playlists(), [], SHOW_TOPICS);
  const { data: items } = useLive(() => mediaApi.list(), [], SHOW_TOPICS);
  const { player } = useServerOffset();
  const [selected, setSelected] = useState<number | null>(null);
  const folder = folders?.find((p) => p.id === config.playlistId) ?? folders?.[0];
  const names = new Map((items ?? []).map((m) => [m.id, m.name]));
  const page = usePageEntry();
  useWidgetMenu(() => [
    ...((folders ?? []).length > 1
      ? [{ key: "mf-folder", label: "Show folder", icon: <FolderOpen size={13} />, children: (folders ?? []).map((f) => ({ key: f.id, label: f.name, checked: f.id === folder?.id, onSelect: () => setConfig({ playlistId: f.id }) })) }]
      : []),
    ...page("mf-media", "Media page", "/media", <ImageIcon size={13} />),
  ]);
  if (!folder) return <div className="wg-empty muted small">Import media first.</div>;
  const slot: PlayerSlot = folder.kind === "audio" ? "audio" : "visual";
  const Icon = folder.kind === "audio" ? Music2 : folder.kind === "video" ? Film : ImageIcon;
  return (
    <div className="wg-column">
      <Select
        small
        value={folder.id}
        options={(folders ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.kind === "audio" ? "audio" : p.kind === "video" ? "videos" : "pictures" }))}
        onChange={(playlistId) => setConfig({ playlistId })}
      />
      <div className="wg-list">
        {folder.items.map((id, i) => {
          const playing = player?.[slot]?.playlist_id === folder.id && player?.[slot]?.index === i;
          return (
            <button
              key={`${id}-${i}`}
              className={`list-row${selected === i ? " active" : ""}${playing ? " live" : ""}`}
              onClick={() => setSelected(i)}
              ref={(el) =>
                contextEntries(el, () => (
                  setSelected(i),
                  [
                    heading("item", names.get(id) ?? "Missing"),
                    playing
                      ? { key: "pause", label: player?.[slot]?.playing ? "Pause" : "Play", icon: <Pause size={13} />, onSelect: () => run(mediaApi.toggle(slot)) }
                      : { key: "play", label: "Play", icon: <Play size={13} />, hint: "double-click", onSelect: () => run(mediaApi.play(slot, { playlist_id: folder.id, index: i })) },
                  ]
                ))
              }
              onDoubleClick={() => run(mediaApi.play(slot, { playlist_id: folder.id, index: i }))}
              title="Double-click to play"
            >
              {playing ? <Pause size={13} /> : <Icon size={13} />}
              <span className="grow">{names.get(id) ?? "Missing"}</span>
            </button>
          );
        })}
        {folder.items.length === 0 && <div className="muted small wg-empty">Empty folder.</div>}
      </div>
    </div>
  );
}

// ---------------- time ----------------

const CLOCK_FORMATS = ["HH:mm:ss", "HH:mm", "h:mm:ss a", "h:mm a"];

function ClockWidget({ config, setConfig, width, height }: WidgetProps) {
  const now = useNow(500);
  const format = str(config.format, "HH:mm:ss");
  const text = formatClock(new Date(now), format);
  useWidgetMenu(() => [
    {
      key: "ck-format",
      label: "Format",
      icon: <Clock3 size={13} />,
      children: CLOCK_FORMATS.map((f) => ({ key: f, label: formatClock(new Date(now), f), hint: f, checked: f === format, onSelect: () => setConfig({ format: f }) })),
    },
  ]);
  // As big as the room allows (digits are about 0.6 em wide).
  const size = Math.max(12, Math.min(width / (Math.max(4, text.length) * 0.62), height / 1.25));
  return (
    <div className="wg-clock" style={{ fontSize: `${size}px` }}>
      {text}
    </div>
  );
}

function TimersWidget() {
  const { data: timers } = useLive(() => timersApi.list(), [], SHOW_TOPICS);
  const { data: services } = useLive(() => timersApi.services(), [], SHOW_TOPICS);
  const now = useNow(250);
  const page = usePageEntry();
  const running = (timers ?? []).filter((t) => t.running);
  useWidgetMenu(() => [
    { key: "tm-pause", label: "Pause every timer", icon: <Pause size={13} />, disabled: !running.length, onSelect: () => running.forEach((t) => run(timersApi.action(t.id, "pause"))) },
    ...page("tm-services", "Services page", "/services", <Timer size={13} />),
  ]);
  if (!timers?.length) return <div className="wg-empty muted small">Create timers in the Services page.</div>;
  return (
    <div className="wg-list">
      {timers.map((t) => (
        <div
          key={t.id}
          className="wg-timer"
          ref={(el) =>
            contextEntries(el, () => [
              heading("timer", t.name),
              { key: "toggle", label: t.running ? "Pause" : "Start", icon: t.running ? <Pause size={13} /> : <Play size={13} />, onSelect: () => run(timersApi.action(t.id, t.running ? "pause" : "start")) },
              { key: "reset", label: "Reset", icon: <RotateCcw size={13} />, onSelect: () => run(timersApi.action(t.id, "reset")) },
            ])
          }
        >
          <span className="grow" title={t.name}>
            {t.name}
          </span>
          <span className="wg-timer-value">{formatDuration(timerValue(t, now, services ?? []), "H:mm:ss")}</span>
          <button className="icon-btn" onClick={() => run(timersApi.action(t.id, t.running ? "pause" : "start"))} title={t.running ? "Pause" : "Start"}>
            {t.running ? <Pause size={13} /> : <Play size={13} />}
          </button>
          <button className="icon-btn" onClick={() => run(timersApi.action(t.id, "reset"))} title="Reset">
            <RotateCcw size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}

// ---------------- props ----------------

/**
 * The props of a collection, each a switch. Operators see the collections that are theirs: the
 * Stage operator the Stage's, the Livestream operator the Livestream's, the others both.
 */
function PropsWidget({ config, setConfig }: WidgetProps) {
  const { mode } = useManager();
  const { data: all } = useLive(() => themesApi.list("props"), [], SHOW_TOPICS);
  const { data: live } = useLive(() => liveApi.get(), [], SHOW_TOPICS);
  const sides = { stage: can(mode, "stage"), livestream: can(mode, "stream") };
  const collections = (all ?? []).filter((c) => sides[c.props_for ?? "stage"]);
  const collection = collections.find((c) => c.id === config.themeId) ?? collections[0];
  const shownOn = (live?.props ?? []).filter((r) => r.theme_id === collection?.id);
  useWidgetMenu(() => [
    ...(collection
      ? [{ key: "pp-off", label: "Turn them all off", icon: <Eraser size={13} />, disabled: !shownOn.length, onSelect: () => shownOn.forEach((r) => run(liveApi.setProp(collection.id, r.design_id, false))) }]
      : []),
    ...(collections.length > 1
      ? [{ key: "pp-collection", label: "Show collection", icon: <Shapes size={13} />, children: collections.map((c) => ({ key: c.id, label: c.name, checked: c.id === collection?.id, onSelect: () => setConfig({ themeId: c.id }) })) }]
      : []),
  ]);
  if (!collection)
    return <div className="wg-empty muted small">{all?.length ? "No props collections for this mode." : "Create props in Themes → Props."}</div>;
  const on = (designId: string) => (live?.props ?? []).some((r) => r.theme_id === collection.id && r.design_id === designId);
  const both = sides.stage && sides.livestream;
  return (
    <div className="wg-column">
      {collections.length > 1 && (
        <Select
          small
          value={collection.id}
          options={collections.map((c) => ({ value: c.id, label: c.name, group: both ? (c.props_for === "livestream" ? "Livestream" : "Stage") : undefined }))}
          onChange={(themeId) => setConfig({ themeId })}
        />
      )}
      <div className="wg-list">
        {collection.designs.map((d) => (
          <label key={d.id} className={`wg-prop${on(d.id) ? " on" : ""}`} title={on(d.id) ? "On: click to turn it off" : "Off: click to show it"}>
            <span className="grow">{d.name}</span>
            <Toggle small checked={on(d.id)} onChange={(active) => run(liveApi.setProp(collection.id, d.id, active))} />
          </label>
        ))}
      </div>
    </div>
  );
}

// ---------------- stream ----------------

function StreamWidget({ width, height }: WidgetProps) {
  const { data: status } = useLive(() => streamApi.status(), [], ["stream"]);
  const now = useNow(500);
  const running = !!status?.running;
  const labels = width >= 100;
  const page = usePageEntry();
  useWidgetMenu(() => [
    running
      ? { key: "st-stop", label: "Stop", icon: <Square size={13} />, danger: true, onSelect: () => run(streamApi.stop()) }
      : { key: "st-start", label: "Go live", icon: <Radio size={13} />, onSelect: () => run(streamApi.start()) },
    ...page("st-live", "Stream settings", "/live", <Radio size={13} />),
  ]);
  return (
    <div className={`wg-stream${isShort(height) && width >= 200 ? " row" : ""}`}>
      {running && status?.started_at_ms ? (
        <span className="badge-live">
          {status.streaming ? "LIVE" : "REC"} {formatDuration(now - status.started_at_ms, "H:mm:ss")}
        </span>
      ) : (
        <span className="muted small">{status?.error ? "Stopped with an error" : "Off air"}</span>
      )}
      <button className={`btn ${running ? "btn-danger" : "btn-live"}`} onClick={() => run(running ? streamApi.stop() : streamApi.start())} title={running ? "Stop" : "Go live"}>
        {running ? <Square size={14} /> : <Radio size={15} />}
        {labels && (running ? "Stop" : "Go live")}
      </button>
    </div>
  );
}

// ---------------- registry ----------------

const bus: Omit<WidgetDef, "type"> = {
  title: "Audio bus",
  description: "Volume, gain, mute and meter of one or more buses",
  icon: SlidersVertical,
  size: [1, 2],
  render: (p) => <BusWidget {...p} />,
  settings: (p) => <BusSettings {...p} />,
};

export const WIDGETS: WidgetDef[] = [
  { type: "presenter", title: "Presentation control", description: "Previous / next / clear (also the arrow keys)", icon: Presentation, size: [2, 2], render: (p) => <PresenterWidget {...p} />, settings: (p) => <PresenterSettings {...p} /> },
  { type: "clear", title: "Clear", description: "Clear groups, and every layer in the order they stack", icon: Eraser, size: [1, 3], render: (p) => <ClearWidget {...p} /> },
  { type: "playlist", title: "Playlist songs", description: "Double-click a song of a playlist to present it; drop songs here to add them", icon: ListMusic, size: [2, 2], render: (p) => <PlaylistWidget {...p} /> },
  { type: "library", title: "Library songs", description: "Search libraries; double-click to present", icon: Music2, size: [2, 2], render: (p) => <LibraryWidget {...p} /> },
  { type: "slides", title: "Live slides", description: "The live presentation's slides as they look; switch its arrangement", icon: Layers, size: [3, 3], render: (p) => <LiveSlidesWidget {...p} /> },
  { type: "bible", title: "Bible", description: "Type a reference, pick verses from the chapter, step through them", icon: BookOpen, size: [2, 3], render: (p) => <BibleWidget {...p} /> },
  { type: "preview", title: "Screen preview", description: "Watch any virtual screen", icon: MonitorPlay, size: [2, 2], bare: true, render: (p) => <PreviewWidget {...p} /> },
  { type: "video-input", title: "Video input", description: "Put one of the video inputs on the video layer", icon: Video, size: [1, 2], render: (p) => <VideoInputWidget {...p} /> },
  { type: "bus", ...bus },
  { type: "audio-input", ...bus, hidden: true },
  { type: "audio-output", ...bus, hidden: true },
  { type: "media", title: "Media player", description: "Scrub, pause, previous/next and clear", icon: Clapperboard, size: [2, 1], render: (p) => <MediaWidget {...p} />, settings: (p) => <MediaSettings {...p} /> },
  { type: "media-playlist", title: "Media folder", description: "Double-click an item of a media folder to play it", icon: FolderOpen, size: [2, 2], render: (p) => <MediaFolderWidget {...p} /> },
  { type: "props", title: "Props", description: "Turn props on and off (this mode's collections)", icon: Shapes, size: [2, 2], render: (p) => <PropsWidget {...p} /> },
  { type: "timers", title: "Timers", description: "Start, pause and reset timers", icon: Timer, size: [2, 1], render: () => <TimersWidget /> },
  {
    type: "clock",
    title: "Clock",
    description: "The current time",
    icon: Clock3,
    size: [1, 1],
    render: (p) => <ClockWidget {...p} />,
    settings: ({ config, setConfig }) => (
      <div className="field">
        <label>Format</label>
        <input className="input" value={str(config.format, "HH:mm:ss")} onChange={(e) => setConfig({ format: e.target.value })} />
      </div>
    ),
  },
  { type: "macros", title: "Macros", description: "The admin's macros: several steps from one button", icon: Zap, size: [2, 1], render: (p) => <MacrosWidget {...p} /> },
  { type: "screen-presets", title: "Screen presets", description: "Switch each screen between the admin's layer presets", icon: MonitorCog, size: [2, 2], render: (p) => <ScreenPresetsWidget {...p} /> },
  { type: "backgrounds", title: "Backgrounds", description: "Change the background of one screen or all of them", icon: Wallpaper, size: [2, 3], render: (p) => <BackgroundsWidget {...p} />, settings: (p) => <BackgroundsSettings {...p} /> },
  { type: "dashboards", title: "Dashboards", description: "Switch between this mode's dashboards", icon: LayoutDashboard, size: [1, 1], render: (p) => <DashboardsWidget {...p} /> },
  { type: "stream", title: "Stream", description: "Go live / stop with the elapsed time", icon: Radio, size: [1, 1], render: (p) => <StreamWidget {...p} /> },
];

export const widgetDef = (type: string) => WIDGETS.find((w) => w.type === type);
