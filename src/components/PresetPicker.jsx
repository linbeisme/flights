import { useEffect, useMemo, useRef, useState } from "react";
import { buildPresets, searchPresets } from "../api/searchFlow.js";

const PRESETS = buildPresets();

// Searchable picker for the 22 built-in TPE and LAX routes. Choosing one only
// fills the search form: nothing is saved, replaced, or deleted.
export default function PresetPicker({ onPick, onClose }) {
  const [query, setQuery] = useState("");
  const inputRef = useRef(null);
  const matches = useMemo(() => searchPresets(PRESETS, query), [query]);
  const groups = useMemo(() => [...new Set(matches.map((preset) => preset.group))].map((group) => [group, matches.filter((preset) => preset.group === group)]), [matches]);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-0 sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="preset-title" className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-t-lg border-2 border-ink bg-paper shadow-xl sm:rounded-lg">
        <div className="flex items-center justify-between gap-2 border-b border-line p-3">
          <h2 id="preset-title" className="font-data text-sm font-bold tracking-wide">Browse presets</h2>
          <button type="button" onClick={onClose} className="rounded border border-line bg-card px-2 py-1 text-xs hover:border-ink" aria-label="Close presets">✕</button>
        </div>
        <div className="border-b border-line p-3">
          <input ref={inputRef} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by code, city, or airport — e.g. NRT, Madrid" aria-label="Search presets" className="w-full rounded border border-line bg-card px-2 py-2 text-sm focus:border-magenta focus:outline-none" />
          <p className="mt-1.5 text-[11px] text-ink-soft">{matches.length} of {PRESETS.length} presets. Choosing one fills From and To only. Nothing is saved or replaced.</p>
        </div>
        <div className="overflow-y-auto p-3">
          {groups.map(([group, items]) => (
            <div key={group} className="mb-3 last:mb-0">
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.15em] text-heading">{group}</p>
              <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {items.map((preset) => (
                  <li key={preset.id}>
                    <button type="button" onClick={() => onPick(preset)} className="w-full rounded border border-line bg-card px-2 py-1.5 text-left hover:border-magenta" data-preset={preset.id}>
                      <span className="font-data text-sm font-semibold">{preset.origin} → {preset.destination}</span>
                      <span className="block truncate text-[10px] text-ink-soft">{preset.originName} → {preset.destinationName}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {matches.length === 0 && <p className="rounded border border-dashed border-line p-3 text-center text-xs text-ink-soft">No preset matches "{query}". Any 3-letter airport code can still be typed straight into the form.</p>}
        </div>
      </div>
    </div>
  );
}
