import { libraryApi, markChanged, playlistApi } from "@/api";
import type { DesignRef, Presentation } from "@/types";

/** A new song with only its title, for its lyrics to be typed in Edit text. */
export async function newSong(libraryId: string, title: string, playlistId?: string): Promise<Presentation> {
  const song = await libraryApi.createPresentation(libraryId, { metadata: { title }, groups: [] });
  if (playlistId) await addToPlaylist(playlistId, song.id);
  markChanged();
  return song;
}

/** Rewrites a presentation's metadata (layer, theme, design). */
export async function updateMetadata(id: string, change: (metadata: Record<string, string>) => void): Promise<Presentation> {
  const p = await libraryApi.getPresentation(id);
  const metadata = { ...p.metadata };
  change(metadata);
  const saved = await libraryApi.replacePresentation(p.id, { nameid: p.nameid, metadata, groups: p.groups });
  markChanged();
  return saved;
}

/** A new title (the name shown everywhere; the file keeps its name). */
export const renamePresentation = (id: string, title: string) =>
  updateMetadata(id, (m) => {
    m.title = title.trim();
  });

export const setPresentationLayer = (id: string, layer: "slides" | "announcements") =>
  updateMetadata(id, (m) => {
    m.layer = layer;
  });

/** One design for every slide (per-group designs are removed); null = default look. */
export const setPresentationDesign = (id: string, ref: DesignRef | null) =>
  updateMetadata(id, (m) => {
    for (const key of Object.keys(m)) if (key.startsWith("design@")) delete m[key];
    if (ref) {
      m.theme = ref.theme_id;
      m.design = ref.design_id;
    } else {
      delete m.theme;
      delete m.design;
    }
  });

/** Adds a song to a playlist, at the end or before the song now at `at`. */
export async function addToPlaylist(playlistId: string, presentationId: string, at?: number) {
  const playlist = await playlistApi.get(playlistId);
  const ids = [...playlist.presentation_ids];
  ids.splice(at ?? ids.length, 0, presentationId);
  await playlistApi.update(playlistId, { name: playlist.name, presentation_ids: ids });
  markChanged();
  return playlist;
}

/** Moves the song at `from` to stand before the one now at `to` (the length: to the end). */
export async function moveInPlaylist(playlistId: string, from: number, to: number) {
  if (to === from || to === from + 1) return;
  const playlist = await playlistApi.get(playlistId);
  const ids = [...playlist.presentation_ids];
  const [moved] = ids.splice(from, 1);
  ids.splice(to > from ? to - 1 : to, 0, moved);
  await playlistApi.update(playlistId, { name: playlist.name, presentation_ids: ids });
  markChanged();
}

/** Takes the song at `at` out of a playlist (its sung mark too, unless it's there again). */
export async function removeFromPlaylist(playlistId: string, at: number) {
  const playlist = await playlistApi.get(playlistId);
  const ids = playlist.presentation_ids.filter((_, i) => i !== at);
  const sung = playlist.sung?.filter((id) => ids.includes(id));
  await playlistApi.update(playlistId, { name: playlist.name, presentation_ids: ids, ...(sung ? { sung } : {}) });
  markChanged();
}

/** Ticks or unticks a song as sung; no id clears every mark. */
export async function setSung(playlistId: string, presentationId?: string, sung = true) {
  const playlist = await playlistApi.get(playlistId);
  const marks = (playlist.sung ?? []).filter((id) => id !== presentationId);
  if (presentationId && sung) marks.push(presentationId);
  await playlistApi.update(playlistId, { name: playlist.name, presentation_ids: playlist.presentation_ids, sung: presentationId ? marks : [] });
  markChanged();
}

export async function moveToLibrary(presentationId: string, libraryId: string) {
  await libraryApi.movePresentation(presentationId, libraryId);
  markChanged();
}
