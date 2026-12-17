import { useEffect, useRef, useState, type ReactNode } from "react";
import { VolumeX } from "lucide-react";
import { Meter } from "@/components/ui/audio";
import { useMeters } from "@/hooks/useMeters";
import { formatDb } from "@/lib/format";
import { channelLabel, deviceName, inputLabel, isAppOutput, isMedia, outputLabel, readBus, routeIcon } from "@/lib/buses";
import type { AudioDevice, AudioView, BusInput, BusOutput } from "@/types";
import "./BusStrip.css";
import "./BusGraph.css";

const NODE_H = 52;
const GAP = 14;
const NODE_W = 220;
const BUS_W = 190;

/** An input or output in the graph: one device channel (or pair), media or an app destination. */
interface End {
  key: string;
  title: string;
  sub: string;
  icon: ReturnType<typeof routeIcon>;
  app: boolean;
  /** The buses it's linked to, with the link's level and where it sits in the bus. */
  links: { bus: number; db: number; index: number }[];
}

const loud = (l?: [number, number]) => !!l && Math.max(l[0], l[1]) > 0.003;

/** Ends of one side, one node per device channel(s) or app destination, linked to every bus that uses it. */
function ends(side: "input" | "output", buses: number[], view: AudioView, devices: AudioDevice[] | null | undefined): End[] {
  const out = new Map<string, End>();
  for (const n of buses) {
    const bus = readBus(view.config.buses[n - 1]);
    const items: (BusInput | BusOutput)[] = side === "input" ? bus.inputs : bus.outputs;
    items.forEach((item, index) => {
      const app = side === "input" ? isMedia(item as BusInput) : isAppOutput(item as BusOutput);
      const key = app ? `${side}:${side === "input" ? "media" : (item as BusOutput).kind}` : `${side}:${item.device_id}:${item.channels.join(",")}`;
      const db = side === "input" ? (item as BusInput).gain_db : (item as BusOutput).volume_db;
      const end = out.get(key);
      if (end) {
        end.links.push({ bus: n, db, index });
        return;
      }
      const title = side === "input" ? inputLabel(item as BusInput, devices, view) : outputLabel(item as BusOutput, devices, view);
      const device = deviceName(devices, item.device_id, view);
      const sub = app ? "" : side === "input" && (item as BusInput).name?.trim() ? `${device} · ${channelLabel(item.channels)}` : channelLabel(item.channels) ? `Channel ${channelLabel(item.channels)}` : "";
      out.set(key, { key, title, sub, icon: routeIcon(item, side), app, links: [{ bus: n, db, index }] });
    });
  }
  // Devices first, then the app's own.
  return [...out.values()].sort((a, b) => Number(a.app) - Number(b.app));
}

/** The column positions for `count` nodes centred in `height`. */
const column = (count: number, height: number) => {
  const total = count * NODE_H + Math.max(0, count - 1) * GAP;
  const top = (height - total) / 2;
  return (i: number) => top + i * (NODE_H + GAP) + NODE_H / 2;
};

/** A dashed curve from (x1, y1) to (x2, y2), bending horizontally like the graph's links. */
const curve = (x1: number, y1: number, x2: number, y2: number) => {
  const dx = Math.max(40, (x2 - x1) * 0.5);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
};

/**
 * The buses as a graph: inputs on the left, the buses in the middle, the outputs on the right
 * (devices, media, the stream, the recording, the phones). A link moves while sound goes
 * through it. Clicking a node opens its bus' settings.
 */
