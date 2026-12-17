import type { ReactNode } from "react";
import { FolderOpen, Monitor, Palette, Square } from "lucide-react";
import { useWidgetMenu } from "./widgetMenu";
import { mediaApi, screensApi, useLive } from "@/api";
import { SHOW_TOPICS } from "@/api/events";
import Select from "@/components/ui/Select";
import { Thumb, setScreenBackground } from "@/pages/Media";
import { notifyError } from "@/state/Dialogs";
import type { ScreenBackground, ScreenView } from "@/types";
import type { WidgetProps } from "./widgets";

const COLORS = ["#000000", "#FFFFFF"];

const same = (a: ScreenBackground, b: ScreenBackground) =>
  a.type === b.type && (a.type === "color" ? a.color.toUpperCase() === (b as typeof a).color.toUpperCase() : a.type === "media" ? a.media_id === (b as typeof a).media_id : a.folder_id === (b as typeof a).folder_id);

function ScreenSelect({ list, value, onChange }: { list: ScreenView[]; value?: string; onChange: (id: string) => void }) {
  return <Select small value={value ?? "all"} options={[{ value: "all", label: "All screens" }, ...list.map((s) => ({ value: s.id, label: s.name }))]} onChange={onChange} />;
}

/** Which screen, and which folder (both also in the widget when there's room). */
export function BackgroundsSettings({ config, setConfig }: WidgetProps) {
  const { data: screens } = useLive(() => screensApi.list(), [], ["screens"]);
  const { data: folders } = useLive(() => mediaApi.playlists(), [], SHOW_TOPICS);
  const list = (screens ?? []).filter((s) => s.kind !== "monitor");
  const visual = (folders ?? []).filter((f) => f.kind !== "audio");
  return (
    <>
      <div className="field">
        <label>Screen</label>
        <ScreenSelect list={list} value={list.some((s) => s.id === config.screen) ? String(config.screen) : undefined} onChange={(screen) => setConfig({ screen })} />
      </div>
      {visual.length > 1 && (
        <div className="field">
          <label>Folder</label>
          <Select value={visual.find((f) => f.id === config.folder)?.id ?? visual[0].id} options={visual.map((f) => ({ value: f.id, label: f.name }))} onChange={(folder) => setConfig({ folder })} />
        </div>
      )}
    </>
  );
}

/** The default background of one screen or of all of them: tap a colour, a picture, a video or a whole folder. */
export default function BackgroundsWidget({ config, setConfig, width, height }: WidgetProps) {
  const { data: screens } = useLive(() => screensApi.list(), [], ["screens"]);
  const { data: folders } = useLive(() => mediaApi.playlists(), [], SHOW_TOPICS);
  const { data: items } = useLive(() => mediaApi.list(), [], SHOW_TOPICS);
  const list = (screens ?? []).filter((s) => s.kind !== "monitor");
  const visual = (folders ?? []).filter((f) => f.kind !== "audio");
  const screenOf = list.find((s) => s.id === config.screen);
  const shownFolder = visual.find((f) => f.id === config.folder) ?? visual[0];
  useWidgetMenu(() => {
    const targets = screenOf ? [screenOf] : list;
    const set = (bg: ScreenBackground) => void Promise.all(targets.map((s) => setScreenBackground(s, bg))).catch(notifyError);
    return [
      ...COLORS.map((color) => ({ key: color, label: color === "#000000" ? "Black background" : "White background", icon: <Square size={13} fill={color} />, disabled: !targets.length, onSelect: () => set({ type: "color", color }) })),
      ...(list.length > 1
        ? [{ key: "bg-screen", label: "Change it on", icon: <Monitor size={13} />, children: [{ id: "all", name: "All screens" }, ...list].map((s) => ({ key: s.id, label: s.name, checked: (screenOf?.id ?? "all") === s.id, onSelect: () => setConfig({ screen: s.id }) })) }]
        : []),
      ...(visual.length > 1
        ? [{ key: "bg-folder", label: "Show folder", icon: <FolderOpen size={13} />, children: visual.map((f) => ({ key: f.id, label: f.name, checked: f.id === shownFolder?.id, onSelect: () => setConfig({ folder: f.id }) })) }]
        : []),
    ];
  });
  if (screens && !list.length) return <div className="wg-empty muted small">Add screens in Screens.</div>;
  const target = list.find((s) => s.id === config.screen);
  const targets = target ? [target] : list;
  const folder = visual.find((f) => f.id === config.folder) ?? visual[0];
  const byId = new Map((items ?? []).map((m) => [m.id, m]));
  // The fit and seconds stay as the screen has them.
  const current = targets[0]?.background;
  const fit = current && current.type !== "color" ? current.fit : "cover";
  const seconds = current?.type === "folder" ? current.seconds : 10;
  const on = (bg: ScreenBackground) => targets.length > 0 && targets.every((s) => same(s.background, bg));
  const set = (bg: ScreenBackground) => void Promise.all(targets.map((s) => setScreenBackground(s, bg))).catch(notifyError);
  const tile = (bg: ScreenBackground, title: string, content: ReactNode, key = title) => (
    <button key={key} className={`wg-bg-tile${on(bg) ? " on" : ""}`} title={title} onClick={() => set(bg)}>
      {content}
    </button>
  );
  // Narrow: the screen is chosen in the settings. Short: the folder's pictures in a row.
  const narrow = width < 200;
  const short = height < 130;
  return (
    <div className={`wg-column wg-bg${short ? " short" : ""}`}>
      <div className="wg-bg-bar">
        {!narrow && <ScreenSelect list={list} value={target?.id} onChange={(screen) => setConfig({ screen })} />}
        {COLORS.map((color) => tile({ type: "color", color }, color === "#000000" ? "Black" : "White", <span className="wg-bg-swatch" style={{ background: color }} />))}
        {(() => {
          const custom = current?.type === "color" && !COLORS.includes(current.color.toUpperCase()) && on(current) ? current.color : null;
          return (
            <label className={`wg-bg-tile wg-bg-color${custom ? " on" : ""}`} title="Another colour" style={custom ? { background: custom } : undefined}>
              {!custom && <Palette size={14} />}
              <input type="color" value={custom?.slice(0, 7) ?? "#000000"} onChange={(e) => set({ type: "color", color: e.target.value.toUpperCase() })} />
            </label>
          );
        })()}
      </div>
      {visual.length > 1 && !short && (
        <Select small value={folder?.id} options={visual.map((f) => ({ value: f.id, label: f.name, hint: `${f.items.length}` }))} onChange={(id) => setConfig({ folder: id })} />
      )}
      {folder ? (
        <div className="wg-bg-grid">
          {tile(
            { type: "folder", folder_id: folder.id, fit, seconds },
            folder.kind === "video" ? `The whole folder: its videos one after another` : `The whole folder: its pictures in turn`,
            <span className="wg-bg-folder">
              <FolderOpen size={18} />
              <span>{folder.name}</span>
            </span>,
            `folder-${folder.id}`,
          )}
          {folder.items.map((id) => {
            const item = byId.get(id);
            return item && item.kind !== "audio" ? tile({ type: "media", media_id: id, fit }, item.name, <Thumb item={item} />, id) : null;
          })}
        </div>
      ) : (
        <div className="wg-empty muted small">Import pictures or videos in Media.</div>
      )}
    </div>
  );
}
