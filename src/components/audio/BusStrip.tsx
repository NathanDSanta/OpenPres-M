import type { CSSProperties } from "react";
import { Settings2, Volume2, VolumeX, X } from "lucide-react";
import { audioApi, devicesApi, markTopicsChanged, useLive } from "@/api";
import { Fader, Knob, Meter } from "@/components/ui/audio";
import { useMeters } from "@/hooks/useMeters";
import { channelLabel, deviceName, inputLabel, isAppOutput, isMedia, outputLabel, readBus, routeIcon } from "@/lib/buses";
import { notifyError } from "@/state/Dialogs";
import type { AudioDevice, AudioView } from "@/types";
import "./BusStrip.css";

export { deviceName };

/**
 * One mixer bus: a gain knob per input, a volume fader per output, the bus meter (what
 * leaves the bus), mute and the settings button (devices). `compact` is the home-widget version.
 */
export function BusStrip({
  number,
  view,
  devices: given,
  compact,
  onSettings,
  onRemove,
  onChange,
}: {
  number: number;
  view: AudioView;
  devices?: AudioDevice[] | null;
  compact?: boolean;
  onSettings?: () => void;
  onRemove?: () => void;
  onChange?: (next: AudioView) => void;
}) {
  const meters = useMeters();
  // Widgets don't pass the device list: names come from here then.
  const { data: own } = useLive(() => (given === undefined ? devicesApi.listAudio() : Promise.resolve(null)), [given === undefined], ["devices"]);
  const devices = given ?? own;
  const config = view.config.buses[number - 1];
  if (!config) return null;
  const bus = readBus(config);
  const { status } = view;
  const inputError = (id: string) => status.input_device_errors?.[id] ?? status.input_errors[String(number)];
  const outputError = (id: string) => status.output_device_errors?.[id] ?? status.output_errors[String(number)];
  const levels = (l: Parameters<typeof audioApi.setLevels>[1]) =>
    audioApi
      .setLevels(number, l)
      .then((next) => {
        onChange?.(next);
        markTopicsChanged(["audio"]);
      })
      .catch(notifyError);

  return (
    <div className={`bus-strip${compact ? " compact" : ""}${bus.muted ? " muted" : ""}${bus.outputs.length > 1 ? " several-outputs" : ""}`} style={{ "--outs": Math.max(1, bus.outputs.length) } as CSSProperties}>
      <header className="bus-head">
        <span className="bus-number">{number}</span>
        <strong title={bus.name}>{bus.name}</strong>
        {onSettings && (
          <button className="icon-btn" onClick={onSettings} title="Inputs and outputs">
            <Settings2 size={15} />
          </button>
        )}
        {onRemove && (
          <button className="icon-btn bus-remove" onClick={onRemove} title="Remove this bus">
            <X size={12} />
          </button>
        )}
      </header>
      <div className="bus-inputs">
        {bus.inputs.map((input, k) => {
          const label = inputLabel(input, devices, view);
          const media = isMedia(input);
          const error = media ? undefined : inputError(input.device_id);
          const Icon = routeIcon(input, "input");
          return (
            <div
              key={k}
              className={`bus-input${error ? " error" : ""}${media ? " app" : ""}`}
              title={error ?? (media ? "Videos and audio from Media" : `${label}\n${deviceName(devices, input.device_id, view)} · ${channelLabel(input.channels)}`)}
            >
              <Knob value={input.gain_db} min={-20} max={40} size={compact ? 26 : 32} label="Gain" onChange={(gain_db) => void levels({ gain_db, input: k })} />
              <span>
                <em>
                  {media && <Icon size={11} />}
                  {label}
                </em>
                {!compact && (
                  <small>
                    {input.gain_db > 0 ? "+" : ""}
                    {input.gain_db.toFixed(1)} dB
                  </small>
                )}
              </span>
            </div>
          );
        })}
        {!bus.inputs.length && <span className="bus-none">No input</span>}
      </div>
      <div className="bus-fader-area">
        <Meter levels={meters.buses[number - 1]} length="fill" />
        {bus.outputs.map((output, k) => {
          const app = isAppOutput(output);
          const name = outputLabel(output, devices, view);
          const error = app ? undefined : outputError(output.device_id);
          const Icon = routeIcon(output, "output");
          return (
            <div key={k} className={`bus-output${error ? " error" : ""}${app ? " app" : ""}`} title={error ?? (app ? name : `${name} · ${channelLabel(output.channels)}`)}>
              <Fader vertical value={output.volume_db} onChange={(volume_db) => void levels({ volume_db, output: k })} />
              {(bus.outputs.length > 1 || !compact) && (
                <span>
                  {app && <Icon size={11} />}
                  {name}
                </span>
              )}
            </div>
          );
        })}
        {!bus.outputs.length && <span className="bus-none bus-no-output">No output</span>}
      </div>
      <button className={`btn btn-small mute-btn${bus.muted ? " on" : ""}`} onClick={() => void levels({ muted: !bus.muted })} title={bus.muted ? "Unmute" : "Mute"}>
        {bus.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
        {!compact && (bus.muted ? "Muted" : "Mute")}
      </button>
    </div>
  );
}
