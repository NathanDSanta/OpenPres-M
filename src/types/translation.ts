/** A language a channel can be in (the server's list). */
export interface TranslationLanguage {
  /** ISO 639-1: "es". */
  code: string;
  /** In the language itself, as phones show it: "Español". */
  name: string;
  /** In English: "Spanish". */
  english: string;
}

/**
 * Manual: an interpreter speaks into a microphone that goes to `bus`. Automatic: the
 * computer translates `source_bus` by itself (speech recognition, translation, a voice; not
 * available yet).
 */
export type TranslationMode = "manual" | "automatic";

/**
 * A translation channel: what phones list and listen to. The admin adds as many as needed
 * (up to 16): two interpreters into one language, a channel for children…
 */
export interface TranslationTrack {
  /** The key phones listen with. Empty for a new channel: the server gives it one. */
  id: string;
  /** What phones show ("Español", "English (2)"). */
  name: string;
  /** A language code from the server's list, or "" (another language). */
  language: string;
  /** Phones can listen while it's on. */
  on: boolean;
  mode: TranslationMode;
  /** Manual: the interpreter's bus (1-16). */
  bus: number | null;
  /** Automatic: the bus to translate. */
  source_bus: number | null;
}

/** A track as the server reports it, with what it does now. */
export interface TranslationTrackStatus extends TranslationTrack {
  /** Phones hear it now. */
  live: boolean;
  /** Why phones hear nothing although it's on. */
  problem: string | null;
  /** Phones (and browsers) listening now. */
  listeners: number;
  /** Phones get captions too (the automatic mode, later). */
  captions: boolean;
}

export interface TranslationView {
  languages: TranslationLanguage[];
  tracks: TranslationTrackStatus[];
  /** Phones can reach the server (it accepts other devices). */
  reachable: boolean;
}

/** What phones (and the viewer page) see: `/translation/tracks`. */
export interface PublicTranslationTrack {
  /** The key to listen with (older servers: none, `language` is the key). */
  id?: string;
  /** The key too, for apps that listened by language. */
  language: string;
  /** The channel's language code ("" for another language). */
  lang?: string;
  name: string;
  live: boolean;
  captions: boolean;
}
