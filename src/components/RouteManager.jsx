import { useMemo, useState } from "react";
import { AIRPORTS } from "../data/defaults.js";
import { MAX_COMPARE, describeScope, filterFavorites, formatTripLabel, shortlistFavorites, validateTrip } from "../api/searchFlow.js";

export const MAX_SELECTED = 5;

export function sortSavedRoutes(routes = []) {
  return [...routes].sort((left, right) =>
    String(left.origin || "").localeCompare(String(right.origin || "")) ||
    String(left.destination || "").localeCompare(String(right.destination || "")) ||
    String(left.tripType || "oneway").localeCompare(String(right.tripType || "oneway")) ||
    String(left.date || "").localeCompare(String(right.date || ""))
  );
}

function FavoriteRow({ route, demo, editing, inCompare, loading, onRun, onEdit, onDelete, onTogglePin, onAddToCompare }) {
  const check = validateTrip(route, { live: !demo });
  const name = (code) => AIRPORTS[code]?.name || code;
  const isRoundTrip = route.tripType === "roundtrip";
  return (
    <li className={`rounded border p-2 ${editing ? "border-warn bg-warn/10" : "border-line bg-card"}`} data-favorite={route.id}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1" title={`${name(route.origin)} to ${name(route.destination)}`}>
          <p className="flex flex-wrap items-center gap-1.5 font-data text-sm font-semibold tracking-wide">
            <span>{route.origin}</span>
            <span aria-hidden="true" className="text-ink-soft">{isRoundTrip ? "⇄" : "→"}</span>
            <span>{route.destination}</span>
            {isRoundTrip && <span className="rounded border border-magenta bg-magenta/10 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wider text-magenta">Round trip</span>}
            {(route.nearbyOrigin || route.nearbyDestination) && <span className="rounded border border-deal px-1 py-0.5 text-[9px] font-bold uppercase tracking-wider text-deal">nearby</span>}
            {(route.flex || 0) > 0 && <span className="text-[10px] text-magenta">{isRoundTrip ? "shift " : ""}±{route.flex}d</span>}
          </p>
          <p className="font-data text-[11px] text-ink-soft">{route.date || "no date"}{isRoundTrip && route.returnDate ? ` to ${route.returnDate}` : ""}</p>
        </div>
        <button type="button" onClick={onTogglePin} aria-pressed={Boolean(route.pinned)} title={route.pinned ? "Unpin from the shortlist" : "Pin to the shortlist"} aria-label={`${route.pinned ? "Unpin" : "Pin"} ${route.origin} to ${route.destination}`} className={`rounded px-1 text-sm ${route.pinned ? "text-magenta" : "text-ink-soft hover:text-magenta"}`}>{route.pinned ? "★" : "☆"}</button>
        <button type="button" onClick={onDelete} className="rounded px-1 font-data text-xs text-ink-soft hover:text-magenta" title="Delete favorite" aria-label={`Delete favorite ${route.origin} to ${route.destination}`}>✕</button>
      </div>
      {!check.ok && <p className="mt-1 text-[10px] text-magenta">Needs a fix before it can run: {check.errors[0].message} Press Edit.</p>}
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        <button type="button" onClick={onRun} disabled={!check.ok || loading} className="rounded bg-magenta px-2.5 py-1 text-[11px] font-bold text-white hover:bg-magenta-deep disabled:opacity-40" aria-label={`Run ${route.origin} to ${route.destination}`}>Run</button>
        <button type="button" onClick={onEdit} className="rounded border border-line bg-paper px-2.5 py-1 text-[11px] font-semibold hover:border-ink" aria-label={`Edit ${route.origin} to ${route.destination}`}>Edit</button>
        <button type="button" onClick={onAddToCompare} disabled={!check.ok || inCompare} className="rounded border border-line bg-paper px-2.5 py-1 text-[11px] font-semibold hover:border-ink disabled:opacity-40" title="Add to the optional comparison batch">{inCompare ? "In comparison" : "+ Compare"}</button>
      </div>
    </li>
  );
}

