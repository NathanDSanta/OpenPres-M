import { useState } from "react";
import { BookOpen, FileUp, Layers, ListPlus, Play, Radio, Shuffle, Tag, type LucideIcon } from "lucide-react";
import { useManager } from "@/state/Manager";
import { can, type Area } from "@/lib/manager";
import "@/styles/Help.css";

const pictures = import.meta.glob<string>("../assets/help/*.webp", { eager: true, import: "default" });
const picture = (name: string) => pictures[`../assets/help/${name}.webp`];

interface Topic {
  id: string;
  title: string;
  icon: LucideIcon;
  /** Shown only in modes that have this. */
  area: Area;
  /** Each picture with what to do, following its numbers. */
  steps: { picture: string; text: string }[];
  tip?: string;
}

const TOPICS: Topic[] = [
  {
    id: "import",
    title: "Import a song",
    icon: FileUp,
    area: "stage",
    steps: [
      { picture: "import-1", text: "Click Import at the top." },
      { picture: "import-2", text: "Choose files (Word, PDF, PowerPoint or text), or paste lyrics you copied." },
      { picture: "import-3", text: "Check the slides, choose the library and click Import." },
    ],
    tip: "Numbers like 1. and 2. make the verses, and R. the chorus.",
  },
  {
    id: "present",
    title: "Present a song",
    icon: Play,
    area: "stage",
    steps: [{ picture: "present-1", text: "On the Songs page, click the song, then double-click the slide to show." }],
    tip: "Ctrl+K finds any song from anywhere: type part of its title and press Enter.",
  },
  {
    id: "service",
    title: "During the service",
    icon: Layers,
    area: "stage",
    steps: [{ picture: "dashboard-1", text: "On the Dashboard, double-click a song, move on with the next button (or the → key), and clear the screen when it ends." }],
  },
  {
    id: "arrangement",
    title: "Present another arrangement",
    icon: Shuffle,
    area: "stage",
    steps: [
      { picture: "arrangement-1", text: "Open the arrangements of the song and pick one." },
      { picture: "arrangement-2", text: "Double-click a slide: the song goes on in that order." },
    ],
    tip: "★ marks the arrangement used when you just double-click the song; the star button next to the list makes the chosen one its default.",
  },
  {
    id: "group",
    title: "Change a slide's group",
    icon: Tag,
    area: "stage",
    steps: [{ picture: "group-1", text: "Click the group under the slide, then pick the new group." }],
  },
  {
    id: "playlist",
    title: "Add a song to a playlist",
    icon: ListPlus,
    area: "stage",
    steps: [{ picture: "playlist-1", text: "Right-click the song, open Add to playlist and pick the playlist." }],
    tip: "On the Dashboard you can also drag a song onto the playlist.",
  },
  {
    id: "bible",
    title: "Show a Bible verse",
    icon: BookOpen,
    area: "stage",
    steps: [{ picture: "bible-1", text: "Type the reference (like John 3:16) and press Enter, then click Show." }],
  },
  {
    id: "stream",
    title: "Start the stream",
    icon: Radio,
    area: "stream",
    steps: [
      { picture: "stream-1", text: "On the Stream page, choose the screen to stream and paste the stream key (only the first time)." },
      { picture: "stream-2", text: "Click Go live." },
    ],
    tip: "Go live is also at the top of every page.",
  },
];

export default function Help() {
  const { mode } = useManager();
  const topics = TOPICS.filter((t) => can(mode, t.area));
  const [open, setOpen] = useState(topics[0]?.id);
  const topic = topics.find((t) => t.id === open) ?? topics[0];
  return (
    <section className="help-page">
      <nav className="panel help-topics" aria-label="Help topics">
        {topics.map(({ id, title, icon: Icon }) => (
          <button key={id} className={`help-topic${id === topic?.id ? " active" : ""}`} onClick={() => setOpen(id)}>
            <Icon size={16} /> {title}
          </button>
        ))}
      </nav>
      {topic && (
        <article className="panel help-content">
          <h2>{topic.title}</h2>
          {topic.steps.map((step) => (
            <figure key={step.picture} className="help-step">
              <figcaption>{step.text}</figcaption>
              <img src={picture(step.picture)} alt={step.text} loading="lazy" />
            </figure>
          ))}
          {topic.tip && <p className="help-tip">{topic.tip}</p>}
        </article>
      )}
    </section>
  );
}
