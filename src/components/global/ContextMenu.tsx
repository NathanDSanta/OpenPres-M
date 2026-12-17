import { useEffect } from "react";
import { ChevronLeft, ChevronRight, Command, Copy, Eraser, FileUp, ImagePlus, RotateCw, X } from "lucide-react";
import { liveApi, markChanged, presenterApi } from "@/api";
import { divider, useMenu, type MenuEntry } from "@/components/ui/Menu";
import { can } from "@/lib/manager";
import { useApp } from "@/state/AppContext";
import { notifyError } from "@/state/Dialogs";
import { useManager } from "@/state/Manager";

/**
 * Menus that add their own entries before the general ones, set by the component that draws
 * the element with `contextEntries`. Nested ones all show, the closest first (a row of a
 * widget: the row's, then the widget's).
 */
const providers = new WeakMap<Element, () => MenuEntry[]>();
/** Elements whose menu is complete on its own: nothing from further out, and no general entries. */
const complete = new WeakSet<Element>();

/**
 * `<div ref={(el) => contextEntries(el, () => [...])}>`: these come first in its right-click menu.
 * With `only`, the menu stops there (a dashboard widget: its rows', then its own).
 */
export function contextEntries(el: Element | null, entries: () => MenuEntry[], only = false) {
  if (!el) return;
  providers.set(el, entries);
  if (only) complete.add(el);
}

const run = (p: Promise<unknown>) =>
  void p.then(markChanged).catch((e) => {
    if (!String(e?.message ?? e).startsWith("nothing is live")) notifyError(e);
  });

/**
 * Right-click anywhere: OpenPres's menu instead of the browser's (Back, Reload, Inspect…).
 * Lists, rows and widgets with their own menu open theirs (they prevent this one); text
 * fields keep the system's, for cut, copy and paste.
 */
export default function ContextMenu() {
  const menu = useMenu();
  const open = menu.open;
  const { mode } = useManager();
  const { setImportOpen, requestMediaImport, openCommand } = useApp();

  useEffect(() => {
    const onContext = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']")) return;
      e.preventDefault();

      const entries: MenuEntry[] = [];
      let whole = false;
      // Entries of what was clicked and what holds it (closest first).
      for (let el = target; el && !whole; el = el.parentElement) {
        const own = providers.get(el)?.();
        if (own?.length) entries.push(...own, divider(`own-${entries.length}`));
        whole = complete.has(el);
      }
      const selection = window.getSelection()?.toString() ?? "";
      if (selection.trim()) {
        entries.push(
          { key: "copy", label: "Copy", icon: <Copy size={13} />, hint: "Ctrl+C", onSelect: () => void navigator.clipboard?.writeText(selection).catch(() => document.execCommand("copy")) },
          divider("d-copy"),
        );
      }
      if (whole) {
        entries.pop(); // the divider after the last group
        open({ x: e.clientX, y: e.clientY }, entries, 210);
        return;
      }
      if (can(mode, "stage")) {
        entries.push(
          { key: "previous", label: "Previous slide", icon: <ChevronLeft size={13} />, hint: "←", onSelect: () => run(presenterApi.previous("all")) },
          { key: "next", label: "Next slide", icon: <ChevronRight size={13} />, hint: "→", onSelect: () => run(presenterApi.next("all")) },
          { key: "clear-all", label: "Clear all", icon: <Eraser size={13} />, hint: "every layer shown", onSelect: () => run(liveApi.clear("all")) },
          { key: "clear-everything", label: "Clear everything", icon: <X size={13} />, hint: "and the audio", danger: true, onSelect: () => run(liveApi.clear("everything")) },
          divider("d-show"),
        );
      }
      if (can(mode, "stage")) {
        entries.push(
          { key: "import-song", label: "Import songs or slides…", icon: <FileUp size={13} />, onSelect: () => setImportOpen(true) },
          { key: "import-media", label: "Import media…", icon: <ImagePlus size={13} />, onSelect: requestMediaImport },
          { key: "commands", label: "Command bar…", icon: <Command size={13} />, onSelect: () => openCommand("command") },
        );
      }
      entries.push(divider("d-end"), { key: "reload", label: "Reload the interface", icon: <RotateCw size={13} />, onSelect: () => window.location.reload() });
      open({ x: e.clientX, y: e.clientY }, entries, 210);
    };
    window.addEventListener("contextmenu", onContext);
    return () => window.removeEventListener("contextmenu", onContext);
  }, [open, mode, openCommand, requestMediaImport, setImportOpen]);

  return menu.element;
}
