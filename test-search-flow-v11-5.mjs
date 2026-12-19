import assert from "node:assert/strict";
import {
  MAX_COMPARE, newDraft, routeToDraft, withTripType, reverseDraft, draftToTrip, validateTrip, tripKey,
  searchSignature, formatTripLabel, describeScope, summarizeSettings, addToComparison, migrateFavorites,
  shortlistFavorites, filterFavorites, findDuplicateFavorite, buildPresets, searchPresets, applyPreset,
  todayISO, addDaysISO, cabinSummary,
} from "./src/api/searchFlow.js";
import { DEFAULT_UI_FILTERS } from "./src/api/flightApi.js";
import { PROGRAMS, buildDefaultRoutes } from "./src/data/defaults.js";

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log(`✓ ${name}`); };

const NOW = new Date(2026, 11, 17, 13, 0, 0); // frozen local clock: 2026-12-17
const trip = (o) => ({ id: "t", origin: "TPE", destination: "NRT", date: "2027-02-10", tripType: "oneway", flex: 0, ...o });

test("Draft: new draft is blank airports with a default departure 45 days out", () => {
  const d = newDraft(NOW);
  assert.equal(d.origin, ""); assert.equal(d.destination, "");
  assert.equal(d.date, addDaysISO(todayISO(NOW), 45));
  assert.equal(d.tripType, "oneway");
});

test("Validation: a new TPE to NRT search is valid without being saved", () => {
  const v = validateTrip({ ...newDraft(NOW), origin: "tpe", destination: "nrt" }, { now: NOW });
  assert.equal(v.ok, true);
});

test("Validation: manual IATA entry, labels from the datalist, and bad input", () => {
  assert.equal(validateTrip({ ...newDraft(NOW), origin: "ONT — Ontario CA", destination: "xyz" }, { now: NOW }).ok, true);
  const bad = validateTrip({ ...newDraft(NOW), origin: "TP", destination: "TPE" }, { now: NOW });
  assert.equal(bad.ok, false); assert.equal(bad.errors[0].field, "origin");
  assert.equal(validateTrip({ ...newDraft(NOW), origin: "LAX", destination: "LAX" }, { now: NOW }).ok, false);
});

test("Validation: past dates fail in Live only; round trip needs a later return", () => {
  const past = { ...newDraft(NOW), origin: "LAX", destination: "NRT", date: "2026-01-01" };
  assert.equal(validateTrip(past, { live: true, now: NOW }).ok, false);
  assert.equal(validateTrip(past, { live: false, now: NOW }).ok, true);
  const rt = { ...newDraft(NOW), origin: "LAX", destination: "NRT", tripType: "roundtrip", date: "2027-03-01", returnDate: "2027-03-01" };
  assert.match(validateTrip(rt, { now: NOW }).errors[0].message, /after the departure/);
  assert.equal(validateTrip({ ...rt, returnDate: "" }, { now: NOW }).errors[0].field, "returnDate");
});

test("Trip type: round trip gets a default return and caps flexibility at 3; one way clears return", () => {
  const rt = withTripType({ ...newDraft(NOW), date: "2027-03-01", flex: 7 }, "roundtrip");
  assert.equal(rt.returnDate, "2027-03-08"); assert.equal(rt.flex, 3);
  assert.equal(withTripType(rt, "oneway").returnDate, "");
  assert.equal(draftToTrip({ ...rt, origin: "lax", destination: "nrt" }).origin, "LAX");
});

test("Reverse: swaps origin and destination without touching anything else", () => {
  const r = reverseDraft({ ...newDraft(NOW), origin: "TPE", destination: "NRT", flex: 3 });
  assert.equal(r.origin, "NRT"); assert.equal(r.destination, "TPE"); assert.equal(r.flex, 3);
});

test("Editing a favorite into a draft never mutates the favorite", () => {
  const fav = Object.freeze(trip({ id: "fav-1" }));
  const draft = routeToDraft(fav, NOW);
  draft.date = "2027-05-05";
  assert.equal(fav.date, "2027-02-10");
});

