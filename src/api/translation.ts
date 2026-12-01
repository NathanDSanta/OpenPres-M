import { apiGet, apiPut } from "./client";
import type { PublicTranslationTrack, TranslationTrack, TranslationView } from "@/types";

/** Translation channels (the server's translation.rs). */
export const translationApi = {
  get: () => apiGet<TranslationView>("/translation"),
  replace: (tracks: TranslationTrack[]) => apiPut<TranslationView>("/translation", { tracks }),
  /** Public (phones, the viewer page): every channel and whether it can be heard now. */
  tracks: () => apiGet<{ tracks: PublicTranslationTrack[] }>("/translation/tracks"),
  /** A channel's sound, by its key (see BusListener). Speech: 24 kHz mono by default. */
  listenPath: (key: string) => `/translation/tracks/${encodeURIComponent(key)}/listen`,
};
