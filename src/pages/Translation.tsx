import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowDown, ArrowUp, BookA, Captions, Headphones, Languages, Mic, Plus, Smartphone, Sparkles, SlidersVertical, Square, Trash2, TriangleAlert } from "lucide-react";
import { audioApi, markChanged, translationApi, useLive, useLiveTexts } from "@/api";
import Select from "@/components/ui/Select";
import { Toggle } from "@/components/ui/Toggle";
import { useBuses } from "@/hooks/useBuses";
import { BusListener } from "@/lib/busListener";
import { notifyError, useDialogs } from "@/state/Dialogs";
import type { TranslationLanguage, TranslationMode, TranslationTrack, TranslationTrackStatus } from "@/types";
import "@/styles/Translation.css";

/** Where people get the phone app. */
const APP_DOWNLOAD = "https://github.com/NathanDSanta/OpenPres-T/releases/latest";

/** The part of a channel that's saved (without what the server adds about now). */
const saved = ({ id, name, language, on, mode, bus, source_bus }: TranslationTrack): TranslationTrack => ({ id, name, language, on, mode, bus, source_bus });

/** The most channels the server takes. */
const MAX_CHANNELS = 16;

/**
 * Translation: channels that phones listen to with the OpenPres Translation app. The admin
 * adds one per interpreter (two into Spanish, one into Romanian…), names it as phones show it
 * and, if they like, says its language. Manual: an interpreter speaks into a microphone on
 * this computer, which goes to a bus (the Audio page), and phones on that channel hear the
 * bus. Hybrid: the same, and the server writes what they say (live text) for phones and
 * screens. Automatic (the computer translates by itself) comes later.
 */
export default function Translation() {
  const { data: view, setData, reload } = useLive(() => translationApi.get(), [], ["translation", "audio", "config", "server"]);
  const { data: audio } = useLive(() => audioApi.get(), [], ["audio"]);
  const buses = useBuses(audio);
  const { confirm } = useDialogs();

  // Phones come and go without anyone changing anything: ask again now and then.
  const again = useRef(reload);
  again.current = reload;
  useEffect(() => {
    const id = window.setInterval(() => again.current(), 5000);
    return () => window.clearInterval(id);
  }, []);

  if (!view) return <section className="page translation-page" />;

  const replace = async (tracks: TranslationTrack[], words?: string[]) => {
    try {
      setData(await translationApi.replace(tracks.map(saved), words));
      markChanged();
    } catch (err) {
      notifyError(err);
    }
  };
  const save = (index: number, track: TranslationTrack) => replace(view.tracks.map((t, i) => (i === index ? track : t)));
  const add = () => replace([...view.tracks, { id: "", name: "", language: "", on: false, mode: "manual", bus: null, source_bus: null }]);
  const move = (index: number, by: number) => {
    const tracks = [...view.tracks];
    const [t] = tracks.splice(index, 1);
    tracks.splice(index + by, 0, t);
    void replace(tracks);
  };
  const remove = async (index: number) => {
    const track = view.tracks[index];
    const listening = track.listeners ? ` ${track.listeners === 1 ? "One phone is" : `${track.listeners} phones are`} listening: they are cut off.` : "";
    if (await confirm({ title: `Remove “${track.name}”?`, message: `Phones won't see this channel any more.${listening}`, confirmLabel: "Remove", danger: true })) {
      void replace(view.tracks.filter((_, i) => i !== index));
    }
  };

  return (
    <section className="page translation-page">
      <div className="page-scroll">
        <div className="translation-stack">
          {!view.reachable && (
            <div className="alert alert-warning translation-alert">
              <TriangleAlert size={15} />
              <span>
                Phones can't reach this server: it only accepts this computer. The admin turns on “Let managers on other computers and tablets connect”
                (Settings → Server & security).
              </span>
            </div>
          )}
          <header className="translation-intro">
            <div>
              <h1>Translation channels</h1>
              <p className="muted small">
                Phones list these channels in the OpenPres Translation app, in this order, and play the one people tap. Add one for every interpreter: two into the same
                language, one for children, any language.
              </p>
            </div>
            <button className="btn btn-primary" disabled={view.tracks.length >= MAX_CHANNELS} onClick={() => void add()} title={view.tracks.length >= MAX_CHANNELS ? `At most ${MAX_CHANNELS} channels` : undefined}>
              <Plus size={14} /> Add channel
            </button>
          </header>
          {view.tracks.length === 0 && (
            <div className="card translation-empty">
              <Languages size={20} />
              <span>No channels: phones find nothing to listen to. Add one for each interpreter.</span>
            </div>
          )}
          {view.tracks.map((track, index) => (
            <TrackCard
              key={track.id || index}
              track={track}
              languages={view.languages}
              busOptions={buses.options(track.bus ?? undefined)}
              busName={(n) => audio?.config.buses[n - 1]?.name || `Bus ${n}`}
              speechKeySet={view.speech_key_set ?? false}
              onSave={(t) => save(index, t)}
              onMove={(by) => move(index, by)}
              first={index === 0}
              last={index === view.tracks.length - 1}
              onRemove={() => void remove(index)}
            />
          ))}
          {view.tracks.some((t) => t.mode === "hybrid") && view.words && (
            <WordsCard words={view.words} onSave={(words) => void replace(view.tracks, words)} />
          )}
          <section className="card translation-phones">
            <h2 className="card-title">
              <span>
                <Smartphone size={15} /> On the phones
              </span>
            </h2>
            <p className="muted small">
              People listen with the OpenPres Translation app (Android). On the same Wi-Fi it finds this server by itself: no address, no password. They tap a
              channel and it keeps playing with the screen off.
            </p>
            <div className="page-actions">
              <button className="btn btn-small" onClick={() => window.open(APP_DOWNLOAD, "_blank")}>
                Get the app
              </button>
            </div>
          </section>
        </div>
      </div>
    </section>
  );
}