test("Signature: dates/cabins/programs change it; filters applied client-side do not", () => {
  const base = { trip: trip(), cabins: ["economy"], programs: ["united"] };
  const sig = searchSignature(base);
  assert.notEqual(sig, searchSignature({ ...base, trip: trip({ date: "2027-02-11" }) }));
  assert.notEqual(sig, searchSignature({ ...base, pax: 5 }));
  assert.notEqual(sig, searchSignature({ ...base, cabins: ["economy", "business"] }));
  assert.notEqual(sig, searchSignature({ ...base, programs: ["united", "delta"] }));
  assert.notEqual(sig, searchSignature({ ...base, trip: trip({ nearbyOrigin: true }) }));
  assert.equal(sig, searchSignature({ ...base, trip: trip({ origin: "tpe" }) }), "case-insensitive airport input is the same search");
  assert.equal(sig, searchSignature({ ...base, cabins: ["economy"], programs: ["united"] }));
});

test("Labels: one way, round trip with shift, nearby", () => {
  assert.equal(formatTripLabel(trip()), "TPE → NRT · 2027-02-10");
  assert.equal(formatTripLabel(trip({ flex: 1, nearbyOrigin: true })), "TPE → NRT · 2027-02-10 ±1d +nearby");
  assert.equal(formatTripLabel(trip({ tripType: "roundtrip", returnDate: "2027-02-17", flex: 3 })), "TPE ⇄ NRT · 2027-02-10 to 2027-02-17 shift ±3d");
});

test("Scope: nearby expansion and round-trip date pairs are counted from the real helpers", () => {
  assert.equal(describeScope([trip()]).combinations, 1);
  const nearby = describeScope([trip({ origin: "LAX", destination: "NRT", nearbyOrigin: true })]);
  assert.ok(nearby.combinations > 1);
  const rt = describeScope([trip({ tripType: "roundtrip", returnDate: "2027-02-17", flex: 1 })]);
  assert.equal(rt.pairs, 3); assert.equal(rt.scenarios, 3); assert.equal(rt.roundTrip, true);
});

test("Summary: defaults are compact; every advanced setting shows when changed", () => {
  assert.equal(summarizeSettings({ filters: { ...DEFAULT_UI_FILTERS }, trip: trip() }), `All ${PROGRAMS.length} programs · Any stops`);
  const s = summarizeSettings({
    filters: { ...DEFAULT_UI_FILTERS, programs: ["united", "aeroplan"], stops: "0", connectionInclude: "ICN", connectionExclude: "LHR", depWindow: [6, 12], layoverMinH: "1", layoverMaxH: "4", totalMaxH: "20", maxTaxesUsd: "150" },
    trip: trip({ nearbyOrigin: true, nearbyDestination: true, nearbyRadiusMiles: 100 }),
  });
  for (const piece of ["2 programs (UA, AC)", "Nonstop only", "Nearby origin + destination (100 mi)", "Connect via ICN", "Avoid LHR", "Depart 06:00–12:00", "Layover 1–4 h", "Total 0–20 h", "Fees ≤ $150"]) assert.ok(s.includes(piece), piece);
  assert.equal(cabinSummary(["business", "economy"]), "Economy + Business");
});

test("Comparison: up to five one-way routes, exact duplicates rejected with feedback", () => {
  let q = [];
  for (let i = 0; i < MAX_COMPARE; i++) {
    const r = addToComparison(q, trip({ id: `r${i}`, date: `2027-02-1${i}` }));
    assert.equal(r.kind, "added"); q = r.queue;
  }
  assert.equal(q.length, 5);
  const sixth = addToComparison(q, trip({ id: "r6", date: "2027-03-01" }));
  assert.equal(sixth.kind, "full"); assert.equal(sixth.queue.length, 5);
  assert.match(sixth.message, /up to 5 one-way routes/);
  assert.equal(addToComparison(q, trip({ id: "dup", date: "2027-02-10" })).kind, "duplicate");
});

