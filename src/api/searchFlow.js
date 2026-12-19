// ── Search-flow logic (v11.5.0) ──────────────────────────────────────
// Pure, UI-free helpers behind the one-click search form: draft trips,
// validation, favorites (the persisted "saved routes"), the optional
// comparison batch, presets, and the compact active-settings summary.
// Nothing here touches the network or localStorage.
import { AIRPORTS, PROGRAMS, CABINS, normalizeAirportInput, buildDefaultRoutes } from "../data/defaults.js";
import { expandSelectedRoutes } from "./nearbyAirports.js";
import { roundTripDatePairs } from "./roundTrip.js";

export const MAX_COMPARE = 5;
export const SHORTLIST_SIZE = 5;
export const DEFAULT_DEPART_OFFSET_DAYS = 45;
export const DEFAULT_TRIP_LENGTH_DAYS = 7;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n) => String(n).padStart(2, "0");

// ── Dates ───────────────────────────────────────────────────────────
export function isIsoDate(value) {
  return ISO.test(String(value || "")) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
}

/** Local calendar date as YYYY-MM-DD (the traveller's "today"). */
export function todayISO(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function addDaysISO(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

// ── Drafts ──────────────────────────────────────────────────────────
export function newDraft(now = new Date()) {
  return {
    origin: "",
    destination: "",
    tripType: "oneway",
    date: addDaysISO(todayISO(now), DEFAULT_DEPART_OFFSET_DAYS),
    returnDate: "",
    flex: 0,
    nearbyOrigin: false,
    nearbyDestination: false,
    nearbyRadiusMiles: 50,
    cashCabin: "economy",
  };
}

/** Copy a saved route/favorite into an editable draft (never mutates it). */
export function routeToDraft(route = {}, now = new Date()) {
  const base = newDraft(now);
  return {
    ...base,
    origin: route.origin || "",
    destination: route.destination || "",
    tripType: route.tripType === "roundtrip" ? "roundtrip" : "oneway",
    date: route.date || "",
    returnDate: route.returnDate || "",
    flex: Number(route.flex || 0),
    nearbyOrigin: Boolean(route.nearbyOrigin),
    nearbyDestination: Boolean(route.nearbyDestination),
    nearbyRadiusMiles: Number(route.nearbyRadiusMiles || 50),
    cashCabin: route.cashCabin || "economy",
  };
}

/** Switch One way / Round trip, keeping a sensible return date and flex cap. */
export function withTripType(draft, tripType) {
  if (tripType !== "roundtrip") return { ...draft, tripType: "oneway", returnDate: "" };
  const needsReturn = !isIsoDate(draft.returnDate) || (isIsoDate(draft.date) && draft.returnDate <= draft.date);
  return {
    ...draft,
    tripType: "roundtrip",
    returnDate: needsReturn && isIsoDate(draft.date) ? addDaysISO(draft.date, DEFAULT_TRIP_LENGTH_DAYS) : draft.returnDate,
    flex: Math.min(3, Number(draft.flex || 0)),
  };
}

/** Swap origin and destination (route reversal). */
export function reverseDraft(draft) {
  return { ...draft, origin: draft.destination, destination: draft.origin };
}

/** Normalised, API-ready trip built from a draft or a saved route. */
export function draftToTrip(draft, id = `trip-${Date.now()}`) {
  const roundTrip = draft.tripType === "roundtrip";
  return {
    id,
    origin: normalizeAirportInput(draft.origin),
    destination: normalizeAirportInput(draft.destination),
    date: draft.date || "",
    returnDate: roundTrip ? draft.returnDate || null : null,
    tripType: roundTrip ? "roundtrip" : "oneway",
    cashCabin: draft.cashCabin || "economy",
    flex: roundTrip ? Math.min(3, Number(draft.flex || 0)) : Number(draft.flex || 0),
    nearbyOrigin: Boolean(draft.nearbyOrigin),
    nearbyDestination: Boolean(draft.nearbyDestination),
    nearbyRadiusMiles: Number(draft.nearbyRadiusMiles || 50),
  };
}

/**
 * Validate a draft or saved route. Past departure dates are only an error
 * for live searches (the Demo data set uses fixed illustrative dates).
 */
export function validateTrip(input, { live = true, now = new Date() } = {}) {
  const errors = [];
  const origin = normalizeAirportInput(input.origin);
  const destination = normalizeAirportInput(input.destination);
  if (!origin) errors.push({ field: "origin", message: "Enter or pick a 3-letter airport code for From (e.g. TPE)." });
  if (!destination) errors.push({ field: "destination", message: "Enter or pick a 3-letter airport code for To (e.g. NRT)." });
  if (origin && destination && origin === destination) errors.push({ field: "destination", message: "From and To must differ." });
  if (!isIsoDate(input.date)) errors.push({ field: "date", message: "Pick a departure date." });
  else if (live && input.date < todayISO(now)) errors.push({ field: "date", message: "The departure date is in the past." });
  if (input.tripType === "roundtrip") {
    if (!isIsoDate(input.returnDate)) errors.push({ field: "returnDate", message: "Pick a return date." });
    else if (isIsoDate(input.date) && input.returnDate <= input.date) errors.push({ field: "returnDate", message: "Return date must be after the departure date." });
  }
  return { ok: errors.length === 0, errors };
}

// ── Identity / labelling ────────────────────────────────────────────
/** Stable identity of a trip's search-relevant fields. */
export function tripKey(trip) {
  const t = draftToTrip(trip, "key");
  const nearby = t.nearbyOrigin || t.nearbyDestination;
  return [t.origin, t.destination, t.tripType, t.date, t.returnDate || "", t.flex, t.nearbyOrigin ? 1 : 0, t.nearbyDestination ? 1 : 0, nearby ? t.nearbyRadiusMiles : 0].join("|");
}

/** Everything that, when changed, makes displayed results "previous". */
export function searchSignature({ trip, cabins = [], programs = [], pax = 1 }) {
  return [tripKey(trip), [...cabins].sort().join(","), [...programs].sort().join(","), pax].join("§");
}

export function formatTripLabel(trip, { withNearby = true } = {}) {
  const arrow = trip.tripType === "roundtrip" ? "⇄" : "→";
  const o = normalizeAirportInput(trip.origin) || String(trip.origin || "—").toUpperCase();
  const d = normalizeAirportInput(trip.destination) || String(trip.destination || "—").toUpperCase();
  const dates = trip.tripType === "roundtrip" ? `${trip.date || "?"} to ${trip.returnDate || "?"}` : trip.date || "no date";
  const flex = Number(trip.flex || 0) > 0 ? ` ${trip.tripType === "roundtrip" ? "shift " : ""}±${trip.flex}d` : "";
  const nearby = withNearby && (trip.nearbyOrigin || trip.nearbyDestination) ? " +nearby" : "";
  return `${o} ${arrow} ${d} · ${dates}${flex}${nearby}`;
}

/** How many provider route combinations / date pairs a trip set will use. */
export function describeScope(trips = []) {
  const expansion = expandSelectedRoutes(trips);
  const roundTrip = trips.length === 1 && trips[0].tripType === "roundtrip" ? trips[0] : null;
  const pairs = roundTrip ? roundTripDatePairs(roundTrip.date, roundTrip.returnDate, roundTrip.flex || 0).length : 0;
  return {
    routes: trips.length,
    combinations: expansion.routes.length,
    pairs,
    scenarios: roundTrip ? expansion.routes.length * pairs : expansion.routes.length,
    truncated: expansion.truncated,
    roundTrip: Boolean(roundTrip),
  };
}

// ── Compact "active settings" summary (Advanced filters) ─────────────
const STOP_LABELS = { "0": "Nonstop only", "1": "≤1 stop", "2+": "Up to 2+ stops" };
const win = ([lo, hi]) => `${pad(lo)}:00–${pad(hi)}:00`;

export function summarizeSettings({ filters, trip } = {}) {
  const f = filters || {};
  const parts = [];
  const programs = f.programs || [];
  if (programs.length === PROGRAMS.length) parts.push(`All ${PROGRAMS.length} programs`);
  else if (programs.length === 0) parts.push("No programs selected");
  else parts.push(`${programs.length} program${programs.length === 1 ? "" : "s"} (${programs.map((id) => PROGRAMS.find((p) => p.id === id)?.short || id).join(", ")})`);
  parts.push(STOP_LABELS[f.stops] || "Any stops");
  const nearby = [];
  if (trip?.nearbyOrigin) nearby.push("origin");
  if (trip?.nearbyDestination) nearby.push("destination");
  if (nearby.length) parts.push(`Nearby ${nearby.join(" + ")} (${trip.nearbyRadiusMiles || 50} mi)`);
  if (String(f.connectionInclude || "").trim()) parts.push(`Connect via ${String(f.connectionInclude).trim()}`);
  if (String(f.connectionExclude || "").trim()) parts.push(`Avoid ${String(f.connectionExclude).trim()}`);
  if (f.depWindow && (f.depWindow[0] !== 0 || f.depWindow[1] !== 24)) parts.push(`Depart ${win(f.depWindow)}`);
  if (f.arrWindow && (f.arrWindow[0] !== 0 || f.arrWindow[1] !== 24)) parts.push(`Arrive ${win(f.arrWindow)}`);
  if (f.layoverMinH !== "" && f.layoverMinH != null || f.layoverMaxH !== "" && f.layoverMaxH != null) parts.push(`Layover ${f.layoverMinH || 0}–${f.layoverMaxH || "∞"} h`);
  if (f.totalMinH !== "" && f.totalMinH != null || f.totalMaxH !== "" && f.totalMaxH != null) parts.push(`Total ${f.totalMinH || 0}–${f.totalMaxH || "∞"} h`);
  if (f.maxTaxesUsd !== "" && f.maxTaxesUsd != null) parts.push(`Fees ≤ $${f.maxTaxesUsd}`);
  return parts.join(" · ");
}

export function cabinSummary(cabins = []) {
  return CABINS.filter((c) => cabins.includes(c.id)).map((c) => c.label).join(" + ") || "No cabin selected";
}

// ── Comparison batch ────────────────────────────────────────────────
/**
 * Add a trip to the optional comparison batch. Returns the new queue plus
 * a `kind` and human `message` so the UI can always explain what happened.
 * `previous` lets the UI offer Undo when a switch replaced the old batch.
 */
export function addToComparison(queue, trip, max = MAX_COMPARE) {
  const label = formatTripLabel(trip);
  if (queue.some((q) => tripKey(q) === tripKey(trip))) {
    return { queue, kind: "duplicate", message: `${label} is already in the comparison.` };
  }
  if (trip.tripType === "roundtrip") {
    if (queue.length) {
      const what = queue[0].tripType === "roundtrip" ? "the other round trip" : `the ${queue.length} one-way route${queue.length === 1 ? "" : "s"}`;
      return { queue: [trip], previous: queue, kind: "switched-to-roundtrip", message: `A paired round trip is compared on its own so outbound and return stay together. It replaced ${what} in your comparison.` };
    }
    return { queue: [trip], kind: "added", message: `Queued ${label}. A round trip is searched by itself.` };
  }
  if (queue.length === 1 && queue[0].tripType === "roundtrip") {
    return { queue: [trip], previous: queue, kind: "switched-to-oneway", message: "One-way routes can't be mixed with a paired round trip. The round trip was removed and a one-way batch started." };
  }
  if (queue.length >= max) {
    return { queue, kind: "full", message: `The comparison holds up to ${max} one-way routes. Remove one before adding ${label}.` };
  }
  return { queue: [...queue, trip], kind: "added", message: `Added ${label} (${queue.length + 1} of ${max}).` };
}

// ── Favorites (persisted saved routes) ──────────────────────────────
/**
 * Upgrade whatever is in localStorage to the favorites shape without
 * dropping anything: v11.4.7 "saved routes" are already favorites.
 */
export function migrateFavorites(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r) => r && typeof r === "object" && typeof r.origin === "string" && typeof r.destination === "string")
    .map((r, index) => ({
      ...r,
      id: r.id || `${r.origin}-${r.destination}-migrated-${index}`,
      tripType: r.tripType === "roundtrip" ? "roundtrip" : "oneway",
      flex: Number(r.flex || 0),
      nearbyOrigin: Boolean(r.nearbyOrigin),
      nearbyDestination: Boolean(r.nearbyDestination),
      nearbyRadiusMiles: Number(r.nearbyRadiusMiles || 50),
    }));
}

