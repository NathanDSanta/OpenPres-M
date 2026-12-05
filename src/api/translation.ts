import { apiGet, apiPut } from "./client";
import type { LiveTextSnapshot, PublicTranslationTrack, TranslationTrack, TranslationView } from "@/types";

/** Translation channels (the server's translation.rs). */
export const translationApi = {
  get: () => apiGet<TranslationView>("/translation"),
  /** Without `words`, the server keeps them. */
  replace: (tracks: TranslationTrack[], words?: string[]) => apiPut<TranslationView>("/translation", words ? { tracks, words } : { tracks }),
  /** Every channel's live text now (see liveText.ts for the changes). */
  texts: () => apiGet<{ texts: LiveTextSnapshot[] }>("/translation/text"),
  /** Public (phones, the viewer page): every channel and whether it can be heard now. */
  tracks: () => apiGet<{ tracks: PublicTranslationTrack[] }>("/translation/tracks"),
  /** A channel's sound, by its key (see BusListener). Speech: 24 kHz mono by default. */
  listenPath: (key: string) => `/translation/tracks/${encodeURIComponent(key)}/listen`,
};
