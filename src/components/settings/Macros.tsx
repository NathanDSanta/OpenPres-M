import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Copy,
  Keyboard,
  Play,
  Plus,
  Presentation,
  Square,
  Trash2,
  X,
} from "lucide-react";
import {
  audioApi,
  devicesApi,
  libraryApi,
  liveApi,
  macrosApi,
  markChanged,
  mediaApi,
  screensApi,
  themesApi,
  timersApi,
  useLive,
} from "@/api";
import Select, { type SelectOption } from "@/components/ui/Select";
import { Toggle } from "@/components/ui/Toggle";
import { Recorder } from "@/components/settings/Keybindings";
import { saveLabel, useAutosave } from "@/hooks/useAutosave";
import { CLEAR_LAYERS } from "@/lib/clearLayers";
import { DEFAULT_KEYBINDS, prettyCombo } from "@/lib/commands";
import {
  busName,
  copyName,
  describeStep,
  MACRO_COLORS,
  MACRO_ICONS,
  describeTrigger,
  macroIcon,
  macroStarts,
  MOVE_LAYERS,
  newStep,
  PRESENTATION_EVENTS,
  stepComplete,
  stepLook,
  STEP_TYPES,
  type MacroData,
} from "@/lib/macros";
import { newId } from "@/lib/scene/defaults";
import { useApp } from "@/state/AppContext";
import { notifyError, useDialogs } from "@/state/Dialogs";
import type { Macro, MacroRun, MacroStep, MacroStepType, MacroTrigger, MacrosStatus, PresentationEvent, Service } from "@/types";
import "@/styles/Macros.css";

const BUSES = 16;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Everything the steps and triggers can point at. */
function useMacroData(): MacroData {
  const { data } = useLive(
    async () => {
      const safe = async <T,>(p: Promise<T>, fallback: T) => {
        try {
          return await p;
        } catch {
          return fallback;
        }
      };
      const [libraries, presentations, clearGroups, props, cameras, folders, audio, timers, screens, presets, services] = await Promise.all([
        safe(libraryApi.listLibraries(), []),
        safe(libraryApi.listAllPresentations(), []),
        safe(liveApi.clearGroups().then((f) => f.groups), []),
        safe(themesApi.list("props"), []),
        safe(devicesApi.listVideo(), []),
        safe(mediaApi.playlists(), []),
        safe(audioApi.get(), null),
        safe(timersApi.list(), []),
        safe(screensApi.list(), []),
        safe(screensApi.presets().then((f) => f.presets), []),
        safe(timersApi.services(), []),
      ]);
      return { libraries, presentations, clearGroups, props, cameras, folders, audio, timers, screens, presets, services };
    },
    [],
    ["libraries", "presentations", "clear-groups", "themes", "devices", "media", "audio", "timers", "services", "screens", "screen-presets"],
  );
  return data ?? { libraries: [], presentations: [], clearGroups: [], props: [], cameras: [], folders: [], audio: null, timers: [], screens: [], presets: [], services: [] };
}

const runLabel = (run: MacroRun) => {
  const at = new Date(run.at_ms);
  const today = new Date().toDateString() === at.toDateString();
  const time = at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return today ? `Today ${time}` : `${at.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })} ${time}`;
};

function serviceLabel(s: Service): { label: string; hint: string } {
  if (s.date) {
    const d = new Date(`${s.date}T00:00`);
    return { label: s.name, hint: `${d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })} ${s.start}` };
  }
  return { label: s.name, hint: `${s.days.map((d) => DAYS[d]).join(", ")} ${s.start}` };
}

// ---------- one step ----------