export function BusGraph({ view, devices, buses, onOpen }: { view: AudioView; devices?: AudioDevice[] | null; buses: number[]; onOpen: (bus: number) => void }) {
  const meters = useMeters();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1000);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const inputs = ends("input", buses, view, devices);
  const outputs = ends("output", buses, view, devices);
  const rows = Math.max(inputs.length, outputs.length, buses.length, 1);
  const height = rows * NODE_H + (rows - 1) * GAP + 48;
  const inY = column(inputs.length, height);
  const busY = column(buses.length, height);
  const outY = column(outputs.length, height);
  const pad = 16;
  const inX = pad;
  const outX = Math.max(width - pad - NODE_W, inX + NODE_W + BUS_W + 160);
  const busX = (inX + NODE_W + outX) / 2 - BUS_W / 2;
  const busRow = (n: number) => buses.indexOf(n);
  const muted = (n: number) => !!view.config.buses[n - 1]?.muted;

  const links: ReactNode[] = [];
  const chips: ReactNode[] = [];
  const link = (key: string, x1: number, y1: number, x2: number, y2: number, db: number, flowing: boolean, off: boolean, chipAtEnd: boolean) => {
    links.push(<path key={key} d={curve(x1, y1, x2, y2)} className={`bus-graph-link${flowing && !off ? " flowing" : ""}${off ? " off" : ""}`} />);
    // The link's level, near the device or destination it belongs to.
    // Halfway, where links that meet at one node are still apart.
    const t = chipAtEnd ? 0.55 : 0.45;
    const dx = Math.max(40, (x2 - x1) * 0.5);
    const u = 1 - t;
    const x = u * u * u * x1 + 3 * u * u * t * (x1 + dx) + 3 * u * t * t * (x2 - dx) + t * t * t * x2;
    const y = y1 + (y2 - y1) * (3 * t * t - 2 * t * t * t);
    chips.push(
      <span key={`${key}-chip`} className={`bus-graph-chip${off ? " off" : ""}`} style={{ left: x, top: y }}>
        {formatDb(db)}
      </span>,
    );
  };
  inputs.forEach((end, i) =>
    end.links.forEach(({ bus, db, index }) => {
      const level = meters.input_levels?.[bus - 1]?.[index];
      link(`${end.key}>${bus}`, inX + NODE_W, inY(i), busX, busY(busRow(bus)), db, loud(level), muted(bus), false);
    }),
  );
  outputs.forEach((end, i) =>
    end.links.forEach(({ bus, db, index }) => {
      const level = meters.output_levels?.[bus - 1]?.[index] ?? meters.buses[bus - 1];
      link(`${bus}>${end.key}`, busX + BUS_W, busY(busRow(bus)), outX, outY(i), db, loud(level), muted(bus), true);
    }),
  );

  const node = (end: End, x: number, y: number) => {
    const Icon = end.icon;
    const linkedBuses = end.links.map((l) => l.bus);
    return (
      <button
        key={end.key}
        className={`bus-graph-node${end.app ? " app" : ""}`}
        style={{ left: x, top: y - NODE_H / 2, width: NODE_W, height: NODE_H }}
        onClick={() => onOpen(linkedBuses[0])}
        title={`${end.title}\nBus ${linkedBuses.join(", ")}`}
      >
        <span className="bus-graph-icon">
          <Icon size={15} />
        </span>
        <span className="bus-graph-text">
          <strong>{end.title}</strong>
          <small>{end.sub || `Bus ${linkedBuses.join(", ")}`}</small>
        </span>
      </button>
    );
  };

  return (
    <div className="bus-graph" ref={box} style={{ height }}>
      <svg className="bus-graph-links" width={width} height={height}>
        {links}
      </svg>
      {chips}
      {inputs.map((e, i) => node(e, inX, inY(i)))}
      {buses.map((n, i) => {
        const bus = view.config.buses[n - 1];
        return (
          <button
            key={n}
            className={`bus-graph-bus${bus?.muted ? " muted" : ""}`}
            style={{ left: busX, top: busY(i) - NODE_H / 2, width: BUS_W, height: NODE_H }}
            onClick={() => onOpen(n)}
            title={`${bus?.name ?? `Bus ${n}`}: inputs and outputs`}
          >
            <span className="bus-number">{n}</span>
            <span className="bus-graph-text">
              <strong>{bus?.name ?? `Bus ${n}`}</strong>
              <Meter levels={meters.buses[n - 1]} vertical={false} length="fill" />
            </span>
            {/* Its place is kept, so the name doesn't move when the bus is muted. */}
            <VolumeX size={14} className={`bus-graph-muted${bus?.muted ? "" : " off"}`} aria-label={bus?.muted ? "Muted" : undefined} />
          </button>
        );
      })}
      {outputs.map((e, i) => node(e, outX, outY(i)))}
      {!inputs.length && !outputs.length && <p className="bus-graph-empty muted small">No inputs or outputs yet: open a bus to add them.</p>}
    </div>
  );
}
