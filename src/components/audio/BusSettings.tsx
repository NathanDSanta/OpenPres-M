import { useEffect, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { audioApi, devicesApi, markTopicsChanged } from "@/api";
import Modal from "@/components/ui/Modal";
import Select from "@/components/ui/Select";
import { Fader, Knob, Meter } from "@/components/ui/audio";
import { useAutosave, saveLabel } from "@/hooks/useAutosave";
import { useMeters } from "@/hooks/useMeters";
import { APP_OUTPUTS, MEDIA_ICON, deviceName, isAppOutput, isMedia, readBus, writeBus, type Bus } from "@/lib/buses";
import { notifyError, useDialogs } from "@/state/Dialogs";
import type { AudioDevice, AudioView, ChannelMode, DeviceTap } from "@/types";

const MAX_TAPS = 8;

function channelOptions(count: number, mode: ChannelMode) {
  const out: { value: string; label: string }[] = [];
  if (mode === "mono") {
    for (let c = 0; c < count; c++) out.push({ value: String(c), label: String(c + 1) });
  } else {
    for (let c = 0; c + 1 < count; c += 1) out.push({ value: `${c},${c + 1}`, label: `${c + 1} + ${c + 2}` });
  }
  return out;
}

const channelsOf = (d: AudioDevice | undefined, side: "input" | "output") => (d ? (side === "input" ? d.input_channels : d.output_channels) : 2);

/** A new tap on the first device with that side (one the bus doesn't use yet, if any). */
function newTap(devices: AudioDevice[], side: "input" | "output", used: DeviceTap[]): DeviceTap | null {
  const usable = devices.filter((d) => channelsOf(d, side) > 0);
  const d = usable.find((x) => !used.some((t) => t.device_id === x.id)) ?? usable[0];
  if (!d) return null;
  const stereo = channelsOf(d, side) >= 2;
  return { device_id: d.id, mode: stereo ? "stereo" : "mono", channels: stereo ? [0, 1] : [0] };
}

/** Device, mono/stereo and channel(s) of one input or output. */
function TapEditor({
  side,
  tap,
  view,
  devices,
  error,
  onChange,
  onRename,
}: {
  side: "input" | "output";
  tap: DeviceTap;
  view: AudioView;
  devices: AudioDevice[];
  error?: string;
  onChange: (tap: DeviceTap) => void;
  /** Edits the device's nickname (servers that have them). */
  onRename?: (deviceId: string) => void;
}) {
  const usable = devices.filter((d) => channelsOf(d, side) > 0);
  const device = usable.find((d) => d.id === tap.device_id);
  const count = channelsOf(device, side);
  return (
    <>
      <div className="bus-tap-fields">
        <div className="field">
          <label>Device</label>
          <div className="bus-device-row">
            <Select
              value={tap.device_id}
              options={[
                ...(device ? [] : [{ value: tap.device_id, label: `${deviceName(devices, tap.device_id, view)} (not connected)` }]),
                ...usable.map((d) => ({
                  value: d.id,
                  label: deviceName(devices, d.id, view),
                  hint: view.config.device_names?.[d.id] ? `${d.name} · ${channelsOf(d, side)} ch` : `${channelsOf(d, side)} ch`,
                })),
              ]}
              onChange={(id) => {
                const n = channelsOf(usable.find((x) => x.id === id), side);
                const mode: ChannelMode = n >= 2 ? "stereo" : "mono";
                onChange({ device_id: id, mode, channels: mode === "stereo" ? [0, 1] : [0] });
              }}
            />
            {onRename && (
              <button className="icon-btn" onClick={() => onRename(tap.device_id)} title="Nickname for this device">
                <Pencil size={13} />
              </button>
            )}
          </div>
        </div>
        <div className="field">
          <label>Mode</label>
          <Select
            value={tap.mode}
            options={[
              { value: "mono", label: "Mono" },
              { value: "stereo", label: "Stereo", disabled: count < 2 },
            ]}
            onChange={(mode) =>
              onChange({ ...tap, mode, channels: mode === "stereo" ? [tap.channels[0] ?? 0, (tap.channels[0] ?? 0) + 1].map((c) => Math.min(c, count - 1)) : [tap.channels[0] ?? 0] })
            }
          />
        </div>
        <div className="field">
          <label>{tap.mode === "stereo" ? "Channels" : "Channel"}</label>
          <Select value={tap.channels.join(",")} options={channelOptions(count, tap.mode)} onChange={(v) => onChange({ ...tap, channels: v.split(",").map(Number) })} />
        </div>
      </div>
      {error && <div className="alert alert-error">{error}</div>}
    </>
  );
}

/** The settings of one bus: name, its inputs on the left, its outputs on the right. */
export default function BusSettings({ number, view, onClose, onChange }: { number: number; view: AudioView; onClose: () => void; onChange: (v: AudioView) => void }) {
  const [devices, setDevices] = useState<AudioDevice[]>([]);
  const [bus, setBus] = useState<Bus>(() => readBus(view.config.buses[number - 1]));
  const meters = useMeters();
  const { prompt } = useDialogs();
  const multi = view.multi_input;
  const apps = !!view.app_routes;
  const loadDevices = () => devicesApi.listAudio().then(setDevices).catch(notifyError);
  useEffect(() => {
    void loadDevices();
  }, []);

  const state = useAutosave(number, bus, async (b) => {
    const next = await audioApi.updateBus(number, writeBus(b, multi));
    onChange(next);
    markTopicsChanged(["audio"]);
  });

  const rename = async (id: string) => {
    const own = devices.find((d) => d.id === id)?.name ?? id.replace(/^cpal:/, "");
    const name = await prompt({ title: "Device nickname", label: own, value: view.config.device_names?.[id] ?? "", placeholder: own, confirmLabel: "Save" });
    if (name === null) return;
    try {
      onChange(await audioApi.setDeviceName(id, name.trim()));
      markTopicsChanged(["audio"]);
    } catch (err) {
      notifyError(err);
    }
  };
  const { status } = view;
  const inputError = (id: string) => status.input_device_errors?.[id] ?? status.input_errors[String(number)];
  const outputError = (id: string) => status.output_device_errors?.[id] ?? status.output_errors[String(number)];
  const maxInputs = multi ? MAX_TAPS : 1;
  const set = <K extends "inputs" | "outputs">(key: K, k: number, value: Bus[K][number]) => setBus((b) => ({ ...b, [key]: b[key].map((x, j) => (j === k ? value : x)) }));
  const remove = (key: "inputs" | "outputs", k: number) => setBus((b) => ({ ...b, [key]: b[key].filter((_, j) => j !== k) }));

  return (
    <Modal
      title={`Bus ${number}`}
      wide
      onClose={onClose}
      footer={
        <>
          <span className={`save-state${state.status === "error" ? " error" : ""}`}>{saveLabel(state)}</span>
          <span style={{ flex: 1 }} />
          <button className="btn" onClick={() => void devicesApi.refresh().then(() => loadDevices())}>
            <RefreshCw size={14} /> Refresh devices
          </button>
          <button className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <div className="bus-settings">
        <div className="field bus-settings-name">
          <label>Name</label>
          <input className="input" value={bus.name} maxLength={40} onChange={(e) => setBus({ ...bus, name: e.target.value })} />
        </div>
        <div className="bus-settings-sides">
          <div className="bus-settings-col">
            <h3 className="section-title">
              <span>
                <ArrowDownToLine size={13} /> Inputs
              </span>
            </h3>
            {bus.inputs.map((input, k) =>
              isMedia(input) ? (
                <div className="bus-tap app" key={k}>
                  <div className="bus-tap-head">
                    <strong className="bus-tap-app">
                      <MEDIA_ICON size={14} /> Media
                    </strong>
                    <Knob value={input.gain_db} min={-20} max={40} size={34} label="Gain" onChange={(gain_db) => set("inputs", k, { ...input, gain_db })} />
                    <button className="icon-btn" onClick={() => remove("inputs", k)} title="Remove: media won't sound on this bus">
                      <Trash2 size={13} />
                    </button>
                  </div>
                  <p className="muted small">Videos and audio from Media whose folder plays on this bus.</p>
                  <Meter levels={meters.input_levels?.[number - 1]?.[k] ?? [0, 0]} vertical={false} length="fill" />
                </div>
              ) : (
              <div className="bus-tap" key={k}>
                <div className="bus-tap-head">
                  {multi ? (
                    <input
                      className="input"
                      value={input.name ?? ""}
                      maxLength={40}
                      placeholder={`Input ${k + 1} name`}
                      onChange={(e) => set("inputs", k, { ...input, name: e.target.value })}
                    />
                  ) : (
                    <strong>Input</strong>
                  )}
                  <Knob value={input.gain_db} min={-20} max={40} size={34} label="Gain" onChange={(gain_db) => set("inputs", k, { ...input, gain_db })} />
                  <button className="icon-btn" onClick={() => remove("inputs", k)} title="Remove this input">
                    <Trash2 size={13} />
                  </button>
                </div>
                <TapEditor
                  side="input"
                  tap={input}
                  view={view}
                  devices={devices}
                  error={inputError(input.device_id)}
                  onChange={(t) => set("inputs", k, { ...input, ...t })}
                  onRename={multi ? (id) => void rename(id) : undefined}
                />
                <Meter levels={(multi ? meters.input_levels?.[number - 1]?.[k] : meters.inputs[number - 1]) ?? [0, 0]} vertical={false} length="fill" />
              </div>
              ),
            )}
            {!bus.inputs.length && <p className="muted small">{apps ? "No input." : "No input device. Media players routed to this bus still play on it."}</p>}
            {bus.inputs.length < maxInputs && (
              <div className="bus-add-row">
                <button
                  className="btn btn-small bus-add-tap"
                  onClick={() => {
                    const t = newTap(devices, "input", bus.inputs.filter((i) => !isMedia(i)));
                    if (t) setBus({ ...bus, inputs: [...bus.inputs, { ...t, gain_db: 0 }] });
                  }}
                >
                  <Plus size={13} /> Add input
                </button>
                {apps && !bus.inputs.some(isMedia) && (
                  <button
                    className="btn btn-small bus-add-tap"
                    onClick={() => setBus({ ...bus, inputs: [...bus.inputs, { device_id: "", mode: "mono", channels: [], gain_db: 0, kind: "media" }] })}
                    title="Videos and audio from Media"
                  >
                    <MEDIA_ICON size={13} /> Media
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="bus-settings-col">
            <h3 className="section-title">
              <span>
                <ArrowUpFromLine size={13} /> Outputs
              </span>
            </h3>
            {bus.outputs.map((output, k) => {
              const app = APP_OUTPUTS.find((a) => a.kind === output.kind);
              if (app && isAppOutput(output))
                return (
                  <div className="bus-tap app" key={k}>
                    <div className="bus-tap-head">
                      <strong className="bus-tap-app">
                        <app.icon size={14} /> {app.label}
                      </strong>
                      <button className="icon-btn" onClick={() => remove("outputs", k)} title={`Remove: the ${app.label.toLowerCase()} won't get this bus`}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                    <p className="muted small">{app.hint}.</p>
                    <div className="bus-tap-volume">
                      <span className="muted small">Volume</span>
                      <Fader value={output.volume_db} onChange={(volume_db) => set("outputs", k, { ...output, volume_db })} />
                    </div>
                    <Meter levels={meters.output_levels?.[number - 1]?.[k] ?? [0, 0]} vertical={false} length="fill" />
                  </div>
                );
              return (
              <div className="bus-tap" key={k}>
                <div className="bus-tap-head">
                  <strong>{bus.outputs.length > 1 ? `Output ${k + 1}` : "Output"}</strong>
                  <button className="icon-btn" onClick={() => remove("outputs", k)} title="Remove this output">
                    <Trash2 size={13} />
                  </button>
                </div>
                <TapEditor
                  side="output"
                  tap={output}
                  view={view}
                  devices={devices}
                  error={outputError(output.device_id)}
                  onChange={(t) => set("outputs", k, { ...output, ...t })}
                  onRename={multi ? (id) => void rename(id) : undefined}
                />
                <div className="bus-tap-volume">
                  <span className="muted small">Volume</span>
                  <Fader
                    value={output.volume_db}
                    onChange={(volume_db) =>
                      // Older servers have one fader for every output.
                      setBus((b) => ({ ...b, outputs: b.outputs.map((x, j) => (j === k || !multi ? { ...x, volume_db } : x)) }))
                    }
                  />
                </div>
              </div>
              );
            })}
            {!bus.outputs.length && <p className="muted small">{apps ? "No output." : "Nothing plays this bus on a device (the stream can still use it)."}</p>}
            {bus.outputs.length < MAX_TAPS && (
              <div className="bus-add-row">
                <button
                  className="btn btn-small bus-add-tap"
                  onClick={() => {
                    const t = newTap(devices, "output", bus.outputs.filter((o) => !isAppOutput(o)));
                    if (t) setBus({ ...bus, outputs: [...bus.outputs, { ...t, volume_db: multi ? 0 : (bus.outputs[0]?.volume_db ?? 0) }] });
                  }}
                  title="Each output gets the whole mix"
                >
                  <Plus size={13} /> Add output
                </button>
                {apps &&
                  APP_OUTPUTS.filter((a) => !bus.outputs.some((o) => o.kind === a.kind)).map((a) => {
                    // The stream and the recording take one bus: adding them here moves them.
                    const elsewhere = a.kind !== "phones" ? view.config.buses.findIndex((b, i) => i !== number - 1 && b.outputs.some((o) => o.kind === a.kind)) : -1;
                    return (
                      <button
                        key={a.kind}
                        className="btn btn-small bus-add-tap"
                        onClick={() => setBus({ ...bus, outputs: [...bus.outputs, { device_id: "", mode: "mono", channels: [], volume_db: 0, kind: a.kind }] })}
                        title={elsewhere >= 0 ? `${a.hint}. Moves it from bus ${elsewhere + 1}.` : a.hint}
                      >
                        <a.icon size={13} /> {a.label}
                      </button>
                    );
                  })}
              </div>
            )}
            <div className="bus-settings-level">
              <span className="muted small">Bus level</span>
              <Meter levels={meters.buses[number - 1]} vertical={false} length="fill" />
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
