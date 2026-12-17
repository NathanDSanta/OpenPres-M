import { useEffect, useState } from "react";
import { audioApi } from "@/api/audio";
import type { Meters } from "@/types";

/** One shared poller for every meter on screen, with a peak-hold style decay. */
const empty = (): Meters => ({
  buses: Array.from({ length: 16 }, () => [0, 0] as [number, number]),
  inputs: Array.from({ length: 16 }, () => [0, 0] as [number, number]),
  input_levels: Array.from({ length: 16 }, () => []),
  output_levels: Array.from({ length: 16 }, () => []),
});
let current: Meters = empty();
const listeners = new Set<(m: Meters) => void>();
let timer: ReturnType<typeof setInterval> | null = null;

const decay = (fresh: [number, number][] | undefined, old: [number, number][]) =>
  old.map(([ol, or], i) => {
    const [nl, nr] = fresh?.[i] ?? [0, 0];
    return [Math.max(nl, ol * 0.7), Math.max(nr, or * 0.7)] as [number, number];
  });

function startPolling() {
  if (timer) return;
  timer = setInterval(async () => {
    try {
      const fresh = await audioApi.meters();
      current = {
        buses: decay(fresh.buses, current.buses),
        inputs: decay(fresh.inputs, current.inputs),
        input_levels: (fresh.input_levels ?? []).map((bus, i) => decay(bus, bus.map((_, k) => current.input_levels?.[i]?.[k] ?? [0, 0]))),
        output_levels: (fresh.output_levels ?? []).map((bus, i) => decay(bus, bus.map((_, k) => current.output_levels?.[i]?.[k] ?? [0, 0]))),
      };
      listeners.forEach((l) => l(current));
    } catch {
      /* engine not reachable */
    }
  }, 80);
}

export function useMeters(): Meters {
  const [meters, setMeters] = useState<Meters>(current);
  useEffect(() => {
    listeners.add(setMeters);
    startPolling();
    return () => {
      listeners.delete(setMeters);
      if (listeners.size === 0 && timer) {
        clearInterval(timer);
        timer = null;
      }
    };
  }, []);
  return meters;
}
