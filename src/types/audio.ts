export const BUS_COUNT = 16;
export type ChannelMode = "mono" | "stereo";

/** A device channel (mono) or channel pair (stereo). */
export interface DeviceTap {
  device_id: string;
  mode: ChannelMode;
  channels: number[];
}

/** One input of a bus, with its gain (-20 .. +40 dB) and an optional name ("Pulpit mic"). */
export interface BusInput extends DeviceTap {
  gain_db: number;
  name?: string;
  /** "media": the media player, no device (servers with `app_routes`). */
  kind?: "device" | "media";
}

/** Where an output goes: a device, or the app's stream, recording or phones. */
export type OutputKind = "device" | "stream" | "recording" | "phones";

/** One output of a bus, with its volume (-100 = -inf .. +10 dB). */
export interface BusOutput extends DeviceTap {
  volume_db: number;
  /** Not a device (servers with `app_routes`). */
  kind?: OutputKind;
}

export interface BusConfig {
  name: string;
  /** Silences everything that leaves the bus. */
  muted: boolean;
  /** Everything mixed into the bus (servers with `multi_input`). */
  inputs?: BusInput[];
  /** Where the bus plays: each output gets the whole mix (up to 8). */
  outputs: BusOutput[];
  /** Servers before several inputs: the one input, its gain and the bus fader. */
  input?: DeviceTap | null;
  gain_db?: number;
  volume_db?: number;
}

export interface AudioConfig {
  buses: BusConfig[];
  /** Device nicknames, by device id. */
  device_names?: Record<string, string>;
}

export interface AudioView {
  config: AudioConfig;
  status: {
    input_errors: Record<string, string>;
    output_errors: Record<string, string>;
    /** The same problems by device id (servers with `multi_input`). */
    input_device_errors?: Record<string, string>;
    output_device_errors?: Record<string, string>;
    open_devices: string[];
    host: string;
  };
  buses: number;
  /** Buses with several inputs, levels per input and output, and device nicknames. */
  multi_input?: boolean;
  /** Outputs can be the stream, the recording and the phones; inputs the media player. */
  app_routes?: boolean;
}

export interface LevelsUpdate {
  /** For output number `output` (0-based). */
  volume_db?: number;
  /** For input number `input` (0-based). */
  gain_db?: number;
  muted?: boolean;
  input?: number;
  output?: number;
}

/** Peaks since the last read, 0..1: what leaves each bus, and each bus' first input. */
export interface Meters {
  buses: [number, number][];
  inputs: [number, number][];
  /** Each input of each bus after its gain (servers with `multi_input`). */
  input_levels?: [number, number][][];
  /** Each output of each bus after its volume. */
  output_levels?: [number, number][][];
}
