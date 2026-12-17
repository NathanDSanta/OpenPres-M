import type { LucideIcon } from "lucide-react";
import { Clapperboard, Circle, Radio, Smartphone, Speaker, Mic } from "lucide-react";
import type { AudioDevice, AudioView, BusConfig, BusInput, BusOutput, OutputKind } from "@/types";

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
  const outputs = (bus.outputs ?? []).map((o) => ({ device_id: o.device_id, mode: o.mode, channels: o.channels, volume_db: o.volume_db ?? bus.volume_db ?? 0, kind: o.kind }));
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
  if (isMedia(input)) return "Media";
  return input.name?.trim() || `${deviceName(devices, input.device_id, view)} · ${channelLabel(input.channels)}`;
}

export const isMedia = (input: BusInput) => input.kind === "media";
/** The app's own output (the stream, the recording, the phones), not a device. */
export const isAppOutput = (output: BusOutput) => !!output.kind && output.kind !== "device";

/** The app's outputs, as the Manager shows them. */
export const APP_OUTPUTS: { kind: Exclude<OutputKind, "device">; label: string; icon: LucideIcon; hint: string }[] = [
  { kind: "stream", label: "Stream", icon: Radio, hint: "The live stream's sound (one bus)" },
  { kind: "recording", label: "Recording", icon: Circle, hint: "The recording's sound (one bus)" },
  { kind: "phones", label: "Phones", icon: Smartphone, hint: "Listening on phones and translation channels" },
];
export const MEDIA_ICON = Clapperboard;
export const DEVICE_ICONS = { input: Mic, output: Speaker };

/** What an output is called: the app's destination, or the device's nickname or name. */
export function outputLabel(output: BusOutput, devices: AudioDevice[] | null | undefined, view?: AudioView | null): string {
  return APP_OUTPUTS.find((a) => a.kind === output.kind)?.label ?? deviceName(devices, output.device_id, view);
}

/** The icon of an input or output. */
export function routeIcon(item: BusInput | BusOutput, side: "input" | "output"): LucideIcon {
  if (side === "input") return isMedia(item as BusInput) ? MEDIA_ICON : DEVICE_ICONS.input;
  return APP_OUTPUTS.find((a) => a.kind === (item as BusOutput).kind)?.icon ?? DEVICE_ICONS.output;
}
