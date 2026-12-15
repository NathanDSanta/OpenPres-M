import { useState } from "react";
import { BookOpen, FileUp, Keyboard, Layers, LayoutGrid, ListPlus, Play, Radio, ShieldCheck, Shuffle, Tag, Wallpaper, type LucideIcon } from "lucide-react";
import { useManager } from "@/state/Manager";
import { can, type Area } from "@/lib/manager";
import "@/styles/Help.css";

const pictures = import.meta.glob<string>("../assets/help/*.webp", { eager: true, import: "default" });
const picture = (name: string) => pictures[`../assets/help/${name}.webp`];

interface Topic {
  id: string;
  title: string;
  icon: LucideIcon;
  /** Shown only in modes that have this; every mode when not given. */
  area?: Area;
  /** One or two sentences on what this is for. */
  intro: string;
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
    intro: "Songs come from Word, PDF, PowerPoint or text files, or from lyrics you copied. Each verse and chorus becomes its own group of slides.",
    steps: [
      { picture: "import-1", text: "Click Import at the top (1)." },
      { picture: "import-2", text: "Choose files, one or many (2), or take the lyrics you copied." },
      { picture: "import-3", text: "Check that the slides look right (3), choose the library they go into (4) and click Import (5)." },
    ],
    tip: "Numbers like 1. and 2. make the verses, and R. the chorus. Songs that don't follow this can be fixed afterwards in Edit text.",
  },
  {
    id: "present",
    title: "Present a song",
    icon: Play,
    area: "stage",
    intro: "Presenting puts a slide on the screens. The red outline shows what is on screen now.",
    steps: [{ picture: "present-1", text: "On the Songs page, click the song (1), then double-click the slide you want on the screens (2)." }],
    tip: "Ctrl+K finds any song from any page: type part of its title and press Enter to present it.",
  },
  {
    id: "service",
    title: "During the service",
    icon: Layers,
    area: "stage",
    intro: "The Dashboard has what you need while the service runs, all on one page.",
    steps: [{ picture: "dashboard-1", text: "Double-click a song in the library or the playlist (1), move on with the next button or the → key (2), and clear the screen when it ends (3)." }],
    tip: "Songs presented from the playlist get a tick, so everyone sees what has already been sung.",
  },
  {
    id: "arrangement",
    title: "Present another arrangement",
    icon: Shuffle,
    area: "stage",
    intro: "An arrangement is the order the groups are sung in, for example with the chorus after every verse. A song can have several.",
    steps: [
      { picture: "arrangement-1", text: "Open the song's arrangements (1) and pick one (2)." },
      { picture: "arrangement-2", text: "Double-click a slide (3): the song is presented in that order." },
    ],
    tip: "★ marks the arrangement used when you just double-click the song. To make another one the default, pick it and click the star button next to the list.",
  },
  {
    id: "group",
    title: "Change a slide's group",
    icon: Tag,
    area: "stage",
    intro: "Every slide belongs to a group (Verse 1, Chorus…). Groups give the slides their colour and are what arrangements are made of.",
    steps: [{ picture: "group-1", text: "Click the group under the slide (1), then pick the new group (2). Join previous group adds the slide to the group before it." }],
  },
  {
    id: "playlist",
    title: "Add a song to a playlist",
    icon: ListPlus,
    area: "stage",
    intro: "A playlist is the list of songs for one service, in the order they will be sung.",
    steps: [{ picture: "playlist-1", text: "Right-click the song (1), open Add to playlist (2) and pick the playlist (3)." }],
    tip: "On the Dashboard you can also drag a song onto the playlist, and drag the songs in it to change their order.",
  },
  {
    id: "bible",
    title: "Show a Bible verse",
    icon: BookOpen,
    area: "stage",
    intro: "Type a reference to jump to it, or words to find the verses that have them.",
    steps: [{ picture: "bible-1", text: "Type the reference, like John 3:16, and press Enter (1). Click another verse to pick it instead, then click Show (2)." }],
    tip: "Ctrl+B opens the Bible search from any page.",
  },
  {
    id: "backgrounds",
    title: "Change the background",
    icon: Wallpaper,
    area: "stage",
    intro: "The Backgrounds widget on the Dashboard changes what is behind the text, on one screen or on all of them.",
    steps: [{ picture: "backgrounds-1", text: "Choose All screens or one screen (1), then tap a picture (2). A video, a whole folder or a colour works the same way." }],
    tip: "No Backgrounds widget on your Dashboard? Add it, as in Arrange the dashboard.",
  },
  {
    id: "stream",
    title: "Start the stream",
    icon: Radio,
    area: "stream",
    intro: "The stream sends one of the screens, with sound from an audio bus, to YouTube.",
    steps: [
      { picture: "stream-1", text: "On the Stream page, choose the screen to stream (1) and paste the stream key from YouTube Studio (2). This is only needed the first time." },
      { picture: "stream-2", text: "Click Go live (3). Click it again to stop." },
    ],
    tip: "Go live is also at the top of every page.",
  },
  {
    id: "dashboard",
    title: "Arrange the dashboard",
    icon: LayoutGrid,
    intro: "The Dashboard is made of widgets: songs, the playlist, the preview, audio, timers and more. Each computer keeps its own layout.",
    steps: [
      { picture: "widgets-1", text: "Click Edit layout (1), then Add widget (2)." },
      { picture: "widgets-2", text: "Pick a widget (3): the right side shows how it will look. Click Add (4)." },
      { picture: "widgets-3", text: "Drag a widget by its title to move it (5) and by its corner to resize it (6). Some have settings (7), like which buses the Audio bus widget shows. Click Done (8) when it looks right." },
    ],
    tip: "The + at the top left of Edit layout adds another dashboard, for example one for rehearsals; the arrows next to it switch between them.",
  },
  {
    id: "shortcuts",
    title: "Keyboard shortcuts",
    icon: Keyboard,
    intro: "Almost everything can have a shortcut. Shortcuts you set here are for this computer and this mode.",
    steps: [{ picture: "shortcuts-1", text: "In Settings → Keyboard shortcuts, click + next to a command (1) and press the keys you want. The new shortcut appears beside it (2); × removes it." }],
    tip: "Find a command or key searches the list. Shared ones goes back to the shortcuts the admin set for everyone.",
  },
  {
    id: "security",
    title: "Passwords and other devices",
    icon: ShieldCheck,
    area: "general",
    intro: "Only the admin sees these, in Settings → Server & security.",
    steps: [
      { picture: "security-1", text: "The operator password (1) opens Livestream, Stage and Jack of all trades; the admin password (2) opens Admin. Changing the operator password logs every device out." },
      { picture: "security-2", text: "To use phones, tablets or other computers, turn on access (3), then open one of these addresses in their browser (4). Phones and tablets get the touch interface." },
    ],
  },
];

export default function Help() {
  const { mode } = useManager();
  const topics = TOPICS.filter((t) => !t.area || can(mode, t.area));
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
          <p className="help-intro">{topic.intro}</p>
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