test("Comparison: switching one-way batch to round trip replaces it, explains, and is undoable", () => {
  const q = addToComparison(addToComparison([], trip({ id: "a" })).queue, trip({ id: "b", date: "2027-02-11" })).queue;
  const rt = addToComparison(q, trip({ id: "rt", tripType: "roundtrip", returnDate: "2027-02-17" }));
  assert.equal(rt.kind, "switched-to-roundtrip");
  assert.equal(rt.queue.length, 1); assert.equal(rt.previous.length, 2);
  assert.match(rt.message, /2 one-way routes/);
  const back = addToComparison(rt.queue, trip({ id: "c", date: "2027-04-01" }));
  assert.equal(back.kind, "switched-to-oneway"); assert.equal(back.queue.length, 1);
});

test("Migration: legacy v11.4.7 saved routes survive intact (count, ids, order)", () => {
  const legacy = buildDefaultRoutes().map(({ id, origin, destination, date, flex }) => ({ id, origin, destination, date, flex }));
  legacy.push({ id: "rt-1", origin: "LAX", destination: "NRT", date: "2027-02-01", returnDate: "2027-02-10", tripType: "roundtrip", cashCabin: "business", flex: 1 });
  const migrated = migrateFavorites(legacy);
  assert.equal(migrated.length, 23);
  assert.deepEqual(migrated.map((r) => r.id), legacy.map((r) => r.id));
  assert.equal(migrated[22].cashCabin, "business"); assert.equal(migrated[22].returnDate, "2027-02-10");
  assert.equal(migrated[0].tripType, "oneway");
  assert.deepEqual(migrateFavorites("garbage"), []);
  assert.equal(migrateFavorites([null, 5, { origin: "A" }, { origin: "LAX", destination: "NRT" }]).length, 1);
});

test("Shortlist: five favorites — pinned, then recently run, then newest; all others stay reachable", () => {
  const favs = Array.from({ length: 12 }, (_, i) => ({ id: `f${i}`, origin: "LAX", destination: "NRT", date: `2027-02-${10 + i}`, tripType: "oneway" }));
  favs[9].pinned = true; favs[4].lastRunAt = 200; favs[7].lastRunAt = 100; favs[11].createdAt = 5;
  const list = shortlistFavorites(favs);
  assert.equal(list.length, 5);
  assert.deepEqual(list.slice(0, 3).map((f) => f.id), ["f9", "f4", "f7"]);
  assert.equal(list[3].id, "f11");
  assert.equal(filterFavorites(favs, {}).length, 12);
});

test("Favorites: search by code/name/date, trip-type filter, duplicate detection", () => {
  const favs = migrateFavorites([
    { id: "a", origin: "TPE", destination: "NRT", date: "2027-02-10" },
    { id: "b", origin: "LAX", destination: "NRT", date: "2027-03-01", tripType: "roundtrip", returnDate: "2027-03-09" },
  ]);
  assert.equal(filterFavorites(favs, { query: "narita" }).length, 2, "airport names are searchable");
  assert.equal(filterFavorites(favs, { query: "tpe" }).length, 1);
  assert.equal(filterFavorites(favs, { type: "roundtrip" })[0].id, "b");
  assert.equal(findDuplicateFavorite(favs, { origin: "tpe", destination: "nrt", date: "2027-02-10", tripType: "oneway" }).id, "a");
  assert.equal(findDuplicateFavorite(favs, { origin: "TPE", destination: "NRT", date: "2027-02-10", tripType: "oneway" }, "a"), null);
});

