import { useLayoutEffect, useRef, useState } from "react";
import { useLive } from "@/api/events";
import { screensApi } from "@/api/screens";
import SceneCanvas from "@/components/canvas/SceneCanvas";
import { useScene } from "@/hooks/useScene";
import type { RenderScene } from "@/types";
import "@/styles/PresentationWindow.css";

/** The size of an element, kept up to date. */
function useBoxSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [area, setArea] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setArea({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, area] as const;
}

/** The screen's picture in its tile, as big as fits, keeping its shape. */
function Fitted({ scene, offset }: { scene: RenderScene; offset: number }) {
  const [ref, area] = useBoxSize<HTMLDivElement>();
  const scale = Math.min(area.w / scene.screen.width, area.h / scene.screen.height) || 0;
  return (
    <div ref={ref} className="monitor-fit">
      {scale > 0 && (
        <div className="presentation-window-frame" style={{ width: scene.screen.width * scale, height: scene.screen.height * scale }}>
          <SceneCanvas scene={scene} offset={offset} fit="fill" />
        </div>
      )}
    </div>
  );
}

/** Columns and rows that make the tiles biggest for n screens of about 16:9 in this area. */
function grid(n: number, width: number, height: number, label: number): { cols: number; rows: number } {
  let best = { cols: 1, rows: Math.max(1, n), size: 0 };
  for (let cols = 1; cols <= Math.max(1, n); cols++) {
    const rows = Math.ceil(n / cols);
    const tileW = width / cols;
    const tileH = height / rows;
    const size = Math.min(tileW, (tileH - label) * (16 / 9));
    if (size > best.size) best = { cols, rows, size };
  }
  return best;
}

function MonitorTile({ id, name }: { id: string; name: string }) {
  const { scene, offset } = useScene(id);
  return (
    <section className="monitor-tile">
      <div className="monitor-picture">{scene && <Fitted scene={scene} offset={offset} />}</div>
      <div className="monitor-label">{name}</div>
    </section>
  );
}

/**
 * What a monitoring screen shows: its screens' live outputs side by side, with their names,
 * laid out for the space it has (a whole window, or a dashboard widget with `small`).
 */
export default function MonitorTiles({ ids, small = false, empty }: { ids: string[]; small?: boolean; empty?: React.ReactNode }) {
  const { data: screens } = useLive(() => screensApi.list(), [], ["screens"]);
  const names = new Map((screens ?? []).map((s) => [s.id, s.name]));
  const [ref, area] = useBoxSize<HTMLDivElement>();
  const { cols, rows } = grid(ids.length, area.w, area.h, small ? 0 : 28);
  return (
    <div ref={ref} className={`monitor-grid${small ? " small" : ""}`} style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, gridTemplateRows: `repeat(${rows}, 1fr)` }}>
      {ids.map((id) => (
        <MonitorTile key={id} id={id} name={names.get(id) ?? "Screen"} />
      ))}
      {ids.length === 0 && empty}
    </div>
  );
}
