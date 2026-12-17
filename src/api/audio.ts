import { apiGet, apiPost, apiPut } from "./client";
import type { AudioConfig, AudioView, BusConfig, LevelsUpdate, Meters } from "@/types";

export const audioApi = {
  get: () => apiGet<AudioView>("/audio"),
  replace: (config: AudioConfig) => apiPut<AudioView>("/audio", config),
  /** Bus numbers are 1-16. */
  updateBus: (n: number, bus: BusConfig) => apiPut<AudioView>(`/audio/buses/${n}`, bus),
  setLevels: (n: number, levels: LevelsUpdate) => apiPut<AudioView>(`/audio/buses/${n}/levels`, levels),
  /** A device's nickname; empty for its own name (servers with `multi_input`). */
  setDeviceName: (device_id: string, name: string) => apiPut<AudioView>("/audio/devices/names", { device_id, name }),
  meters: () => apiGet<Meters>("/audio/meters"),
  restart: () => apiPost<AudioView>("/audio/restart"),
};