test("Presets: all 22 TPE and LAX presets, searchable, fill the form without wiping the user's dates", () => {
  const presets = buildPresets();
  assert.equal(presets.length, 22);
  assert.equal(presets.filter((p) => p.origin === "TPE").length, 10);
  assert.equal(presets.filter((p) => p.origin === "LAX").length, 12);
  assert.equal(searchPresets(presets, "").length, 22);
  assert.deepEqual(searchPresets(presets, "tpe nrt").map((p) => p.id), ["tpe-nrt"]);
  assert.ok(searchPresets(presets, "madrid").some((p) => p.id === "lax-mad"));
  assert.equal(searchPresets(presets, "zzzz").length, 0);
  const filled = applyPreset({ ...newDraft(NOW), date: "2027-06-01", flex: 3 }, presets.find((p) => p.id === "lax-nrt"), NOW);
  assert.equal(filled.origin, "LAX"); assert.equal(filled.destination, "NRT");
  assert.equal(filled.date, "2027-06-01"); assert.equal(filled.flex, 3);
  assert.equal(applyPreset({ ...newDraft(NOW), date: "2020-01-01" }, presets[0], NOW).date, addDaysISO(todayISO(NOW), 45));
  assert.equal(tripKey(trip({ origin: "TPE" })), tripKey(trip({ origin: "tpe" })));
});


// ── Source-level guards for the rules the browser UAT also exercises ──
import fs from "node:fs";
const app = fs.readFileSync("src/App.jsx", "utf8");
const cash = fs.readFileSync("src/components/CashFares.jsx", "utf8");
const form = fs.readFileSync("src/components/SearchForm.jsx", "utf8");
const rm = fs.readFileSync("src/components/RouteManager.jsx", "utf8");

test("Demo isolation: demo never overwrites or persists saved favorites", () => {
  assert.doesNotMatch(app, /setRoutes\(DEMO_ROUTES\)/, "Demo must not replace saved routes");
  assert.match(app, /const favorites = isDemo \? demoRoutes : routes/);
  assert.match(app, /useEffect\(\(\) => saveJSON\(LS_ROUTES, routes\), \[routes\]\)/);
  assert.match(app, /setDemoRoutes\(DEMO_ROUTES\)/);
});
test("Demo isolation: Cash Fares refuses to call providers in Demo and live history is hidden", () => {
  const start = cash.indexOf("async function run()");
  const guard = cash.indexOf("if (demoMode)", start);
  const providerCall = cash.indexOf("searchCashFares({", start);
  assert.ok(start > -1 && guard > start && providerCall > guard, "demo guard must precede every provider call in run()");
  assert.equal((cash.slice(start).match(/searchRoundTripCashFares\(\{|searchCashFares\(\{/g) || []).length >= 2, true);
  assert.ok(cash.indexOf("searchRoundTripCashFares({", start) > guard);
  assert.match(cash, /disabled=\{loading \|\| cashSearchSuspended \|\| demoMode\}/);
  assert.match(app, /demoMode=\{isDemo\}/);
});
test("Search form: primary action, secondary actions, advanced filters and presets are all present", () => {
  for (const label of ["Search award flights", "Save as favorite", "Browse presets", "Add to comparison", "Advanced filters", "Update favorite", "Save as new favorite"]) assert.ok(form.includes(label), label);
  for (const label of ["From", "To", "One way", "Round trip", "Depart", "Passengers", "Cabin"]) assert.ok(form.includes(label), label);
  assert.match(app, /<PresetPicker/);
  assert.doesNotMatch(app + rm + form, /Restore defaults|resetDefaults|buildDefaultRoutes\(\)\)/, "presets no longer replace saved routes");
});
test("Results are labelled from the search that ran, not from the form being edited", () => {
  assert.match(app, /const selectedRoutes = useMemo\(\(\) => lastRun\?\.trips \|\| \[\], \[lastRun\]\)/);
  assert.match(app, /resultsArePrevious/);
  assert.match(app, /Previous results/);
});
test("History restore never writes into favorites", () => {
  const load = app.slice(app.indexOf("function loadHistory"), app.indexOf("function loadHistory") + 2600);
  assert.doesNotMatch(load, /setRoutes|setFavorites/);
});
console.log(`\nAll ${passed} v11.5 search-flow checks passed (logic + source guards).`);
