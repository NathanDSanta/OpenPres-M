import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { isTauri } from "./transport";
import { apiGet } from "./client";

/**
 * A revision number that increases whenever anything changes in the backend. Desktop
 * windows get Tauri events, browsers get server-sent events; both fall back to polling.
 *
 * Each change says what it was about (topics: the API area, like "audio" or "presenter").
 * A page that only shows some areas passes them to `useLive` and refetches only when one of
 * them changes: moving a fader doesn't make every screen preview reload.
 */
let revision = 0;
/** The last change about anything (no topics). */
let allRevision = 0;
const topicRevision = new Map<string, number>();
let started = false;
const listeners = new Set<() => void>();

function bump(next?: number, topics?: string[]) {
  const value = typeof next === "number" && Number.isFinite(next) ? next : revision + 1;
  if (value === revision) return;
  revision = value;
  if (topics && topics.length) topics.forEach((t) => topicRevision.set(t, value));
  else allRevision = value;
  listeners.forEach((l) => l());
}

/** The revision a page with these topics cares about. */
function revisionOf(topics?: readonly string[]): number {
  if (!topics) return revision;
  let r = allRevision;
  for (const t of topics) r = Math.max(r, topicRevision.get(t) ?? 0);
  return r;
}

/** "12 audio,stream" (or an older "12"). */
function parseChange(data: unknown): { revision: number; topics: string[] } {
  if (typeof data === "number") return { revision: data, topics: [] };
  if (data && typeof data === "object") {
    const d = data as { revision?: number; topics?: string[] };
    return { revision: Number(d.revision), topics: d.topics ?? [] };
  }
  const [rev, topics] = String(data).split(" ");
  return { revision: Number(rev), topics: topics ? topics.split(",").filter(Boolean) : [] };
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  if (isTauri()) {
    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen<unknown>("openpres://changed", (e) => {
        const change = parseChange(e.payload);
        bump(change.revision, change.topics);
      }),
    );
  } else {
    const connect = () => {
      const source = new EventSource("/api/events", { withCredentials: true });
      source.addEventListener("changed", (e) => {
        const change = parseChange((e as MessageEvent).data);
        bump(change.revision, change.topics);
      });
      source.onerror = () => {
        source.close();
        setTimeout(connect, 3000);
      };
    };
    connect();
  }
  // Safety net (missed events, sleeping laptops, timers that only tick client-side). A newer
  // revision seen here usually is a change whose event is on its way: it gets a moment to
  // arrive with its topics, because a change without topics reloads every page.
  setInterval(() => {
    apiGet<{ revision: number }>("/revision")
      .then((r) => {
        if (r.revision > revision) setTimeout(() => r.revision > revision && bump(r.revision), 1500);
        else if (r.revision < revision) bump(r.revision); // the server restarted
      })
      .catch(() => undefined);
  }, 4000);
}

/**
 * The current revision; with topics, it only moves when one of them changes. With
 * `minGapMs`, it moves at most that often (the last change is never lost): for data that is
 * expensive to reload, like a song list during an import of hundreds of songs.
 */
export function useRevision(topics?: readonly string[], minGapMs = 0): number {
  start();
  const live = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => revisionOf(topics),
  );
  const [shown, setShown] = useState(live);
  const last = useRef(0);
  useEffect(() => {
    if (!minGapMs || live === shown) return;
    const show = () => {
      last.current = performance.now();
      setShown(live);
    };
    const wait = last.current + minGapMs - performance.now();
    if (wait <= 0) return show();
    const timer = setTimeout(show, wait);
    return () => clearTimeout(timer);
  }, [live, shown, minGapMs]);
  return minGapMs ? shown : live;
}

/** Notifies listeners locally right away (after our own requests). */
export function markChanged() {
  bump();
}

/** Same, for a change about these topics only (as in `useLive`). */
export function markTopicsChanged(topics: string[]) {
  bump(undefined, topics);
}

/**
 * Loads data and reloads it whenever the backend changes (with `topics`: only when one of
 * those areas changes, e.g. ["audio"]). Never runs two requests at once: changes during a
 * request trigger exactly one follow-up.
 */
export function useLive<T>(load: () => Promise<T>, deps: unknown[] = [], topics?: readonly string[], options: { minGapMs?: number } = {}) {
  const rev = useRevision(topics, options.minGapMs);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  const busy = useRef(false);
  const again = useRef(false);
  const generation = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    generation.current += 1;
    const run = async () => {
      if (busy.current) {
        // A request is in flight: run once more when it finishes.
        again.current = true;
        return;
      }
      busy.current = true;
      const started = generation.current;
      try {
        const result = await loadRef.current();
        if (!mounted.current) return;
        if (started === generation.current) {
          setData(result);
          setError(null);
        } else {
          again.current = true; // inputs changed meanwhile: this result is stale
        }
      } catch (err) {
        if (mounted.current && started === generation.current) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        busy.current = false;
        if (again.current && mounted.current) {
          again.current = false;
          void run();
        }
      }
    };
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rev, tick, ...deps]);

  return { data, error, reload: () => setTick((t) => t + 1), setData };
}

/** What a screen's picture depends on (see useScene). */
export const SCENE_TOPICS = [
  "presenter",
  "live",
  "screens",
  "themes",
  "media",
  "player",
  "bible",
  "bibles",
  "timers",
  "presentations",
  "libraries",
  "services",
  "groups",
  "video-inputs",
] as const;

/** Everything about the show (what's on screens, songs, playlists, media...). */
export const SHOW_TOPICS = [...SCENE_TOPICS, "playlists"] as const;

/**
 * What song lists show. Lists reload only when one of these changes (not at every slide
 * change or fader move: with 10,000 songs a list is 2 MB), and at most once a second.
 */
export const LIBRARY_TOPICS = ["libraries", "presentations", "playlists"] as const;
export const LIST_GAP_MS = 1000;
