import { useSyncExternalStore } from "react";
import { isTauri } from "./transport";
import { translationApi } from "./translation";
import type { LiveTextSnapshot } from "@/types";

/**
 * The live text of the translation channels (Interpreter + text) as it's spoken: what the
 * Translation page previews and what Live text elements show on screens and the stream. The
 * server's windows get it as Tauri events, browsers as server-sent events; the whole text is
 * fetched first (and again after a lost connection). Servers without live text: nothing.
 */
let texts: ReadonlyMap<string, LiveTextSnapshot> = new Map();
const listeners = new Set<() => void>();
let started = false;

function put(snapshot: LiveTextSnapshot) {
  const next = new Map(texts);
  next.set(snapshot.track, snapshot);
  texts = next;
  listeners.forEach((l) => l());
}

/** Fetches every channel's text; false when the server has no live text. */
async function refresh(): Promise<boolean> {
  try {
    (await translationApi.texts()).texts.forEach(put);
    return true;
  } catch {
    return false;
  }
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  if (isTauri()) {
    void refresh();
    void import("@tauri-apps/api/event").then(({ listen }) => listen<LiveTextSnapshot>("openpres://live-text", (e) => put(e.payload)));
    return;
  }
  let wait = 3000;
  const connect = async () => {
    if (!(await refresh())) {
      // An older server, or none right now: ask again later, less and less often.
      wait = Math.min(wait * 2, 60000);
      window.setTimeout(() => void connect(), wait);
      return;
    }
    wait = 3000;
    const source = new EventSource("/api/translation/text/events", { withCredentials: true });
    source.addEventListener("text", (e) => {
      try {
        put(JSON.parse((e as MessageEvent).data) as LiveTextSnapshot);
      } catch {
        /* not a snapshot */
      }
    });
    source.onerror = () => {
      source.close();
      window.setTimeout(() => void connect(), wait);
    };
  };
  void connect();
}

/** Every channel's live text now, for drawing (screens redraw it a few times a second). */
export function currentLiveTexts(): ReadonlyMap<string, LiveTextSnapshot> {
  start();
  return texts;
}

/** Every channel's live text, by channel key; re-renders on every change. */
export function useLiveTexts(): ReadonlyMap<string, LiveTextSnapshot> {
  start();
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => texts,
  );
}

/**
 * The newest words of a channel's text, up to `length` characters, starting at a word: what a
 * Live text element shows.
 */
export function liveTextTail(text: LiveTextSnapshot | undefined, length: number): string {
  if (!text) return "";
  const current = `${text.text}${text.partial}`.trim();
  let out = [...text.lines, current].filter(Boolean).join(" ");
  if (out.length > length) {
    out = out.slice(out.length - length);
    const space = out.indexOf(" ");
    if (space >= 0 && space < out.length - 1) out = out.slice(space + 1);
  }
  return out;
}