/** Up to five favorites: pinned first, then most recently run, then newest saved. */
export function shortlistFavorites(favorites, size = SHORTLIST_SIZE) {
  return favorites
    .map((fav, index) => ({ fav, index }))
    .sort((a, b) =>
      Number(Boolean(b.fav.pinned)) - Number(Boolean(a.fav.pinned)) ||
      (b.fav.lastRunAt || 0) - (a.fav.lastRunAt || 0) ||
      (b.fav.createdAt || 0) - (a.fav.createdAt || 0) ||
      a.index - b.index
    )
    .slice(0, size)
    .map((entry) => entry.fav);
}

export function filterFavorites(favorites, { query = "", type = "all" } = {}) {
  const tokens = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  return favorites.filter((fav) => {
    if (type !== "all" && (fav.tripType || "oneway") !== type) return false;
    const haystack = `${fav.origin} ${fav.destination} ${AIRPORTS[fav.origin]?.name || ""} ${AIRPORTS[fav.destination]?.name || ""} ${fav.date || ""}`.toLowerCase();
    return tokens.every((t) => haystack.includes(t));
  });
}

/** Same route+dates already saved? (Used to avoid duplicate favorites.) */
export function findDuplicateFavorite(favorites, trip, ignoreId = null) {
  const key = tripKey(trip);
  return favorites.find((fav) => fav.id !== ignoreId && tripKey(fav) === key) || null;
}

// ── Presets ─────────────────────────────────────────────────────────
export function buildPresets() {
  return buildDefaultRoutes().map((route) => ({
    id: route.id,
    origin: route.origin,
    destination: route.destination,
    group: `From ${route.origin}`,
    originName: AIRPORTS[route.origin]?.name || route.origin,
    destinationName: AIRPORTS[route.destination]?.name || route.destination,
  }));
}

export function searchPresets(presets, query = "") {
  const tokens = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return presets;
  return presets.filter((p) => {
    const haystack = `${p.origin} ${p.destination} ${p.originName} ${p.destinationName} ${p.group}`.toLowerCase();
    return tokens.every((t) => haystack.includes(t));
  });
}

/** Fill origin/destination from a preset; keep everything else the user set. */
export function applyPreset(draft, preset, now = new Date()) {
  const today = todayISO(now);
  const date = isIsoDate(draft.date) && draft.date >= today ? draft.date : addDaysISO(today, DEFAULT_DEPART_OFFSET_DAYS);
  const next = { ...draft, origin: preset.origin, destination: preset.destination, date };
  return next.tripType === "roundtrip" ? withTripType(next, "roundtrip") : next;
}