function TrackCard({
  track,
  languages,
  busOptions,
  busName,
  speechKeySet,
  onSave,
  onMove,
  first,
  last,
  onRemove,
}: {
  track: TranslationTrackStatus;
  languages: TranslationLanguage[];
  busOptions: { value: string; label: string }[];
  busName: (n: number) => string;
  speechKeySet: boolean;
  onSave: (track: TranslationTrack) => Promise<void>;
  onMove: (by: number) => void;
  first: boolean;
  last: boolean;
  onRemove: () => void;
}) {
  const navigate = useNavigate();
  const [name, setName] = useState(track.name);
  useEffect(() => setName(track.name), [track.name]);
  const set = (change: Partial<TranslationTrack>) => void onSave({ ...track, ...change });
  const language = languages.find((l) => l.code === track.language) ?? null;
  const saveName = () => {
    const clean = name.trim();
    if (clean && clean !== track.name) set({ name: clean });
    else setName(track.name);
  };
  // A channel still called after its language (or "Channel 2") takes the new one's name.
  const setLanguage = (code: string) => {
    const next = languages.find((l) => l.code === code);
    const automatic = /^Channel \d+$/.test(track.name) || track.name === language?.name;
    set({ language: code, ...(next && automatic ? { name: next.name } : {}) });
  };
  const modes: { id: TranslationMode; title: string; text: string; icon: typeof Mic; ready: boolean }[] = [
    { id: "manual", title: "Interpreter", text: "Someone translates live into a microphone on this computer.", icon: Mic, ready: true },
    { id: "hybrid", title: "Interpreter + text", text: "As Interpreter, and what they say is written for phones and screens.", icon: Captions, ready: true },
    { id: "automatic", title: "Automatic", text: "The computer translates the preacher by itself. Coming later.", icon: Sparkles, ready: false },
  ];

  let state: React.ReactNode;
  if (track.live) state = <span className="translation-state live">On · {track.listeners === 1 ? "1 phone listening" : `${track.listeners} phones listening`}</span>;
  else if (track.on && track.problem) state = <span className="translation-state problem">On, but phones hear nothing: {track.problem}</span>;
  else state = <span className="translation-state">Off</span>;

  return (
    <section className="card translation-track">
      <header className="translation-head">
        <div className="translation-title">
          <span className="translation-icon">
            <Languages size={18} />
          </span>
          <div className="translation-name">
            <input
              className="input translation-name-input"
              value={name}
              maxLength={40}
              aria-label="Channel name (what phones show)"
              title="What phones show"
              onChange={(e) => setName(e.target.value)}
              onBlur={saveName}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                if (e.key === "Escape") setName(track.name);
              }}
            />
            {state}
          </div>
        </div>
        <div className="translation-head-actions">
          <label className="toggle-inline">
            <Toggle checked={track.on} onChange={(on) => set({ on })} />
            <span>Phones can listen</span>
          </label>
          <button className="icon-btn" disabled={first} onClick={() => onMove(-1)} title="Move up (phones list it earlier)">
            <ArrowUp size={14} />
          </button>
          <button className="icon-btn" disabled={last} onClick={() => onMove(1)} title="Move down">
            <ArrowDown size={14} />
          </button>
          <button className="icon-btn danger" onClick={onRemove} title="Remove this channel">
            <Trash2 size={14} />
          </button>
        </div>
      </header>

      <div className="translation-grid">
        <div className="field">
          <label>Language</label>
          <Select
            value={track.language}
            onChange={setLanguage}
            searchable
            options={[{ value: "", label: "Another language" }, ...languages.map((l) => ({ value: l.code, label: l.name === l.english ? l.name : `${l.name} · ${l.english}` }))]}
          />
        </div>
        <div className="field">
          <label>Made by</label>
          <div className="translation-modes compact" role="radiogroup" aria-label="How the translation is made">
            {modes.map((m) => (
              <button
                key={m.id}
                role="radio"
                aria-checked={track.mode === m.id}
                className={`translation-mode${track.mode === m.id ? " chosen" : ""}`}
                disabled={!m.ready && track.mode !== m.id}
                title={m.ready ? m.text : `${m.text} Not available yet.`}
                onClick={() => set({ mode: m.id })}
              >
                <m.icon size={15} />
                <strong>{m.title}</strong>
              </button>
            ))}
          </div>
        </div>
      </div>

      {track.mode !== "automatic" ? (
        <div className="field translation-bus">
          <label>The interpreter's bus</label>
          <div className="translation-row">
            <Select
              value={track.bus === null ? null : String(track.bus)}
              options={busOptions}
              placeholder="Choose a bus"
              onChange={(v) => set({ bus: Number(v) })}
              className="translation-bus-select"
            />
            <button className="btn btn-small" onClick={() => navigate("/audio")}>
              <SlidersVertical size={13} /> Audio
            </button>
            <Monitor track={track} disabled={!track.live} />
          </div>
          <span className="muted small">
            The interpreter's microphone is the input of {track.bus ? `“${busName(track.bus)}”` : "that bus"} (Audio page). Phones hear only that bus, as speech.
          </span>
          {track.mode === "hybrid" && <LiveTextPreview track={track} speechKeySet={speechKeySet} />}
        </div>
      ) : (
        <div className="alert alert-info translation-alert">
          <Sparkles size={15} />
          <span>Automatic translation isn't available yet: phones hear nothing in this mode. Choose Interpreter to translate live.</span>
        </div>
      )}
    </section>
  );
}

