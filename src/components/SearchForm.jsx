import { useMemo, useState } from "react";
import { AIRPORTS, CABINS, FLEX_OPTIONS } from "../data/defaults.js";
import { nearbyPreview } from "../api/nearbyAirports.js";
import { cabinSummary, describeScope, draftToTrip, formatTripLabel, reverseDraft, summarizeSettings, withTripType } from "../api/searchFlow.js";
import FilterSidebar from "./FilterSidebar.jsx";

const AIRPORT_OPTIONS = Object.entries(AIRPORTS)
  .map(([code, airport]) => ({ code, label: `${code} — ${airport.name}` }))
  .sort((left, right) => left.code.localeCompare(right.code));

const ROUND_TRIP_FLEX_OPTIONS = FLEX_OPTIONS.filter((option) => Number(option.value) <= 3);
const LABEL = "text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-soft";
const FIELD = "w-full rounded border border-line bg-card px-2 py-2 font-data text-sm text-ink focus:border-magenta focus:outline-none";

function NearbyAirports({ draft, onChange }) {
  const trip = draftToTrip(draft, "preview");
  const enabled = trip.nearbyOrigin || trip.nearbyDestination;
  const preview = trip.origin && trip.destination ? nearbyPreview(trip) : null;
  return (
    <fieldset className="border-t border-line pt-3 md:col-span-full">
      <legend className="pr-2 text-[11px] font-semibold uppercase tracking-[0.15em] text-heading">Nearby airports</legend>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-1.5 text-xs">
          <input type="checkbox" checked={draft.nearbyOrigin} onChange={(e) => onChange({ nearbyOrigin: e.target.checked })} className="accent-magenta" />
          Nearby origin
        </label>
        <label className="flex items-center gap-1.5 text-xs">
          <input type="checkbox" checked={draft.nearbyDestination} onChange={(e) => onChange({ nearbyDestination: e.target.checked })} className="accent-magenta" />
          Nearby destination
        </label>
        <label className="flex items-center gap-1.5 text-xs">
          Radius
          <select value={draft.nearbyRadiusMiles} onChange={(e) => onChange({ nearbyRadiusMiles: Number(e.target.value) })} disabled={!enabled} aria-label="Nearby airport radius" className="rounded border border-line bg-card px-1.5 py-1 font-data text-xs disabled:opacity-40">
            <option value={25}>25 mi</option>
            <option value={50}>50 mi</option>
            <option value={100}>100 mi</option>
          </select>
        </label>
      </div>
      {enabled && preview && (
        <p className="mt-2 rounded border border-line bg-paper-deep px-2 py-1 text-[11px] text-ink-soft">
          <span className="font-semibold text-ink">Origins:</span> {preview.origins.join(", ")} · <span className="font-semibold text-ink">Destinations:</span> {preview.destinations.join(", ")} · {preview.combinations} route combination{preview.combinations === 1 ? "" : "s"}{preview.truncated ? " (capped for API protection)" : ""}
        </p>
      )}
    </fieldset>
  );
}

