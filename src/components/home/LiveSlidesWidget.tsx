import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { Eraser, FilePenLine, Library, ListOrdered } from "lucide-react";
import { libraryApi, markChanged, presenterApi, useLive } from "@/api";
import { canOpen } from "@/lib/manager";
import { useApp } from "@/state/AppContext";
import { useManager } from "@/state/Manager";
import { useWidgetMenu } from "./widgetMenu";
import { SHOW_TOPICS } from "@/api/events";
import SlideCard from "@/components/slides/SlideCard";
import Select from "@/components/ui/Select";
import { usePresentationTheme } from "@/hooks/usePresentationTheme";
import { lookForSlide, slideState } from "@/lib/looks";
import { notifyError } from "@/state/Dialogs";
import type { WidgetProps } from "./widgets";

const run = (p: Promise<unknown>) => void p.then(markChanged).catch(notifyError);

/**
 * The presentation on the slides layer, drawn like the Songs page's previews (its theme, the
 * groups' colours, the live slide outlined). A click shows a slide; the arrangement can be
 * switched without leaving the slide that's on screen.
 */
export default function LiveSlidesWidget({ width, height }: WidgetProps) {
  const { data: live } = useLive(() => presenterApi.getState(), [], SHOW_TOPICS);
  const state = live?.slides ?? null;
  const id = state?.presentation_id ?? null;
  const { data: presentation } = useLive(() => (id ? libraryApi.getPresentation(id) : Promise.resolve(null)), [id], SHOW_TOPICS);
  const { theme } = usePresentationTheme(presentation?.id === id ? presentation : null);
  const arrangement = state?.arrangement && state.arrangement !== "default" ? state.arrangement : undefined;
  const { data: slides } = useLive(() => (id ? libraryApi.getSlides(id, arrangement) : Promise.resolve(null)), [id, arrangement], SHOW_TOPICS);

  const { setSongsSelection, setReflowSelection } = useApp();
  const { mode } = useManager();
  const navigate = useNavigate();
  const menuArrangements = [{ value: "default", label: "Default (as written)" }, ...(presentation?.arrangements ?? []).filter((a) => a.name !== "default").map((a) => ({ value: a.name, label: a.name }))];
  useWidgetMenu(() =>
    !state || !id
      ? []
      : [
          ...(menuArrangements.length > 1
            ? [{ key: "ls-arrangement", label: "Arrangement", icon: <ListOrdered size={13} />, children: menuArrangements.map((a) => ({ key: a.value, label: a.label, checked: a.value === state.arrangement, onSelect: () => void switchArrangement(a.value) })) }]
            : []),
          ...(canOpen(mode, "/songs") ? [{ key: "ls-songs", label: "Open in Songs", icon: <Library size={13} />, onSelect: () => (setSongsSelection(id), navigate("/songs")) }] : []),
          ...(canOpen(mode, "/reflow") ? [{ key: "ls-edit", label: "Edit text", icon: <FilePenLine size={13} />, onSelect: () => (setReflowSelection(id), navigate("/reflow")) }] : []),
          { key: "ls-clear", label: "Clear the slides", icon: <Eraser size={13} />, onSelect: () => run(presenterApi.clear("slides")) },
        ],
  );

  // Keep the live slide in view.
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    grid.current?.querySelector<HTMLElement>(".slide-card.live")?.scrollIntoView({ block: "nearest" });
  }, [state?.slide_index, slides]);

  if (!state) return <div className="wg-empty muted small">No presentation on the slides layer.</div>;

  const list = slides?.slides ?? [];
  const title = presentation?.metadata.title ?? state.title;
  const arrangements = [{ value: "default", label: "Default (as written)" }, ...(presentation?.arrangements ?? []).filter((a) => a.name !== "default").map((a) => ({ value: a.name, label: a.name }))];

  // Another arrangement: the same slide stays on screen when it's in that one too.
  const switchArrangement = async (arrangement: string) => {
    if (!id || arrangement === state.arrangement) return;
    try {
      const next = await libraryApi.getSlides(id, arrangement === "default" ? undefined : arrangement);
      const current = list[state.slide_index];
      const same = current ? next.slides.findIndex((s) => s.group === current.group && s.index === current.index) : -1;
      await presenterApi.load({ presentation_id: id, arrangement, index: Math.max(0, same) });
      markChanged();
    } catch (err) {
      notifyError(err);
    }
  };

  // Short: one row of cards to scroll along, as tall as the widget. Otherwise cards about
  // 150 px wide, at least one column.
  const strip = height < 160;
  const columns = Math.max(1, Math.floor(width / 150));
  const bar = height >= 110;
  return (
    <div className={`wg-column wg-live-slides${strip ? " strip" : ""}`}>
      {bar && <div className="wg-live-slides-bar">
        <span className="wg-sub" title={title}>
          {title}
        </span>
        {arrangements.length > 1 && (
          <div className="wg-live-slides-arrangement" title="Arrangement: the slide on screen stays when it's in the other one">
            <Select small value={state.arrangement} options={arrangements} onChange={(a) => void switchArrangement(a)} />
          </div>
        )}
      </div>}
      <div
        className="wg-live-slides-grid"
        ref={grid}
        style={strip ? { gridAutoColumns: `${Math.max(60, Math.round(((height - (bar ? 34 : 0) - 26) * 16) / 9))}px` } : { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {presentation &&
          list.map((slide, i) => (
            <SlideCard
              key={`${slide.group}-${slide.index}-${i}`}
              look={lookForSlide(theme, presentation, slide.group)}
              slide={{ ...slideState(title, list, i, presentation.id), total_slides: slides?.total ?? list.length }}
              number={i + 1}
              group={slide.group}
              live={i === state.slide_index}
              title="Click to show this slide"
              onClick={() => run(presenterApi.goto(i, "slides"))}
            />
          ))}
      </div>
    </div>
  );
}