/** Listen here to what the phones hear. */
function Monitor({ track, disabled }: { track: TranslationTrackStatus; disabled: boolean }) {
  const listener = useRef<BusListener | null>(null);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => listener.current?.stop(), []);
  // The track went off (or moved): the server ends the sound; stop showing it as playing.
  useEffect(() => {
    if (disabled) listener.current?.stop();
  }, [disabled]);

  const toggle = () => {
    listener.current ??= new BusListener();
    const l = listener.current;
    l.onState = (on, why) => {
      setPlaying(on);
      setError(why);
    };
    if (playing) l.stop();
    else void l.startPath(translationApi.listenPath(track.id));
  };
  return (
    <>
      <button className="btn btn-small" disabled={disabled && !playing} onClick={toggle} title="Listen here to what the phones hear">
        {playing ? <Square size={13} /> : <Headphones size={13} />} {playing ? "Stop" : "Listen"}
      </button>
      {error && <span className="error-text small">{error}</span>}
    </>
  );
}

/** What the live text says now, and why it says nothing. */
function LiveTextPreview({ track, speechKeySet }: { track: TranslationTrackStatus; speechKeySet: boolean }) {
  const texts = useLiveTexts();
  const text = texts.get(track.id);
  const running = track.text?.running ?? false;
  const problem = !speechKeySet ? "no speech recognition key: the admin adds it in Settings → General" : (track.text?.problem ?? null);
  let state: React.ReactNode;
  if (running) state = <span className="translation-state live">Writing</span>;
  else if (problem) state = <span className="translation-state problem">{problem}</span>;
  else state = <span className="translation-state">Starts when phones can listen</span>;
  const lines = text?.lines.slice(-3) ?? [];
  const current = text ? `${text.text}${text.partial}`.trim() : "";
  return (
    <div className="translation-text">
      <div className="translation-text-head">
        <Captions size={14} />
        <strong>Live text</strong>
        {state}
      </div>
      <div className="translation-text-body" aria-live="polite">
        {lines.length === 0 && !current && <span className="muted small">Nothing said yet.</span>}
        {lines.map((line, i) => (
          <p key={(text?.done ?? 0) - lines.length + i}>{line}</p>
        ))}
        {current && (
          <p className="current">
            {text?.text}
            <span className="partial">{text?.text ? text.partial : text?.partial.trimStart()}</span>
          </p>
        )}
      </div>
    </div>
  );
}

/** Names and words the live text should expect (the server adds the Bible's and church words). */
function WordsCard({ words, onSave }: { words: string[]; onSave: (words: string[]) => void }) {
  const joined = words.join("\n");
  const [value, setValue] = useState(joined);
  useEffect(() => setValue(joined), [joined]);
  const save = () => {
    const next = value
      .split("\n")
      .map((w) => w.trim())
      .filter(Boolean);
    if (next.join("\n") !== joined) onSave(next);
  };
  return (
    <section className="card translation-words">
      <h2 className="card-title">
        <span>
          <BookA size={15} /> Words to recognise
        </span>
      </h2>
      <p className="muted small">One per line: pastors, the church, places. Bible books, biblical names and church words are already included.</p>
      <textarea className="textarea" rows={5} value={value} onChange={(e) => setValue(e.target.value)} onBlur={save} placeholder={"Pastor Ionescu\nBiserica Betel"} />
    </section>
  );
}
