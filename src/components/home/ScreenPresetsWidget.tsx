import { Layers } from "lucide-react";
import { markChanged, screensApi, useLive } from "@/api";
import { contextEntries } from "@/components/global/ContextMenu";
import { heading } from "@/components/ui/Menu";
import { usePageEntry, useWidgetMenu } from "./widgetMenu";
import { notifyError } from "@/state/Dialogs";
import { LAYER_KINDS, LAYER_LABELS, matchesPreset } from "@/types";

/** Every virtual screen with the screen presets it can switch to; the one it matches is lit. */
export default function ScreenPresetsWidget({ width, height }: { width: number; height: number }) {
  const { data: screens } = useLive(() => screensApi.list(), [], ["screens"]);
  const { data: file } = useLive(() => screensApi.presets(), [], ["screen-presets"]);
  const presets = file?.presets ?? [];
  const list = (screens ?? []).filter((s) => s.kind !== "monitor");
  const page = usePageEntry();
  const apply = (screenId: string, presetId: string) => void screensApi.applyPreset(screenId, presetId).then(markChanged).catch(notifyError);
  useWidgetMenu(() => [
    ...(list.length > 1
      ? [{ key: "sp-all", label: "Every screen to", icon: <Layers size={13} />, disabled: !presets.length, children: presets.map((p) => ({ key: p.id, label: p.name, checked: list.every((s) => matchesPreset(s, p)), onSelect: () => list.forEach((s) => apply(s.id, p.id)) })) }]
      : []),
    ...page("sp-screens", "Screens page", "/screens", <Layers size={13} />),
  ]);
  if (screens && !list.length) return <div className="wg-empty muted small">Add screens in Screens.</div>;
  if (file && !presets.length) return <div className="wg-empty muted small">The admin sets up screen presets in Settings → Screen presets.</div>;
  return (
    // Short or narrow: a line per screen, its name and presets side by side or just the presets.
    <div className={`wg-screen-presets${height < 100 ? " short" : ""}${width < 160 ? " narrow" : ""}`}>
      {list.map((screen) => {
        const current = presets.find((p) => matchesPreset(screen, p));
        return (
          <div
            key={screen.id}
            className="wg-sp-row"
            ref={(el) => contextEntries(el, () => [heading("screen", screen.name), ...presets.map((p) => ({ key: p.id, label: p.name, checked: current?.id === p.id, onSelect: () => apply(screen.id, p.id) }))])}
          >
            <div className="wg-sp-name" title={current ? `${screen.name}: ${current.name}` : `${screen.name}: its own layers`}>
              {screen.name}
              <span>{current?.name ?? "Custom"}</span>
            </div>
            <div className="wg-sp-presets">
              {presets.map((p) => (
                <button
                  key={p.id}
                  className={`wg-sp-btn${current?.id === p.id ? " on" : ""}`}
                  title={`${p.name}: shows ${LAYER_KINDS.filter((k) => p.layers[k]).map((k) => LAYER_LABELS[k].toLowerCase()).join(", ") || "no layers"}`}
                  onClick={() => apply(screen.id, p.id)}
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
