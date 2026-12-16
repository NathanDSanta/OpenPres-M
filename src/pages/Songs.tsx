import "@/styles/Songs.css";
import { markChanged, presenterApi } from "@/api";
import { useSongs } from "@/hooks/useSongs";
import SourceSelector from "@/components/songs/SourceSelector";
import PresentationList from "@/components/songs/PresentationList";
import PresentationPreview from "@/components/songs/PresentationPreview";
import { notifyError, useDialogs } from "@/state/Dialogs";
import { useNavigate } from "react-router-dom";
import { useApp } from "@/state/AppContext";
import { newSong } from "@/lib/presentations";

export default function Songs() {
  const songs = useSongs();
  const { prompt } = useDialogs();
  const { setReflowSelection } = useApp();
  const navigate = useNavigate();

  // Goes into the library listed, else the selected song's library, else the first one.
  const makeSong = async () => {
    const source = songs.source;
    const selected = songs.presentations.find((p) => p.id === songs.selectedId);
    const libraryId = source?.type === "library" ? source.id : (selected?.library_id ?? songs.libraries[0]?.id);
    if (!libraryId) return notifyError(new Error("Make a library first."));
    const library = songs.libraries.find((l) => l.id === libraryId)?.name;
    const title = (await prompt({ title: library ? `New song in ${library}` : "New song", label: "Title", confirmLabel: "Create" }))?.trim();
    if (!title) return;
    try {
      const song = await newSong(libraryId, title, source?.type === "playlist" ? source.id : undefined);
      songs.setSelectedId(song.id);
      setReflowSelection(song.id);
      navigate("/reflow");
    } catch (err) {
      notifyError(err);
    }
  };
  return (
    <section className="songs-page">
      {songs.error && (
        <div className="alert alert-error" role="alert">
          {songs.error}
        </div>
      )}
      <div className="songs-workspace">
        <SourceSelector libraries={songs.libraries} playlists={songs.playlists} selectedSource={songs.source} loading={songs.loadingSources} onSelect={songs.selectSource} />
        <PresentationList
          presentations={songs.presentations}
          selectedId={songs.selectedId}
          loading={songs.loadingList}
          hasSource={songs.source !== null}
          query={songs.query}
          showLibrary={songs.source?.type === "all" || songs.source?.type === "playlist"}
          libraryId={songs.source?.type === "library" ? songs.source.id : null}
          onQueryChange={songs.setQuery}
          onSelect={songs.setSelectedId}
          playlist={songs.playlist}
          onPresent={(id) => void presenterApi.load({ presentation_id: id, index: 0, playlist_id: songs.playlist?.playlist.id }).then(markChanged).catch(notifyError)}
          onNew={() => void makeSong()}
        />
        <PresentationPreview presentation={songs.presentation} selectedId={songs.selectedId} loading={songs.loadingPreview} />
      </div>
    </section>
  );
}