export default function SearchForm({
  draft, onDraftChange, filters, onFiltersChange, pax, onPaxChange,
  editingFavorite, onSearch, onSaveFavorite, onCancelEdit, onBrowsePresets, onAddToComparison,
  loading, demo, errors, searchError, notice, queueCount, serpExhausted,
}) {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const patch = (changes) => onDraftChange({ ...draft, ...changes });
  const isRoundTrip = draft.tripType === "roundtrip";
  const flexOptions = isRoundTrip ? ROUND_TRIP_FLEX_OPTIONS : FLEX_OPTIONS;
  const trip = useMemo(() => draftToTrip(draft, "preview"), [draft]);
  const summary = summarizeSettings({ filters, trip });
  const scope = useMemo(() => (trip.origin && trip.destination && trip.date && (!isRoundTrip || trip.returnDate) ? describeScope([trip]) : null), [trip, isRoundTrip]);
  const fieldError = (field) => errors.find((error) => error.field === field);
  const toggleCabin = (id) => onFiltersChange({ ...filters, cabins: filters.cabins.includes(id) ? filters.cabins.filter((x) => x !== id) : [...filters.cabins, id] });

  function submit(event) {
    event.preventDefault();
    onSearch();
  }

  return (
    <section aria-label="Search award flights" className="mx-auto max-w-[1440px] px-4 pt-5">
      <form onSubmit={submit} className="rounded-md border-2 border-ink bg-paper-deep p-3 shadow-sm sm:p-4" noValidate>
        {editingFavorite && (
          <div role="status" className="mb-3 flex flex-wrap items-center gap-2 rounded border border-warn bg-warn/10 px-3 py-2 text-xs text-ink">
            <span className="font-semibold text-warn">Editing favorite</span>
            <span className="font-data">{formatTripLabel(editingFavorite)}</span>
            <span className="text-ink-soft">Searching won't change it. Use Update favorite when you're happy with the dates.</span>
            <button type="button" onClick={onCancelEdit} className="ml-auto rounded border border-line bg-card px-2 py-1 font-semibold hover:border-ink">Cancel edit</button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.4fr)_auto_minmax(0,1.4fr)_auto]">
          <label className="flex min-w-0 flex-col gap-1">
            <span className={LABEL}>From</span>
            <input value={draft.origin} onChange={(e) => patch({ origin: e.target.value })} list="pb-airports" placeholder="e.g. TPE" aria-label="From airport (IATA code)" aria-invalid={Boolean(fieldError("origin"))} autoComplete="off" autoCapitalize="characters" className={`${FIELD} uppercase ${fieldError("origin") ? "border-magenta" : ""}`} />
          </label>
          <div className="flex items-end justify-center">
            <button type="button" onClick={() => onDraftChange(reverseDraft(draft))} className="h-[38px] w-full rounded border border-line bg-card px-3 font-data text-sm text-ink-soft hover:border-magenta hover:text-magenta lg:w-auto" title="Reverse route (swap From and To)" aria-label="Reverse route">
              <span aria-hidden="true">⇄</span><span className="ml-1.5 text-xs lg:hidden">Swap</span>
            </button>
          </div>
          <label className="flex min-w-0 flex-col gap-1">
            <span className={LABEL}>To</span>
            <input value={draft.destination} onChange={(e) => patch({ destination: e.target.value })} list="pb-airports" placeholder="e.g. NRT" aria-label="To airport (IATA code)" aria-invalid={Boolean(fieldError("destination"))} autoComplete="off" autoCapitalize="characters" className={`${FIELD} uppercase ${fieldError("destination") ? "border-magenta" : ""}`} />
          </label>
          <div className="flex flex-col gap-1">
            <span className={LABEL}>Trip</span>
            <div className="grid grid-cols-2 gap-1 rounded border border-line bg-card p-1" role="group" aria-label="Trip type">
              {[["oneway", "One way"], ["roundtrip", "Round trip"]].map(([id, label]) => (
                <button key={id} type="button" onClick={() => onDraftChange(withTripType(draft, id))} aria-pressed={draft.tripType === id} className={`rounded px-2.5 py-1.5 text-xs font-semibold ${draft.tripType === id ? "bg-ink text-paper" : "text-ink-soft hover:bg-paper-deep"}`}>{label}</button>
              ))}
            </div>
          </div>
          <datalist id="pb-airports">{AIRPORT_OPTIONS.map((airport) => <option key={airport.code} value={airport.code}>{airport.label}</option>)}</datalist>
        </div>

        <div className={`mt-3 grid grid-cols-2 gap-3 ${isRoundTrip ? "lg:grid-cols-[1fr_1fr_1fr_auto_minmax(0,1.6fr)]" : "lg:grid-cols-[1fr_1fr_auto_minmax(0,1.6fr)]"}`}>
          <label className="flex flex-col gap-1">
            <span className={LABEL}>Depart</span>
            <input type="date" value={draft.date} onChange={(e) => patch({ date: e.target.value })} aria-label="Departure date" aria-invalid={Boolean(fieldError("date"))} className={`${FIELD} ${fieldError("date") ? "border-magenta" : ""}`} />
          </label>
          {isRoundTrip && (
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Return</span>
              <input type="date" value={draft.returnDate} min={draft.date || undefined} onChange={(e) => patch({ returnDate: e.target.value })} aria-label="Return date" aria-invalid={Boolean(fieldError("returnDate"))} className={`${FIELD} ${fieldError("returnDate") ? "border-magenta" : ""}`} />
            </label>
          )}
          <label className="flex flex-col gap-1">
            <span className={LABEL}>{isRoundTrip ? "Shift both dates" : "Date flexibility"}</span>
            <select value={draft.flex} onChange={(e) => patch({ flex: Number(e.target.value) })} aria-label="Date flexibility" className={`${FIELD} ${draft.flex > 0 ? "border-magenta bg-magenta/10 font-semibold" : ""}`}>
              {flexOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className={LABEL}>Passengers</span>
            <input type="number" min={1} max={9} value={pax} onChange={(e) => onPaxChange(Math.max(1, Math.min(9, Number(e.target.value) || 1)))} aria-label="Number of passengers (award seats required)" className={`${FIELD} text-center lg:w-20`} />
          </label>
          <fieldset className="col-span-2 flex flex-col gap-1 lg:col-span-1">
            <legend className={`${LABEL} mb-1`}>Cabin</legend>
            <div className="flex flex-wrap gap-1.5">
              {CABINS.map((cabin) => {
                const on = filters.cabins.includes(cabin.id);
                return (
                  <button key={cabin.id} type="button" onClick={() => toggleCabin(cabin.id)} aria-pressed={on} className={`rounded border px-2.5 py-1.5 text-xs font-semibold ${on ? "text-white" : "border-line bg-card text-ink-soft hover:border-ink"}`} style={on ? { background: cabin.color, borderColor: cabin.color } : undefined}>
                    {cabin.label}
                  </button>
                );
              })}
            </div>
          </fieldset>
        </div>
        {isRoundTrip && <p className="mt-2 text-[11px] text-ink-soft">Maximum flexibility is ±3 days and both dates shift together. Cash pricing follows the cabins selected here. Only cabins with award space in both directions are sent to SerpApi.</p>}

        {errors.length > 0 && (
          <ul role="alert" className="mt-3 rounded border border-magenta bg-magenta/5 px-3 py-2 text-xs text-magenta">
            {errors.map((error, index) => <li key={`${error.field}-${index}`}>{error.message}</li>)}
          </ul>
        )}
        {searchError && <p role="alert" className="mt-3 rounded border border-magenta bg-magenta/5 px-3 py-2 text-xs text-magenta">{searchError}</p>}
        {notice && <p role="status" className={`mt-3 rounded border px-3 py-2 text-xs ${notice.type === "error" ? "border-magenta bg-magenta/5 text-magenta" : "border-deal bg-deal-soft text-deal"}`}>{notice.text}</p>}

        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <button type="submit" disabled={loading} data-testid="search-award-flights" className="rounded bg-magenta px-6 py-3 text-base font-bold text-white shadow-sm hover:bg-magenta-deep disabled:cursor-wait disabled:opacity-50 sm:min-w-56">
            {loading ? "Searching…" : "Search award flights"}
          </button>
          <div className="flex flex-wrap gap-2">
            {editingFavorite ? (
              <>
                <button type="button" onClick={() => onSaveFavorite("update")} className="rounded border border-ink bg-ink px-3 py-2 text-xs font-semibold text-paper hover:bg-magenta-deep">Update favorite</button>
                <button type="button" onClick={() => onSaveFavorite("new")} className="rounded border border-line bg-card px-3 py-2 text-xs font-semibold hover:border-ink">Save as new favorite</button>
              </>
            ) : (
              <button type="button" onClick={() => onSaveFavorite("new")} className="rounded border border-line bg-card px-3 py-2 text-xs font-semibold hover:border-ink">Save as favorite</button>
            )}
            <button type="button" onClick={onBrowsePresets} className="rounded border border-line bg-card px-3 py-2 text-xs font-semibold hover:border-ink">Browse presets</button>
            <button type="button" onClick={onAddToComparison} className="rounded border border-line bg-card px-3 py-2 text-xs font-semibold hover:border-ink">Add to comparison{queueCount ? ` (${queueCount})` : ""}</button>
          </div>
        </div>
        <p className="mt-2 font-data text-[11px] text-ink-soft" data-testid="search-scope">
          {demo ? "Demo data · no live requests · " : ""}
          {formatTripLabel(trip, { withNearby: false })} · {cabinSummary(filters.cabins)} · {pax} passenger{pax === 1 ? "" : "s"}
          {scope ? ` · ${scope.roundTrip ? `${scope.scenarios} route/date-pair scenario${scope.scenarios === 1 ? "" : "s"}` : `${scope.combinations} route combination${scope.combinations === 1 ? "" : "s"}`}${scope.truncated ? " (capped)" : ""}` : ""}
          {serpExhausted && !demo ? " · cash pricing unavailable this month" : ""}
        </p>

        <div className="mt-3 border-t border-line pt-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <button type="button" onClick={() => setShowAdvanced((v) => !v)} aria-expanded={showAdvanced} aria-controls="advanced-filters" className="rounded border border-line bg-card px-3 py-1.5 text-xs font-semibold hover:border-magenta hover:text-magenta">
              {showAdvanced ? "Hide advanced filters" : "Advanced filters"}
            </button>
            <p className="min-w-0 flex-1 text-[11px] text-ink-soft" data-testid="advanced-summary"><span className="font-semibold text-ink">Active:</span> {summary}</p>
          </div>
          {showAdvanced && (
            <div id="advanced-filters" className="mt-3 rounded border border-line bg-paper p-3">
              <div className="grid grid-cols-1 gap-x-6 gap-y-3 md:grid-cols-2 xl:grid-cols-3">
                <NearbyAirports draft={draft} onChange={patch} />
              </div>
              <div className="mt-3">
                <FilterSidebar filters={filters} onChange={onFiltersChange} hideCabin layout="grid" />
              </div>
            </div>
          )}
        </div>
      </form>
    </section>
  );
}