function ComparePanel({ queue, notice, loading, onRemove, onRun, onClear, onUndo, onDismiss }) {
  const scope = useMemo(() => (queue.length ? describeScope(queue) : null), [queue]);
  const roundTrip = queue.length === 1 && queue[0].tripType === "roundtrip";
  return (
    <section aria-labelledby="compare-heading" className="rounded border border-ink bg-paper-deep p-2">
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <h2 id="compare-heading" className="text-xs font-semibold uppercase tracking-[0.15em] text-heading">Compare routes <span className="font-normal normal-case tracking-normal text-ink-soft">(optional)</span></h2>
        <span className="font-data text-[11px] text-ink-soft">{roundTrip ? "1 round trip" : `${queue.length} of ${MAX_COMPARE} one-way`}</span>
      </div>
      {notice && (
        <div role="status" className={`mb-2 flex flex-wrap items-start gap-2 rounded border px-2 py-1.5 text-[11px] ${notice.kind === "full" || notice.kind === "duplicate" ? "border-warn bg-warn/10 text-ink" : "border-deal bg-deal-soft text-ink"}`}>
          <span className="min-w-0 flex-1">{notice.message}</span>
          {notice.previous && <button type="button" onClick={onUndo} className="rounded border border-ink bg-card px-1.5 py-0.5 font-semibold">Undo</button>}
          <button type="button" onClick={onDismiss} className="px-1 text-ink-soft hover:text-ink" aria-label="Dismiss message">✕</button>
        </div>
      )}
      {queue.length === 0 ? (
        <p className="rounded border border-dashed border-line p-2 text-[11px] text-ink-soft">Optional. Queue up to {MAX_COMPARE} one-way routes or one paired round trip with <em>Add to comparison</em> or a favorite's <em>+ Compare</em>, then search them together. A normal search never needs this.</p>
      ) : (
        <ol className="flex flex-col gap-1" data-testid="compare-queue">
          {queue.map((trip, index) => (
            <li key={trip.id} className="flex items-center gap-2 rounded border border-line bg-card px-2 py-1">
              <span className="font-data text-[10px] text-ink-soft">{index + 1}</span>
              <span className="min-w-0 flex-1 font-data text-[11px]">{formatTripLabel(trip)}</span>
              <button type="button" onClick={() => onRemove(trip.id)} className="px-1 font-data text-xs text-ink-soft hover:text-magenta" aria-label={`Remove ${trip.origin} to ${trip.destination} from comparison`}>✕</button>
            </li>
          ))}
        </ol>
      )}
      {scope && <p className="mt-1.5 text-[10px] text-ink-soft">{scope.roundTrip ? `${scope.scenarios} route/date-pair scenario${scope.scenarios === 1 ? "" : "s"} · paired outbound and return` : `${scope.combinations} provider route combination${scope.combinations === 1 ? "" : "s"}${scope.truncated ? " (capped to protect API quota)" : ""}`}</p>}
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={onRun} disabled={queue.length === 0 || loading} className="flex-1 rounded bg-ink px-2 py-1.5 text-xs font-semibold text-paper hover:bg-magenta-deep disabled:opacity-40">{loading ? "Searching…" : queue.length > 1 ? `Compare ${queue.length} routes` : "Run comparison"}</button>
        <button type="button" onClick={onClear} disabled={queue.length === 0} className="rounded border border-line bg-card px-2 py-1.5 text-xs font-semibold hover:border-ink disabled:opacity-40">Clear</button>
      </div>
    </section>
  );
}

