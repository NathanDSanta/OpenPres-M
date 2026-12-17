import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Eraser,
  Monitor,
  MoreHorizontal,
  Music2,
  Play,
  Presentation,
  Radio,
  Search,
  Shapes,
  SlidersVertical,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { audioApi, libraryApi, markChanged, presenterApi, useLive } from "@/api";
import { SHOW_TOPICS } from "@/api/events";
import { useSongs } from "@/hooks/useSongs";
import { useBuses } from "@/hooks/useBuses";
import { useMediaIndex } from "@/hooks/useMediaIndex";
import { usePresentationTheme } from "@/hooks/usePresentationTheme";
import { useWindow } from "@/components/songs/PresentationList";
import { widgetDef } from "@/components/home/widgets";
import ClearWidget from "@/components/home/ClearWidget";
import BibleWidget from "@/components/home/BibleWidget";
import MacrosWidget from "@/components/home/MacrosWidget";
import SlideCard from "@/components/slides/SlideCard";
import ModeSwitcher from "@/components/global/ModeSwitcher";
import { BusStrip } from "@/components/audio/BusStrip";
import Select from "@/components/ui/Select";
import { lookForSlide, slideState } from "@/lib/looks";
import { can, type Area } from "@/lib/manager";
import { setInterface } from "@/lib/touch";
import { useApp } from "@/state/AppContext";
import { useManager } from "@/state/Manager";
import { notifyError } from "@/state/Dialogs";
import "@/styles/Home.css";
import "@/styles/Touch.css";

const run = (p: Promise<unknown>) =>
  void p.then(markChanged).catch((e) => {
    if (String(e?.message ?? e).startsWith("nothing is live")) return;
    notifyError(e);
  });

type TabId = "show" | "songs" | "bible" | "clear" | "macros" | "timers" | "audio" | "stream" | "more";

interface Tab {
  id: TabId;
  label: string;
  icon: LucideIcon;
  areas: Area[];
}

const TABS: Tab[] = [
  { id: "show", label: "Show", icon: Presentation, areas: ["stage"] },
  { id: "songs", label: "Songs", icon: Music2, areas: ["stage"] },
  { id: "bible", label: "Bible", icon: BookOpen, areas: ["stage"] },
  { id: "clear", label: "Clear", icon: Eraser, areas: ["stage", "stream"] },
  { id: "macros", label: "Macros", icon: Zap, areas: ["stage", "stream"] },
  { id: "timers", label: "Timers", icon: Clock3, areas: ["stage"] },
  { id: "audio", label: "Audio", icon: SlidersVertical, areas: ["stage", "stream"] },
  { id: "stream", label: "Stream", icon: Radio, areas: ["stream"] },
];

const TAB_KEY = "openpres.touch.tab";

function useWide(query = "(min-width: 700px)") {
  const [wide, setWide] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const change = () => setWide(m.matches);
    m.addEventListener("change", change);
    return () => m.removeEventListener("change", change);
  }, [query]);
  return wide;
}

/**
 * The server's interface on a phone or tablet: one full-screen view at a time and tabs at the
 * bottom, like a remote. Songs open in Show, where a tap puts a slide on screen.
 */