function StepFields({ step, data, onChange }: { step: MacroStep; data: MacroData; onChange: (step: MacroStep) => void }) {
  switch (step.type) {
    case "wait":
      return (
        <>
          <input
            className="input macro-num"
            type="number"
            min={0}
            max={3600}
            step={0.5}
            value={step.seconds}
            onChange={(e) => onChange({ ...step, seconds: Math.min(3600, Math.max(0, Number(e.target.value) || 0)) })}
          />
          <span className="muted small">seconds</span>
        </>
      );
    case "present": {
      const options: SelectOption[] = [...data.presentations]
        .sort((a, b) => a.title.localeCompare(b.title))
        .map((p) => ({ value: p.id, label: p.title, group: p.library_name }));
      return <Select value={step.presentation_id || null} placeholder="Choose a song or presentation…" options={options} searchable onChange={(presentation_id) => onChange({ ...step, presentation_id })} />;
    }
    case "next":
    case "previous":
      return <Select value={step.layer} options={MOVE_LAYERS} onChange={(layer) => onChange({ ...step, layer })} />;
    case "bible":
      return <input className="input" placeholder="John 3:16" value={step.reference} maxLength={80} onChange={(e) => onChange({ ...step, reference: e.target.value })} />;
    case "clear":
      return (
        <div className="clear-group-layers">
          {CLEAR_LAYERS.map(({ layer, label, icon: L }) => {
            const on = step.layers.includes(layer);
            const layers = on ? step.layers.filter((x) => x !== layer) : CLEAR_LAYERS.map((x) => x.layer).filter((x) => x === layer || step.layers.includes(x));
            return (
              <button key={layer} className={`chip clear-layer-chip${on ? " on" : ""}`} aria-pressed={on} onClick={() => onChange({ ...step, layers })}>
                <L size={12} /> {label}
              </button>
            );
          })}
        </div>
      );
    case "clear_group":
      return (
        <Select
          value={step.group_id || null}
          placeholder="Choose a clear group…"
          options={data.clearGroups.map((g) => ({ value: g.id, label: g.name }))}
          onChange={(group_id) => onChange({ ...step, group_id })}
        />
      );
    case "prop":
      return (
        <>
          <Select value={step.show ? "show" : "hide"} className="macro-verb" options={[{ value: "show", label: "Show" }, { value: "hide", label: "Hide" }]} onChange={(v) => onChange({ ...step, show: v === "show" })} />
          <Select
            value={step.design_id ? `${step.theme_id}:${step.design_id}` : null}
            placeholder="Choose a prop…"
            options={data.props.flatMap((t) => t.designs.map((d) => ({ value: `${t.id}:${d.id}`, label: d.name, group: t.name })))}
            onChange={(v) => {
              const [theme_id, design_id] = v.split(":");
              onChange({ ...step, theme_id, design_id });
            }}
          />
        </>
      );
    case "camera":
      return (
        <Select
          value={step.device_id ?? ""}
          options={[...data.cameras.map((c) => ({ value: c.id, label: c.name })), { value: "", label: "Nothing (clear the layer)" }]}
          onChange={(v) => onChange({ ...step, device_id: v || null })}
        />
      );
    case "media_folder":
      return (
        <Select
          value={step.playlist_id || null}
          placeholder="Choose a media folder…"
          options={data.folders.map((f) => ({ value: f.id, label: f.name, hint: f.kind === "audio" ? "audio" : f.kind === "video" ? "video" : "pictures" }))}
          onChange={(playlist_id) => onChange({ ...step, playlist_id, audio: data.folders.find((f) => f.id === playlist_id)?.kind === "audio" })}
        />
      );
    case "mute":
      return (
        <>
          <Select value={step.muted ? "mute" : "unmute"} className="macro-verb" options={[{ value: "mute", label: "Mute" }, { value: "unmute", label: "Unmute" }]} onChange={(v) => onChange({ ...step, muted: v === "mute" })} />
          <Select
            value={String(step.bus)}
            options={Array.from({ length: BUSES }, (_, i) => ({ value: String(i + 1), label: busName(data, i + 1), hint: `bus ${i + 1}` }))}
            onChange={(v) => onChange({ ...step, bus: Number(v) })}
          />
        </>
      );
    case "timer":
      return (
        <>
          <Select
            value={step.action}
            className="macro-verb"
            options={[
              { value: "start", label: "Start" },
              { value: "pause", label: "Pause" },
              { value: "reset", label: "Reset" },
            ]}
            onChange={(action) => onChange({ ...step, action })}
          />
          <Select value={step.timer_id || null} placeholder="Choose a timer…" options={data.timers.map((t) => ({ value: t.id, label: t.name }))} onChange={(timer_id) => onChange({ ...step, timer_id })} />
        </>
      );
    case "screen_preset":
      return (
        <>
          <Select value={step.screen_id || null} placeholder="Choose a screen…" options={data.screens.map((s) => ({ value: s.id, label: s.name }))} onChange={(screen_id) => onChange({ ...step, screen_id })} />
          <span className="muted small">to</span>
          <Select value={step.preset_id || null} placeholder="Choose a preset…" options={data.presets.map((p) => ({ value: p.id, label: p.name }))} onChange={(preset_id) => onChange({ ...step, preset_id })} />
        </>
      );
    case "stream":
      return (
        <Select
          value={step.start ? "start" : "stop"}
          options={[
            { value: "start", label: "Start streaming / recording" },
            { value: "stop", label: "Stop streaming / recording" },
          ]}
          onChange={(v) => onChange({ ...step, start: v === "start" })}
        />
      );
    case "power":
      return (
        <Select
          value={step.power}
          options={[
            { value: "active", label: "On (active)" },
            { value: "standby", label: "Standby: nothing on screen" },
          ]}
          onChange={(power) => onChange({ ...step, power })}
        />
      );
  }
}

