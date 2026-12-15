import { useSyncExternalStore } from "react";
import { hasTauriRuntime } from "@/api/transport";
import { shellUrl } from "./manager";

/**
 * A phone or tablet opening the server's page in its browser: a finger, no mouse, and a small
 * screen. Never the desktop manager, nor a touch monitor on a computer.
 */
export function touchDevice(): boolean {
  if (typeof window === "undefined" || hasTauriRuntime() || shellUrl()) return false;
  const finger = window.matchMedia("(pointer: coarse)").matches && !window.matchMedia("(any-pointer: fine)").matches;
  return finger && Math.min(window.screen.width, window.screen.height) <= 1024;
}

const KEY = "openpres.interface";
const EVENT = "openpres:interface";

function read(): "touch" | "full" {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "touch" || saved === "full") return touchDevice() ? saved : "full";
  } catch {
    /* private browsing */
  }
  return touchDevice() ? "touch" : "full";
}

/** Switches between the touch interface and the full one (remembered on this device). */
export function setInterface(kind: "touch" | "full") {
  try {
    localStorage.setItem(KEY, kind);
  } catch {
    /* private browsing */
  }
  window.dispatchEvent(new Event(EVENT));
}

const subscribe = (onChange: () => void) => {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
};

/** True while this device uses the touch interface. */
export const useTouchInterface = () => useSyncExternalStore(subscribe, () => read() === "touch");
