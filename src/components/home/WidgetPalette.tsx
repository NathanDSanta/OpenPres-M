import { useMemo, useState } from "react";
import { Plus, Search } from "lucide-react";
import Modal from "@/components/ui/Modal";
import { GAP, HEADLESS_BELOW, bodySize, spanPx } from "./grid";
import type { WidgetDef } from "./widgets";

/** The kinds of widgets, in the order the list shows them. */
const GROUPS: [string, string[]][] = [
  ["Songs & presenting", ["presenter", "slides", "library", "playlist", "clear"]],
  ["Bible", ["bible"]],
  ["Screens", ["preview", "backgrounds", "screen-presets"]],
  ["Media & props", ["media", "media-playlist", "props"]],
  ["Stream & cameras", ["stream", "video-input"]],
  ["Audio", ["bus"]],
  ["Tools", ["macros", "timers", "clock", "dashboards"]],
];

/** The widgets by kind (in that order); any not listed above go last, under "Other". */
function grouped(defs: WidgetDef[]): [string, WidgetDef[]][] {
  const known = new Set(GROUPS.flatMap(([, types]) => types));
  const groups: [string, WidgetDef[]][] = GROUPS.map(([name, types]) => [name, types.flatMap((t) => defs.filter((d) => d.type === t))]);
  groups.push(["Other", defs.filter((d) => !known.has(d.type))]);
  return groups.filter(([, list]) => list.length > 0);
}

/** Room for the preview in the dialog. */
const PREVIEW_W = 470;
const PREVIEW_H = 400;

/**
 * "Add a widget": the widgets on the left, the chosen one on the right as it will look on this
 * dashboard (live, at its starting size), then Add. A double-click adds straight away.
 */
export default function WidgetPalette({ defs, cell, onAdd, onClose }: { defs: WidgetDef[]; cell: { w: number; h: number }; onAdd: (type: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const match = (d: WidgetDef) => !q || d.title.toLowerCase().includes(q) || d.description.toLowerCase().includes(q);
    return grouped(defs)
      .map(([name, list]): [string, WidgetDef[]] => [name, name.toLowerCase().includes(q) ? list : list.filter(match)])
      .filter(([, list]) => list.length > 0);
  }, [defs, query]);
  const shown = groups.flatMap(([, list]) => list);
  const [chosen, setChosen] = useState(shown[0]?.type ?? "");
  const def = shown.find((d) => d.type === chosen) ?? shown[0];
  return (
    <Modal
      wide
      title="Add a widget"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={!def} onClick={() => def && onAdd(def.type)}>
            <Plus size={14} /> Add {def?.title ?? ""}
          </button>
        </>
      }
    >
      <div className="home-palette">
        <div className="home-palette-side">
          <label className="wg-search home-palette-search">
            <Search size={13} />
            <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && def && onAdd(def.type)} placeholder="Search widgets" />
          </label>
          <div className="home-palette-list" role="listbox" aria-label="Widgets">
            {groups.map(([name, list]) => (
              <div key={name} className="home-palette-group" role="group" aria-label={name}>
                <h4>{name}</h4>
                {list.map((d) => (
                  <button
                    key={d.type}
                    role="option"
                    aria-selected={d.type === def?.type}
                    className={`home-palette-item${d.type === def?.type ? " chosen" : ""}`}
                    onClick={() => setChosen(d.type)}
                    onDoubleClick={() => onAdd(d.type)}
                    title={`${d.description}. Double-click to add it.`}
                  >
                    <d.icon size={16} />
                    <span>
                      <strong>{d.title}</strong>
                      <small>{d.description}</small>
                    </span>
                    <em>
                      {d.size[0]}×{d.size[1]}
                    </em>
                  </button>
                ))}
              </div>
            ))}
            {groups.length === 0 && <p className="muted small">No widget matches.</p>}
          </div>
        </div>
        {def && <WidgetPreview def={def} cell={cell} />}
      </div>
    </Modal>
  );
}

/** The widget as it will look: its starting size on this dashboard's squares, scaled to fit. */
function WidgetPreview({ def, cell }: { def: WidgetDef; cell: { w: number; h: number } }) {
  const [w, h] = def.size;
  const width = spanPx(w, cell.w);
  const height = spanPx(h, cell.h);
  // True size, a little bigger for small widgets, smaller for big ones.
  const scale = Math.min(1.5, PREVIEW_W / width, PREVIEW_H / height);
  const Icon = def.icon;
  const head = !def.bare && height >= HEADLESS_BELOW;
  return (
    <div className="home-palette-preview">
      <div className="home-palette-stage" style={{ height: PREVIEW_H + 2 * GAP }}>
        <div style={{ width: width * scale, height: height * scale }}>
          <article
            key={def.type}
            className={`home-widget home-palette-widget${def.bare ? " bare" : ""}${head ? "" : " headless"}`}
            style={{ width, height, transform: `scale(${scale})`, transformOrigin: "top left" }}
            aria-hidden
          >
            {head && (
              <header className="home-widget-head">
                <Icon size={13} />
                <span>{def.title}</span>
              </header>
            )}
            <div className="home-widget-body">{def.render({ config: {}, setConfig: () => undefined, w, h, cell: cell.w, ...bodySize(width, height, head, def.bare) })}</div>
            <div className="home-widget-shield" />
          </article>
        </div>
      </div>
      <p className="home-palette-about">
        <strong>{def.title}</strong> · {w}×{h} squares to start, resizable. {def.description}.
      </p>
    </div>
  );
}