const STEP_OPTIONS: SelectOption<MacroStepType>[] = STEP_TYPES.map((t) => ({ value: t.type, label: t.label, group: t.group }));

// ---------- one trigger ----------

/** `slides`: the server can wait for a library or the first or last slide. */
function TriggerFields({ trigger, data, slides, onChange }: { trigger: MacroTrigger; data: MacroData; slides: boolean; onChange: (t: MacroTrigger) => void }) {
  if (trigger.type === "service") {
    return (
      <>
        <CalendarClock size={14} className="macro-trigger-icon" />
        <input
          className="input macro-num"
          type="number"
          min={0}
          max={1440}
          value={trigger.minutes_before}
          onChange={(e) => onChange({ ...trigger, minutes_before: Math.min(1440, Math.max(0, Math.round(Number(e.target.value) || 0))) })}
        />
        <span className="muted small">{trigger.minutes_before ? "minutes before" : "minutes before (when it starts)"}</span>
        <Select
          value={trigger.service_id ?? ""}
          options={[{ value: "", label: "Any service" }, ...data.services.map((s) => ({ value: s.id, ...serviceLabel(s), group: s.date ? "Special services" : "Every week" }))]}
          onChange={(v) => onChange({ ...trigger, service_id: v || null })}
        />
      </>
    );
  }
  // "lib:<id>": any presentation of that library.
  const options: SelectOption[] = [
    { value: "", label: "Any song or presentation" },
    ...(slides ? data.libraries.map((l) => ({ value: `lib:${l.id}`, label: `Any of ${l.name}`, group: "Libraries" })) : []),
    ...[...data.presentations].sort((a, b) => a.title.localeCompare(b.title)).map((p) => ({ value: p.id, label: p.title, group: p.library_name })),
  ];
  const value = trigger.presentation_id ?? (trigger.library_id ? `lib:${trigger.library_id}` : "");
  const events = (Object.keys(PRESENTATION_EVENTS) as PresentationEvent[]).filter((e) => slides || e === "begins" || e === "ends" || e === trigger.when);
  return (
    <>
      <Presentation size={14} className="macro-trigger-icon" />
      <span className="muted small">When</span>
      <Select
        value={value}
        options={options}
        searchable
        onChange={(v) => onChange({ ...trigger, presentation_id: v && !v.startsWith("lib:") ? v : null, library_id: v.startsWith("lib:") ? v.slice(4) : null })}
      />
      <Select value={trigger.when} className={`macro-verb${slides ? " wide" : ""}`} options={events.map((e) => ({ value: e, label: PRESENTATION_EVENTS[e] }))} onChange={(when) => onChange({ ...trigger, when })} />
    </>
  );
}