export default function RouteManager({ routes, demo, editingId, queue, queueNotice, loading, onRun, onEdit, onDelete, onTogglePin, onAddToCompare, onRemoveFromCompare, onRunComparison, onClearComparison, onUndoQueue, onDismissQueueNotice }) {
  const [showSavedRoutes, setShowSavedRoutes] = useState(false);
  const [routeTypeFilter, setRouteTypeFilter] = useState("all");
  const [query, setQuery] = useState("");
  const queuedKeys = useMemo(() => new Set(queue.map((trip) => `${trip.origin}|${trip.destination}|${trip.date}|${trip.returnDate || ""}|${trip.tripType}|${trip.flex || 0}`)), [queue]);
  const inCompare = (route) => queuedKeys.has(`${route.origin}|${route.destination}|${route.date}|${route.tripType === "roundtrip" ? route.returnDate || "" : ""}|${route.tripType || "oneway"}|${route.flex || 0}`);
  const shortlist = useMemo(() => shortlistFavorites(routes), [routes]);
  const visibleRoutes = useMemo(() => filterFavorites(routes, { query, type: routeTypeFilter }), [routes, query, routeTypeFilter]);
  const oneWayCount = routes.filter((route) => (route.tripType || "oneway") === "oneway").length;
  const roundTripCount = routes.filter((route) => route.tripType === "roundtrip").length;
  const rowProps = (route) => ({
    route, demo, loading, editing: route.id === editingId, inCompare: inCompare(route),
    onRun: () => onRun(route), onEdit: () => onEdit(route), onDelete: () => onDelete(route.id),
    onTogglePin: () => onTogglePin(route.id), onAddToCompare: () => onAddToCompare(route),
  });

  return (
    <div className="flex flex-col gap-4">
      <section aria-labelledby="routes-heading">
        <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="routes-heading" className="text-xs font-semibold uppercase tracking-[0.15em] text-heading">Favorites{demo ? " · demo" : ""}</h2>
          <span className="text-[11px] text-ink-soft">{routes.length} saved route{routes.length === 1 ? "" : "s"}</span>
        </div>
        {routes.length === 0 ? (
          <p className="rounded border border-dashed border-line p-3 text-[11px] text-ink-soft">No favorites yet. Search first, then use <em>Save as favorite</em> if you'll want that trip again. Saving is always optional.</p>
        ) : (
          <>
            <p className="mb-1.5 text-[10px] text-ink-soft">Shortlist: pinned, then most recently run. <strong>Run</strong> searches it in one click; <strong>Edit</strong> loads it into the form as a draft.</p>
            <ul className="flex flex-col gap-1.5" data-testid="favorite-shortlist">
              {shortlist.map((route) => <FavoriteRow key={route.id} {...rowProps(route)} />)}
            </ul>
            {routes.length > shortlist.length && (
              <button type="button" onClick={() => setShowSavedRoutes((value) => !value)} className="mt-2 w-full rounded border border-line bg-card px-2 py-1.5 text-[11px] font-semibold hover:border-magenta hover:text-magenta" aria-expanded={showSavedRoutes} aria-controls="saved-routes-list">{showSavedRoutes ? "Hide routes" : `Show routes (${routes.length})`}</button>
            )}
            {showSavedRoutes && (
              <div id="saved-routes-list" className="mt-2">
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search favorites — code, city, date" aria-label="Search favorites" className="mb-2 w-full rounded border border-line bg-card px-2 py-1.5 text-xs focus:border-magenta focus:outline-none" />
                <div className="mb-2 grid grid-cols-3 gap-1 rounded border border-line bg-paper-deep p-1" role="group" aria-label="Filter favorites by trip type">
                  {[["all", `All (${routes.length})`], ["oneway", `One way (${oneWayCount})`], ["roundtrip", `Round trip (${roundTripCount})`]].map(([id, label]) => (
                    <button key={id} type="button" onClick={() => setRouteTypeFilter(id)} aria-pressed={routeTypeFilter === id} className={`rounded px-1.5 py-1 text-[10px] font-semibold ${routeTypeFilter === id ? "bg-ink text-paper" : "bg-card text-ink-soft hover:text-ink"}`}>{label}</button>
                  ))}
                </div>
                <ul className="flex max-h-[44vh] flex-col gap-1.5 overflow-y-auto pr-1">
                  {visibleRoutes.map((route) => <FavoriteRow key={route.id} {...rowProps(route)} />)}
                  {visibleRoutes.length === 0 && <li className="rounded border border-dashed border-line p-3 text-xs text-ink-soft">No favorites match.</li>}
                </ul>
              </div>
            )}
          </>
        )}
      </section>

      <ComparePanel queue={queue} notice={queueNotice} loading={loading} onRemove={onRemoveFromCompare} onRun={onRunComparison} onClear={onClearComparison} onUndo={onUndoQueue} onDismiss={onDismissQueueNotice} />
    </div>
  );
}
