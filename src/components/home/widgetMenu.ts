import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import type { MenuEntry } from "@/components/ui/Menu";
import { canOpen } from "@/lib/manager";
import { useManager } from "@/state/Manager";

/** Set by the dashboard for each widget: where its right-click entries go. */
export const WidgetMenuContext = createContext<((entries: (() => MenuEntry[]) | null) => void) | null>(null);

/**
 * A widget's own entries in its right-click menu on the dashboard (before the layout ones).
 * Rows inside it add theirs with `contextEntries`, shown above these.
 */
export function useWidgetMenu(entries: () => MenuEntry[]) {
  const set = useContext(WidgetMenuContext);
  const latest = useRef(entries);
  latest.current = entries;
  useEffect(() => {
    if (!set) return;
    set(() => latest.current());
    return () => set(null);
  }, [set]);
}

/** A right-click entry that opens a page, when this mode may open it. */
export function usePageEntry() {
  const { mode } = useManager();
  const navigate = useNavigate();
  return (key: string, label: string, path: string, icon: ReactNode): MenuEntry[] =>
    canOpen(mode, path) ? [{ key, label, icon, onSelect: () => navigate(path) }] : [];
}
