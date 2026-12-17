import { Play, Square, Zap } from "lucide-react";
import { contextEntries } from "@/components/global/ContextMenu";
import { heading } from "@/components/ui/Menu";
import { usePageEntry, useWidgetMenu } from "./widgetMenu";
import { macrosApi, markChanged, useLive } from "@/api";
import { macroIcon } from "@/lib/macros";
import { notifyError } from "@/state/Dialogs";
import "@/styles/Macros.css";

const run = (p: Promise<unknown>) => void p.then(markChanged).catch(notifyError);

/** A button for each macro the admin set up; a running one stops when pressed again. */
export default function MacrosWidget({ width, height }: { width: number; height: number }) {
  const { data } = useLive(() => macrosApi.list(), [], ["macros"]);
  const { data: status } = useLive(() => macrosApi.status(), [], ["macros"]);
  const macros = data?.macros ?? [];
  const running = new Set(status?.running ?? []);
  const page = usePageEntry();
  useWidgetMenu(() => [
    { key: "mc-stop", label: "Stop every running macro", icon: <Square size={13} />, disabled: !running.size, onSelect: () => running.forEach((id) => run(macrosApi.stop(id))) },
    ...page("mc-page", "Macros page", "/macros", <Zap size={13} />),
  ]);
  // Names only fit when the buttons get some width.
  const compact = width < 200;
  if (data && !macros.length) return <div className="wg-empty muted small">No macros yet. The admin makes them in Settings → Macros.</div>;
  return (
    <div className={`wg-macros${compact ? " compact" : ""}${height < 100 ? " short" : ""}`}>
      {macros.map((m) => {
        const on = running.has(m.id);
        const Icon = on ? Square : macroIcon(m.icon);
        return (
          <button
            key={m.id}
            className={`wg-macro${on ? " running" : ""}`}
            style={{ ["--group" as string]: m.color }}
            title={on ? `${m.name}: running. Click to stop it.` : `Run ${m.name}`}
            onClick={() => run(on ? macrosApi.stop(m.id) : macrosApi.run(m.id))}
            ref={(el) =>
              contextEntries(el, () => [
                heading("macro", m.name),
                on
                  ? { key: "stop", label: "Stop", icon: <Square size={13} />, onSelect: () => run(macrosApi.stop(m.id)) }
                  : { key: "run", label: "Run", icon: <Play size={13} />, onSelect: () => run(macrosApi.run(m.id)) },
              ])
            }
          >
            <Icon size={16} />
            <span>{m.name}</span>
          </button>
        );
      })}
    </div>
  );
}
