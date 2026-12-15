import { Copy, Plus, Star, Trash2 } from "lucide-react";
import Select from "@/components/ui/Select";
import type { Arrangement } from "@/types";

interface ArrangementToolbarProps {
  arrangements: Arrangement[];
  selectedArrangement: string;
  saving: boolean;
  onSelect: (name: string) => void;
  onCreate: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  /** The arrangement songs start with when none is chosen (unset: the server can't say). */
  presenting?: string;
  onMakeDefault?: () => void;
}

export function ArrangementToolbar({
  arrangements,
  selectedArrangement,
  saving,
  onSelect,
  onCreate,
  onDuplicate,
  onDelete,
  presenting,
  onMakeDefault,
}: ArrangementToolbarProps) {
  return (
    <div className="arrangement-toolbar">
      <div className="arrangement-select">
        <Select
          small
          value={selectedArrangement}
          disabled={saving || arrangements.length === 0}
          options={arrangements.map((a) => ({ value: a.name, label: `${a.name === "default" ? "Default (as written)" : a.name}${a.name === presenting ? " ★" : ""}` }))}
          onChange={onSelect}
        />
      </div>

      {presenting !== undefined && (
        <button
          type="button"
          className={`arrangement-icon-button${selectedArrangement === presenting ? " active" : ""}`}
          onClick={onMakeDefault}
          disabled={saving || !selectedArrangement}
          title={selectedArrangement === presenting ? "Presented by default" : "Present this one by default"}
          aria-label="Present this arrangement by default"
          aria-pressed={selectedArrangement === presenting}
        >
          <Star size={15} fill={selectedArrangement === presenting ? "currentColor" : "none"} />
        </button>
      )}

      <button
        type="button"
        className="arrangement-icon-button"
        onClick={onCreate}
        disabled={saving}
        title="Create arrangement"
        aria-label="Create arrangement"
      >
        <Plus size={16} />
      </button>

      <button
        type="button"
        className="arrangement-icon-button"
        onClick={onDuplicate}
        disabled={saving || arrangements.length === 0}
        title="Duplicate this arrangement"
        aria-label="Duplicate arrangement"
      >
        <Copy size={15} />
      </button>

      <button
        type="button"
        className="arrangement-icon-button"
        onClick={onDelete}
        disabled={saving || arrangements.length <= 1}
        title="Delete arrangement"
        aria-label="Delete arrangement"
      >
        <Trash2 size={15} />
      </button>
    </div>
  );
}