export default function Touch() {
  const { mode } = useManager();
  const wide = useWide();
  // Landscape tablets: the songs beside the slides of the one picked.
  const split = useWide("(min-width: 1000px)");
  useMediaIndex();
  const tabs = TABS.filter((t) => t.areas.some((a) => can(mode, a))).map((t) => (t.id === "clear" && !can(mode, "stage") ? { ...t, label: "Props", icon: Shapes } : t));
  // Phones get four tabs and "More"; tablets have room for all.
  const overflow = !wide && tabs.length > 5;
  const bar = overflow ? [...tabs.slice(0, 4), { id: "more" as const, label: "More", icon: MoreHorizontal, areas: [] }] : tabs;
  const [saved, setSaved] = useState<TabId>(() => (sessionStorage.getItem(TAB_KEY) as TabId | null) ?? "show");
  const tab = saved === "more" ? (overflow ? "more" : tabs[0]?.id) : tabs.some((t) => t.id === saved) ? saved : tabs[0]?.id;
  const open = (id: TabId) => {
    setSaved(id);
    sessionStorage.setItem(TAB_KEY, id);
  };
  const current = [...tabs, bar[bar.length - 1]].find((t) => t.id === tab);

  return (
    <div className="touch">
      <header className="touch-head">
        <ModeSwitcher />
        <h1>{current?.label}</h1>
        <button className="icon-btn" onClick={() => setInterface("full")} title="Full interface" aria-label="Full interface">
          <Monitor size={18} />
        </button>
      </header>
      <main className="touch-view">
        {tab === "show" && <ShowView />}
        {tab === "songs" &&
          (split ? (
            <div className="touch-split">
              <SongsView onOpen={() => undefined} />
              <ShowView />
            </div>
          ) : (
            <SongsView onOpen={() => open("show")} />
          ))}
        {tab === "bible" && <BibleWidget config={{}} setConfig={() => undefined} w={4} h={8} cell={100} width={400} height={800} />}
        {tab === "clear" && <ClearView />}
        {tab === "macros" && <MacrosWidget width={400} height={600} />}
        {tab === "timers" && <WidgetView type="timers" />}
        {tab === "audio" && <AudioView />}
        {tab === "stream" && <StreamView />}
        {tab === "more" && (
          <div className="touch-more">
            {tabs.slice(4).map((t) => (
              <button key={t.id} className="touch-row" onClick={() => open(t.id)}>
                <t.icon size={20} />
                <span className="grow">{t.label}</span>
                <ChevronRight size={18} />
              </button>
            ))}
          </div>
        )}
      </main>
      <nav className="touch-tabs" style={{ gridTemplateColumns: `repeat(${bar.length}, 1fr)` }}>
        {bar.map((t) => (
          <button key={t.id} className={tab === t.id || (t.id === "more" && !bar.some((b) => b.id === tab)) ? "active" : ""} onClick={() => open(t.id)}>
            <t.icon size={22} />
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

/** A widget of the dashboard, full screen (its settings are kept on this device). */
function WidgetView({ type, initial = {} }: { type: string; initial?: Record<string, unknown> }) {
  const key = `openpres.touch.${type}`;
  const [config, setConfigState] = useState<Record<string, unknown>>(() => {
    try {
      return { ...initial, ...JSON.parse(localStorage.getItem(key) ?? "{}") };
    } catch {
      return initial;
    }
  });
  const setConfig = (patch: Record<string, unknown>) =>
    setConfigState((c) => {
      const next = { ...c, ...patch };
      localStorage.setItem(key, JSON.stringify(next));
      return next;
    });
  const def = widgetDef(type);
  return <div className="touch-widget">{def?.render({ config, setConfig, w: 4, h: 6, cell: 100, width: 400, height: 600 })}</div>;
}

// ---------------- show ----------------

/**
 * The song picked in Songs (or the one live): its slides, a tap shows one. Previous and next
 * stay under the thumb.
 */
function ShowView() {
  const { songsSelection, setSongsSelection } = useApp();
  const { data: live } = useLive(() => presenterApi.getState(), [], SHOW_TOPICS);
  const state = live?.slides ?? null;
  const id = songsSelection ?? state?.presentation_id ?? null;
  const isLive = !!state && state.presentation_id === id;
  const [picked, setPicked] = useState<{ id: string; arrangement: string } | null>(null);
  const arrangement = isLive ? state.arrangement : picked?.id === id ? picked.arrangement : undefined;
  const { data: presentation } = useLive(() => (id ? libraryApi.getPresentation(id) : Promise.resolve(null)), [id], SHOW_TOPICS);
  const { theme } = usePresentationTheme(presentation?.id === id ? presentation : null);
  const wanted = arrangement && arrangement !== "default" ? arrangement : undefined;
  const { data: slides } = useLive(() => (id ? libraryApi.getSlides(id, wanted) : Promise.resolve(null)), [id, wanted], SHOW_TOPICS);

  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    grid.current?.querySelector<HTMLElement>(".slide-card.live")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [state?.slide_index, slides]);

  const list = slides?.slides ?? [];
  const title = presentation?.metadata.title ?? state?.title ?? "";
  const arrangements = [{ value: "default", label: "As written" }, ...(presentation?.arrangements ?? []).filter((a) => a.name !== "default").map((a) => ({ value: a.name, label: a.name }))];
  // What's drawn is what goes on screen: the same arrangement.
  const show = (i: number) => (isLive ? run(presenterApi.goto(i, "slides")) : run(presenterApi.load({ presentation_id: id!, arrangement: slides?.arrangement ?? wanted, index: i })));
  const switchArrangement = (a: string) => {
    if (!id) return;
    if (!isLive) return setPicked({ id, arrangement: a });
    run(presenterApi.load({ presentation_id: id, arrangement: a === "default" ? undefined : a, index: 0 }));
  };

  return (
    <div className="touch-show">
      <div className="touch-show-head">
        <div className="touch-show-title">
          <span className={`wg-live-dot${isLive ? "" : " off"}`} />
          <strong>{title || "Nothing selected"}</strong>
        </div>
        {presentation && arrangements.length > 1 && (
          <div className="touch-show-arrangement">
            <Select value={slides?.arrangement ?? "default"} options={arrangements} onChange={switchArrangement} />
          </div>
        )}
        {!isLive && state && (
          <button className="btn btn-small" onClick={() => setSongsSelection(state.presentation_id)}>
            <span className="wg-live-dot" /> Live
          </button>
        )}
      </div>
      <div className="touch-slides" ref={grid}>
        {!id && <div className="touch-empty">Pick a song in Songs.</div>}
        {presentation &&
          presentation.id === id &&
          list.map((slide, i) => (
            <SlideCard
              key={`${slide.group}-${slide.index}-${i}`}
              look={lookForSlide(theme, presentation, slide.group)}
              slide={{ ...slideState(title, list, i, presentation.id), total_slides: slides?.total ?? list.length }}
              number={i + 1}
              group={slide.group}
              live={isLive && i === state.slide_index}
              onClick={() => show(i)}
            />
          ))}
      </div>
      <div className="touch-steps">
        <button className="btn" onClick={() => run(presenterApi.previous("all"))} aria-label="Previous">
          <ChevronLeft size={30} />
        </button>
        <button className="btn btn-danger" onClick={() => run(presenterApi.clear("slides"))} aria-label="Clear slides">
          <Eraser size={20} />
        </button>
        <button className="btn btn-primary" onClick={() => run(presenterApi.next("all"))} aria-label="Next">
          <ChevronRight size={30} />
        </button>
      </div>
    </div>
  );
}

// ---------------- songs ----------------

/** Libraries and playlists, searchable; a tap opens the song in Show, ▶ presents it. */
function SongsView({ onOpen }: { onOpen: () => void }) {
  const songs = useSongs();
  const { data: live } = useLive(() => presenterApi.getState(), [], SHOW_TOPICS);
  const liveId = live?.slides?.presentation_id ?? live?.announcements?.presentation_id;
  const shown = useWindow(songs.presentations.length);
  const sources = useMemo(
    () => [
      { value: "all", label: "All songs" },
      ...songs.libraries.map((l) => ({ value: `library:${l.id}`, label: l.name, group: "Libraries" })),
      ...songs.playlists.map((p) => ({ value: `playlist:${p.id}`, label: p.name, group: "Playlists" })),
    ],
    [songs.libraries, songs.playlists],
  );
  const source = songs.source ? (songs.source.type === "all" ? "all" : `${songs.source.type}:${songs.source.id}`) : null;
  const pick = (value: string) => {
    const [type, id] = value.split(":");
    songs.selectSource(type === "all" ? { type: "all" } : { type: type as "library" | "playlist", id });
  };
  const open = (id: string) => {
    songs.setSelectedId(id);
    onOpen();
  };
  const present = (id: string) => {
    songs.setSelectedId(id);
    run(presenterApi.load({ presentation_id: id, index: 0 }));
    onOpen();
  };
  return (
    <div className="touch-songs">
      <div className="touch-songs-bar">
        <Select value={source} options={sources} placeholder="No libraries" onChange={pick} />
        <label className="touch-search">
          <Search size={16} />
          <input value={songs.query} onChange={(e) => songs.setQuery(e.target.value)} placeholder="Search songs" type="search" />
        </label>
      </div>
      <div className="touch-list" ref={shown.scroller}>
        {songs.error && <div className="alert alert-error">{songs.error}</div>}
        {!songs.loadingList && songs.presentations.length === 0 && <div className="touch-empty">{songs.query ? "Nothing matches." : "No songs here."}</div>}
        <div style={{ paddingTop: shown.before, paddingBottom: shown.after }}>
          {songs.presentations.slice(shown.first, shown.last).map((p, i) => (
            <div key={p.id} ref={i === 0 ? shown.firstRow : undefined} className={`touch-row${p.id === songs.selectedId ? " active" : ""}`} onClick={() => open(p.id)}>
              <span className={`wg-live-dot${p.id === liveId ? "" : " off"}`} />
              <span className="grow">
                {p.title}
                {songs.source?.type !== "library" && p.library_name && <small>{p.library_name}</small>}
              </span>
              <button
                className="icon-btn"
                aria-label="Present"
                onClick={(e) => {
                  e.stopPropagation();
                  present(p.id);
                }}
              >
                <Play size={18} />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------- clear, props, audio ----------------

function ClearView() {
  const { mode } = useManager();
  return (
    <div className="touch-clear">
      {can(mode, "stage") && (
        <div className="touch-clear-buttons">
          <ClearWidget width={100} height={800} />
        </div>
      )}
      <Section title={can(mode, "stage") ? "Props" : undefined}>
        <WidgetView type="props" />
      </Section>
    </div>
  );
}

function AudioView() {
  const { data: view, setData } = useLive(() => audioApi.get(), [], ["audio", "devices"]);
  const buses = useBuses(view);
  return (
    <div className="touch-audio">
      <Section title="Player">
        <WidgetView type="media" initial={{ slot: "audio" }} />
      </Section>
      <Section title="Buses">
        <div className="touch-buses">{view && buses.shown.map((n) => <BusStrip key={n} number={n} view={view} compact onChange={setData} />)}</div>
      </Section>
    </div>
  );
}

function StreamView() {
  return (
    <div className="touch-audio">
      <WidgetView type="stream" />
      <div className="touch-preview">
        <WidgetView type="preview" initial={{ follow: "stream" }} />
      </div>
      <Section title="Video input">
        <WidgetView type="video-input" />
      </Section>
    </div>
  );
}

function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="touch-section">
      {title && <h2>{title}</h2>}
      {children}
    </section>
  );
}
