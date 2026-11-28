import { useMemo } from "react";
import { AlertTriangle } from "lucide-react";
import SlideCard from "@/components/slides/SlideCard";
import { lookForSlide, slideState } from "@/lib/looks";
import type { BuildResult } from "@/lib/import/build";
import type { Presentation, Theme } from "@/types";

/** "Verse 1" -> "V1", "Final chorus" -> "FC". */
export function shortName(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  const letters = words.filter((w) => !/^\d+$/.test(w)).map((w) => w[0].toUpperCase()).join("");
  const number = words.find((w) => /^\d+$/.test(w)) ?? "";
  return `${letters}${number}`;
}

export default function SongPreview({ result, title, theme, designId, batch }: { result: BuildResult; title: string; theme: Theme | null; designId: string; batch?: boolean }) {
  const groups = result.ok ? result.groups : [];
  const flat = useMemo(() => groups.flatMap((g) => g.slides.map((s) => ({ group: g.name, text: s.text }))), [groups]);
  const presentation = useMemo(
    () => ({ id: "preview", nameid: title, metadata: designId ? { design: designId } : {}, groups, arrangements: [] }) as Presentation,
    [designId, groups, title],
  );
  if (!result.ok) {
    return (
      <div className="import-problem">
        <AlertTriangle size={18} />
        <div>
          <strong>This song doesn't follow the rules</strong>
          <span>{result.reason}</span>
          <span className="muted small">
            {batch
              ? "It won't be imported: it is saved in the Import review folder to add by hand. Or fix its text below."
              : "Fix the text below, or choose other Groups (One group, a template)."}
          </span>
        </div>
      </div>
    );
  }
  if (flat.length === 0) return <div className="empty">No text found.</div>;
  return (
    <>
      {result.order && (
        <div className="import-order" title="Saved as the “Sung order” arrangement">
          <span className="muted small">Sung order</span>
          {result.order.map((name, i) => (
            <span key={i} className="import-order-chip">
              {shortName(name)}
            </span>
          ))}
        </div>
      )}
      <div className="import-grid">
        {flat.map((slide, i) => (
          <SlideCard key={i} look={lookForSlide(theme, presentation, slide.group)} slide={slideState(title, flat, i)} number={i + 1} group={slide.group} />
        ))}
      </div>
    </>
  );
}