// ---------- the flow ----------

/** One step as a block: its icon and colour, what it does in a few words; opened to change it. */
function StepCard({
  step,
  n,
  data,
  open,
  readOnly,
  first,
  last,
  onToggle,
  onChange,
  onMove,
  onRemove,
}: {
  step: MacroStep;
  n: number;
  data: MacroData;
  open: boolean;
  readOnly: boolean;
  first: boolean;
  last: boolean;
  onToggle: () => void;
  onChange: (s: MacroStep) => void;
  onMove: (d: number) => void;
  onRemove: () => void;
}) {
  const { icon: I, color } = stepLook(step);
  const kind = STEP_TYPES.find((t) => t.type === step.type)?.label ?? step.type;
  const text = stepComplete(step) ? describeStep(step, data) : `${kind}…`;
  const wait = step.type === "wait";
  return (
    <li className={`macro-block${wait ? " wait" : ""}${open ? " open" : ""}`} style={{ ["--kind" as string]: color }}>
      <button className="macro-block-head" onClick={onToggle} disabled={readOnly} aria-expanded={open} title={readOnly ? undefined : open ? "Close" : "Change"}>
        <span className="macro-block-n">{n}</span>
        <span className="macro-block-icon">
          <I size={wait ? 13 : 16} />
        </span>
        <span className="macro-block-text">{text}</span>
        {!readOnly && <ChevronDown size={14} className="macro-block-chevron" />}
      </button>
      {open && !readOnly && (
        <div className="macro-block-body">
          <Select value={step.type} options={STEP_OPTIONS} onChange={(type) => onChange(newStep(type, data))} className="macro-step-type" />
          <div className="macro-step-fields">
            <StepFields step={step} data={data} onChange={onChange} />
          </div>
          <div className="macro-step-actions">
            <button className="icon-btn" disabled={first} onClick={() => onMove(-1)} title="Move up">
              <ArrowUp size={13} />
            </button>
            <button className="icon-btn" disabled={last} onClick={() => onMove(1)} title="Move down">
              <ArrowDown size={13} />
            </button>
            <button className="icon-btn" onClick={onRemove} title="Remove step">
              <Trash2 size={13} />
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

/** The kinds of step, as tiles, to add one. */
function StepPalette({ onPick, onClose }: { onPick: (type: MacroStepType) => void; onClose: () => void }) {
  return (
    <div className="macro-palette">
      {STEP_TYPES.map((t) => {
        const { icon: I, color } = stepLook({ type: t.type });
        return (
          <button key={t.type} className="macro-tile" style={{ ["--kind" as string]: color }} onClick={() => onPick(t.type)}>
            <I size={15} />
            <span>{t.label}</span>
          </button>
        );
      })}
      <button className="macro-tile cancel" onClick={onClose}>
        <X size={15} />
        <span>Cancel</span>
      </button>
    </div>
  );
}

// ---------- one macro ----------

function MacroEditor({
  macro,
  data,
  status,
  saved,
  readOnly,
  onChange,
  onDuplicate,
  onDelete,
}: {
  macro: Macro;
  data: MacroData;
  status: MacrosStatus | null;
  /** Whether the server has this version (it can only run what it has). */
  saved: boolean;
  /** Shown, run, not changed. */
  readOnly: boolean;
  onChange: (m: Macro) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const { ui, saveUi } = useApp();
  // A macro's shortcuts are shared by every manager (each can still change its own).
  const keybinds = ui.keybinds ?? DEFAULT_KEYBINDS;
  const { confirm } = useDialogs();
  const [recording, setRecording] = useState(false);
  // The step or trigger opened to change it ("s3", "t0"), and what's being added.
  const [opened, setOpened] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [looks, setLooks] = useState(false);
  const toggle = (key: string) => setOpened(opened === key ? null : key);
  const commandId = `macro.run:${macro.id}`;
  const combos = Object.entries(keybinds)
    .filter(([, id]) => id === commandId)
    .map(([combo]) => combo);
  const running = status?.running.includes(macro.id) ?? false;
  const runs = (status?.recent ?? []).filter((r) => r.macro_id === macro.id).slice(0, 5);
  const Icon = macroIcon(macro.icon);
  const on = macro.enabled !== false;

  const setSteps = (steps: MacroStep[]) => onChange({ ...macro, steps });
  const setTriggers = (triggers: MacroTrigger[]) => onChange({ ...macro, triggers });
  const move = (i: number, d: number) => {
    const steps = [...macro.steps];
    const [s] = steps.splice(i, 1);
    steps.splice(i + d, 0, s);
    setSteps(steps);
    setOpened(`s${i + d}`);
  };

  const assign = async (combo: string | null) => {
    setRecording(false);
    if (!combo) return;
    const taken = keybinds[combo];
    if (taken && taken !== commandId) {
      if (!(await confirm({ title: `${prettyCombo(combo)} is used`, message: `It already runs “${taken}”. Use it for this macro instead?`, confirmLabel: "Reassign" }))) return;
    }
    void saveUi({ ...ui, keybinds: { ...keybinds, [combo]: commandId } }).catch(notifyError);
  };
  const unassign = (combo: string) => {
    const next = { ...keybinds };
    delete next[combo];
    void saveUi({ ...ui, keybinds: next }).catch(notifyError);
  };

  return (
    <div className="macro-editor" style={{ ["--group" as string]: macro.color }}>
      <div className="macro-head">
        <button className="clear-group-badge macro-badge" disabled={readOnly} onClick={() => setLooks(!looks)} title={readOnly ? undefined : "Icon and colour"} aria-expanded={looks}>
          <Icon size={18} />
        </button>
        <input className="input macro-name" value={macro.name} maxLength={40} readOnly={readOnly} onChange={(e) => onChange({ ...macro, name: e.target.value })} aria-label="Name" />
        <div className="macro-head-actions">
          {status?.can_disable && (
            <label className={`macro-switch${on ? "" : " off"}`} title={on ? "It starts by itself. Switch it off to only run it by hand." : "Off: it only runs when it's run. Its settings are kept."}>
              <Toggle checked={on} disabled={readOnly} onChange={(enabled) => onChange({ ...macro, enabled })} small />
              {on ? "On" : "Off"}
            </label>
          )}
          {running ? (
            <button className="btn btn-small" onClick={() => void macrosApi.stop(macro.id).then(markChanged).catch(notifyError)}>
              <Square size={13} /> Stop
            </button>
          ) : (
            <button
              className="btn btn-small btn-primary"
              disabled={!saved || !macro.steps.length}
              title={!saved ? "Saving…" : !macro.steps.length ? "Add a step first" : "Run it now"}
              onClick={() => void macrosApi.run(macro.id).then(markChanged).catch(notifyError)}
            >
              <Play size={13} /> Run
            </button>
          )}
          {!readOnly && (
            <>
              <button className="icon-btn" onClick={onDuplicate} title="Duplicate">
                <Copy size={14} />
              </button>
              <button className="icon-btn" onClick={onDelete} title="Delete">
                <Trash2 size={14} />
              </button>
            </>
          )}
        </div>
      </div>
      <fieldset className="macro-fields" disabled={readOnly}>
        {!readOnly && looks && (
          <div className="macro-looks">
            <div className="clear-group-icons" role="radiogroup" aria-label="Icon">
              {Object.entries(MACRO_ICONS).map(([name, I]) => (
                <button key={name} className={`icon-btn${macro.icon === name ? " active" : ""}`} onClick={() => onChange({ ...macro, icon: name })} title={name} role="radio" aria-checked={macro.icon === name}>
                  <I size={14} />
                </button>
              ))}
            </div>
            <div className="macro-colors" role="radiogroup" aria-label="Colour">
              {MACRO_COLORS.map((c) => (
                <button key={c} className={`macro-color${macro.color.toUpperCase() === c ? " active" : ""}`} style={{ background: c }} onClick={() => onChange({ ...macro, color: c })} title={c} role="radio" aria-checked={macro.color.toUpperCase() === c} />
              ))}
              <input className="group-class-color" type="color" value={macro.color.slice(0, 7)} onChange={(e) => onChange({ ...macro, color: e.target.value.toUpperCase() })} title="Another colour" />
            </div>
          </div>
        )}

        <h3 className="macro-section">Starts</h3>
        <div className={`macro-starts${on ? "" : " off"}`}>
          {macro.triggers.map((t, i) => {
            const key = `t${i}`;
            const TI = t.type === "service" ? CalendarClock : Presentation;
            return (
              <div key={i} className={`macro-start${opened === key ? " open" : ""}`}>
                <button className="macro-start-head" onClick={() => toggle(key)} disabled={readOnly} aria-expanded={opened === key}>
                  <TI size={14} />
                  <span>{describeTrigger(t, data)}</span>
                  {!readOnly && <ChevronDown size={13} className="macro-block-chevron" />}
                </button>
                {opened === key && !readOnly && (
                  <div className="macro-trigger">
                    <TriggerFields trigger={t} data={data} slides={!!status?.slide_triggers} onChange={(next) => setTriggers(macro.triggers.map((x, j) => (j === i ? next : x)))} />
                    <button
                      className="icon-btn"
                      onClick={() => {
                        setTriggers(macro.triggers.filter((_, j) => j !== i));
                        setOpened(null);
                      }}
                      title="Remove"
                    >
                      <Trash2 size={13} />
                    </button>
                    {t.type === "service" && <p className="muted small macro-note">It runs once for each service, and never for a service that has already begun.</p>}
                  </div>
                )}
              </div>
            );
          })}
          {!macro.triggers.length && (
            <div className="macro-start">
              <span className="macro-start-head static">
                <Play size={14} /> When it's run
              </span>
            </div>
          )}
          {!readOnly && macro.triggers.length < 8 && (
            <>
              <button
                className="macro-start-add"
                onClick={() => {
                  setTriggers([...macro.triggers, { type: "service", service_id: null, minutes_before: 30 }]);
                  setOpened(`t${macro.triggers.length}`);
                }}
              >
                <Plus size={13} /> Before a service
              </button>
              <button
                className="macro-start-add"
                onClick={() => {
                  setTriggers([...macro.triggers, { type: "presentation", presentation_id: null, when: "begins" }]);
                  setOpened(`t${macro.triggers.length}`);
                }}
              >
                <Plus size={13} /> {status?.slide_triggers ? "On a presentation" : "When a presentation goes live"}
              </button>
            </>
          )}
        </div>

        <h3 className="macro-section">Does</h3>
        {macro.steps.length ? (
          <ol className="macro-flow">
            {macro.steps.map((step, i) => (
              <StepCard
                key={i}
                step={step}
                n={i + 1}
                data={data}
                open={opened === `s${i}`}
                readOnly={readOnly}
                first={i === 0}
                last={i === macro.steps.length - 1}
                onToggle={() => toggle(`s${i}`)}
                onChange={(s) => setSteps(macro.steps.map((x, j) => (j === i ? s : x)))}
                onMove={(d) => move(i, d)}
                onRemove={() => {
                  setSteps(macro.steps.filter((_, j) => j !== i));
                  setOpened(null);
                }}
              />
            ))}
          </ol>
        ) : (
          <p className="muted small">{readOnly ? "Nothing yet." : "Nothing yet. Add what it should do, in order."}</p>
        )}
        {!readOnly &&
          macro.steps.length < 50 &&
          (adding ? (
            <StepPalette
              onPick={(type) => {
                setSteps([...macro.steps, newStep(type, data)]);
                setOpened(`s${macro.steps.length}`);
                setAdding(false);
              }}
              onClose={() => setAdding(false)}
            />
          ) : (
            <button className="macro-start-add macro-add-step" onClick={() => setAdding(true)}>
              <Plus size={13} /> Add a step
            </button>
          ))}

        <h3 className="macro-section">Shortcut and Stream Deck</h3>
        <div className="macro-shortcut">
          <Keyboard size={14} className="macro-trigger-icon" />
          {combos.map((combo) => (
            <span key={combo} className="kb-key">
              <kbd>{prettyCombo(combo)}</kbd>
              {!readOnly && (
                <button className="icon-btn" onClick={() => unassign(combo)} title="Remove shortcut">
                  <X size={11} />
                </button>
              )}
            </span>
          ))}
          {readOnly ? (
            !combos.length && <span className="muted small">No shortcut</span>
          ) : recording ? (
            <Recorder onDone={(combo) => void assign(combo)} />
          ) : (
            <button className="btn btn-small" onClick={() => setRecording(true)}>
              <Plus size={13} /> {combos.length ? "Another shortcut" : "Set a shortcut"}
            </button>
          )}
        </div>
        <p className="muted small">
          Shortcuts set here work on every manager. It's also in the Macros widget and the command bar, and on the Stream Deck: put the OpenPres <b>Macro</b> action on a key and choose “{macro.name.trim() || "this macro"}”. The key shows this icon and colour.
        </p>
      </fieldset>

      {runs.length > 0 && (
        <details className="macro-log">
          <summary className="macro-section">Log</summary>
          <ul className="macro-runs">
            {runs.map((r) => (
              <li key={r.run_id} className={r.errors.length ? "failed" : ""}>
                {r.errors.length ? <CircleAlert size={13} /> : <CheckCircle2 size={13} />}
                <span className="macro-run-when">{runLabel(r)}</span>
                <span className="macro-run-why">{r.why}</span>
                <span className="macro-run-result">{!r.finished ? (running ? "Running…" : "Didn't finish") : r.stopped ? "Stopped" : r.errors.length ? r.errors.join(" · ") : "Done"}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

// ---------- the tab ----------

/**
 * Macros: steps the server runs in order, from a button or by themselves. Everyone sees and
 * runs them; only the admin changes them (`readOnly` otherwise). `actions`: next to the title.
 */
export default function MacrosTab({ readOnly = false, actions }: { readOnly?: boolean; actions?: ReactNode }) {
  const { data } = useLive(() => macrosApi.list(), [], ["macros"]);
  const { data: status } = useLive(() => macrosApi.status(), [], ["macros"]);
  const macroData = useMacroData();
  const { ui, saveUi } = useApp();
  const keybinds = ui.keybinds ?? DEFAULT_KEYBINDS;
  const { confirm } = useDialogs();
  const [draft, setDraft] = useState<Macro[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    if (data && draft === null) {
      setDraft(data.macros);
      setSelected(data.macros[0]?.id ?? null);
    }
  }, [data, draft]);
  // A macro with a step still to choose isn't saved until it's chosen.
  const valid = draft?.every((m) => m.name.trim() && m.steps.every(stepComplete)) ?? false;
  const state = useAutosave("macros", valid && !readOnly ? draft : null, (macros) => macrosApi.save({ macros }));
  const savedJson = useMemo(() => new Map((data?.macros ?? []).map((m) => [m.id, JSON.stringify(m)])), [data]);
  if (!draft || !data) return <div className="empty">Loading…</div>;
  // Read only: always what the server has (someone may be changing it).
  const list = readOnly ? data.macros : draft;

  const current = list.find((m) => m.id === selected) ?? null;
  const update = (m: Macro) => setDraft(draft.map((x) => (x.id === m.id ? m : x)));
  const add = (m: Macro, after?: string) => {
    const at = after ? draft.findIndex((x) => x.id === after) + 1 : draft.length;
    setDraft([...draft.slice(0, at), m, ...draft.slice(at)]);
    setSelected(m.id);
  };
  const remove = async (m: Macro) => {
    if (!(await confirm({ title: `Delete “${m.name}”?`, message: "Its shortcuts and Stream Deck keys stop working.", confirmLabel: "Delete", danger: true }))) return;
    const i = draft.findIndex((x) => x.id === m.id);
    const rest = draft.filter((x) => x.id !== m.id);
    setDraft(rest);
    setSelected(rest[Math.min(i, rest.length - 1)]?.id ?? null);
    const combos = Object.entries(keybinds).filter(([, id]) => id === `macro.run:${m.id}`);
    if (combos.length) {
      const next = { ...keybinds };
      for (const [combo] of combos) delete next[combo];
      void saveUi({ ...ui, keybinds: next }).catch(notifyError);
    }
  };

  return (
    <div className="settings-stack">
      <section className="card">
        <h2 className="card-title">
          Macros
          <div className="page-actions">
            {readOnly ? null : valid ? saveLabel(state) && <span className={`save-state${state.status === "error" ? " error" : ""}`}>{saveLabel(state)}</span> : <span className="save-state error">Choose what each step does to save</span>}
            {!readOnly && (
            <button
              className="btn btn-small"
              disabled={draft.length >= 64}
              onClick={() => {
                const names = draft.map((m) => m.name);
                const name = names.some((n) => n.trim().toLowerCase() === "macro") ? copyName("Macro", names) : "Macro";
                add({ id: newId(), name, icon: "Zap", color: MACRO_COLORS[draft.length % MACRO_COLORS.length], steps: [], triggers: [] });
              }}
            >
              <Plus size={14} /> New macro
            </button>
            )}
            {actions}
          </div>
        </h2>
        <p className="muted small">
          Several steps in a row (present a song, show a prop, unmute a bus, wait, start the stream…) from one button, a shortcut or a Stream Deck key, or by themselves before a service or when a
          presentation goes live. Anyone can run them; only the admin changes them.
        </p>
        {list.length ? (
          <div className="macros-layout">
            <div className="macro-list" role="listbox" aria-label="Macros">
              {list.map((m) => {
                const I = macroIcon(m.icon);
                const running = status?.running.includes(m.id);
                return (
                  <div
                    key={m.id}
                    className={`macro-item${m.id === selected ? " active" : ""}${m.enabled === false ? " off" : ""}`}
                    style={{ ["--group" as string]: m.color }}
                    onClick={() => setSelected(m.id)}
                    onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setSelected(m.id))}
                    tabIndex={0}
                    role="option"
                    aria-selected={m.id === selected}
                    title={m.steps.map((s) => describeStep(s, macroData)).join(" → ")}
                  >
                    <span className="clear-group-badge">
                      <I size={15} />
                    </span>
                    <span className="macro-item-text">
                      <span className="macro-item-name">
                        {m.name || "Untitled"}
                        {running && <span className="macro-running-dot" title="Running" />}
                      </span>
                      <span className="macro-item-steps" aria-hidden>
                        {m.steps.slice(0, 12).map((st, i) => {
                          const { icon: SI, color } = stepLook(st);
                          return <SI key={i} size={11} style={{ color }} />;
                        })}
                        {m.steps.length > 12 && <span>+{m.steps.length - 12}</span>}
                      </span>
                      <span className="macro-item-summary">{macroStarts(m, macroData)}</span>
                    </span>
                    {status?.can_disable && (m.triggers.length > 0 || m.enabled === false) && (
                      <Toggle
                        checked={m.enabled !== false}
                        disabled={readOnly}
                        small
                        title={m.enabled === false ? "Off: it only runs when it's run" : "On: it also starts by itself"}
                        onChange={(enabled) => update({ ...m, enabled })}
                      />
                    )}
                  </div>
                );
              })}
            </div>
            {current && (
              <MacroEditor
                macro={current}
                data={macroData}
                status={status ?? null}
                saved={savedJson.get(current.id) === JSON.stringify(current)}
                readOnly={readOnly}
                onChange={update}
                onDuplicate={() => add({ ...current, id: newId(), name: copyName(current.name, draft.map((m) => m.name)) }, current.id)}
                onDelete={() => void remove(current)}
              />
            )}
          </div>
        ) : (
          <div className="empty">No macros yet.</div>
        )}
      </section>
    </div>
  );
}
