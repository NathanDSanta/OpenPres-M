import type { AudioDevice, AudioView, BusConfig, BusInput, BusOutput } from "@/types";

/** A bus as the Manager edits it, whatever the server's version. */
export interface Bus {
  name: string;
  muted: boolean;
  inputs: BusInput[];
  outputs: BusOutput[];
}

/** Reads a bus; servers before several inputs have one input and one fader for all outputs. */
export function readBus(bus: BusConfig): Bus {
  const inputs = bus.inputs ?? (bus.input ? [{ ...bus.input, gain_db: bus.gain_db ?? 0 }] : []);
  const outputs = (bus.outputs ?? []).map((o) => ({ device_id: o.device_id, mode: o.mode, channels: o.channels, volume_db: o.volume_db ?? bus.volume_db ?? 0 }));
  return { name: bus.name, muted: bus.muted, inputs, outputs };
}

/** What to send for a bus: only the fields this server reads. */
export function writeBus(bus: Bus, multi: boolean | undefined): BusConfig {
  if (multi) return { name: bus.name, muted: bus.muted, inputs: bus.inputs, outputs: bus.outputs };
  const first = bus.inputs[0];
  return {
    name: bus.name,
    muted: bus.muted,
    input: first ? { device_id: first.device_id, mode: first.mode, channels: first.channels } : null,
    gain_db: first?.gain_db ?? 0,
    volume_db: bus.outputs[0]?.volume_db ?? 0,
    outputs: bus.outputs,
  };
}

const bare = (id: string) => id.replace(/^cpal:/, "");

/** A device's nickname, or its name (falls back to the id itself). */
export function deviceName(devices: AudioDevice[] | null | undefined, id: string, view?: AudioView | null): string {
  const names = view?.config.device_names ?? {};
  const nick = names[id] ?? names[bare(id)];
  if (nick) return nick;
  return devices?.find((d) => d.id === id || bare(d.id) === bare(id))?.name ?? bare(id);
}

export const channelLabel = (channels: number[]) => channels.map((c) => c + 1).join("+");

/** What an input is called: its own name, or the device and channels. */
export function inputLabel(input: BusInput, devices: AudioDevice[] | null | undefined, view?: AudioView | null): string {
  return input.name?.trim() || `${deviceName(devices, input.device_id, view)} · ${channelLabel(input.channels)}`;
}
