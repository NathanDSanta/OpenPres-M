import { ArrowDownWideNarrow, ListOrdered } from "lucide-react";
import type { BibleOrder } from "@/lib/bibleOrder";

/** Icon-only switch between best matches first and Bible order. */
export default function BibleOrderToggle({ order, onToggle, className = "icon-btn" }: { order: BibleOrder; onToggle: () => void; className?: string }) {
  const label = order === "relevance" ? "Best matches first" : "In Bible order";
  return (
    <button type="button" className={className} title={label} aria-label={label} onMouseDown={(e) => e.preventDefault()} onClick={onToggle}>
      {order === "relevance" ? <ArrowDownWideNarrow size={15} /> : <ListOrdered size={15} />}
    </button>
  );
}
