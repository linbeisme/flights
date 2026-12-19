import { useEffect, useMemo, useRef, useState } from "react";
import RouteManager, { MAX_SELECTED, sortSavedRoutes } from "./components/RouteManager.jsx";
import FlightResults from "./components/FlightResults.jsx";
import CashFares from "./components/CashFares.jsx";
import RecommendationPanel from "./components/RecommendationPanel.jsx";
import FxPanel from "./components/FxPanel.jsx";
import SameFlightView from "./components/SameFlightView.jsx";
import RoundTripResults from "./components/RoundTripResults.jsx";
import CppReferencePanel from "./components/CppReferencePanel.jsx";
import SearchForm from "./components/SearchForm.jsx";
import PresetPicker from "./components/PresetPicker.jsx";
import {
  addToComparison, applyPreset, draftToTrip, findDuplicateFavorite, formatTripLabel, cabinSummary, migrateFavorites,
  newDraft, routeToDraft, searchSignature, tripKey, validateTrip,
} from "./api/searchFlow.js";
import { DEMO_ROUTES, getDemoResultsForRoutes } from "./data/demoData.js";
import { DEFAULT_RECOMMENDATION_PREFS, enrichResult } from "./api/recommendationEngine.js";
import { EMPTY_CPP_LIBRARY, buildCppLibrary, loadCppLibrary, loadStoredCppOverride, saveStoredCppOverride, clearStoredCppOverride } from "./api/cppLibrary.js";
import { assertLiveResults, isSafeLiveHistoryEntry, sanitizeLiveHistory } from "./api/modeIntegrity.js";
import { searchAwardsWithCash, applyFilters, DEFAULT_UI_FILTERS } from "./api/flightApi.js";
import { currenciesNeedingFx } from "./api/currency.js";
import { dedupeExpandedResults, expandSelectedRoutes } from "./api/nearbyAirports.js";
import { buildRoundTripCombinations, roundTripDatePairs, searchRoundTripAwardScenario, searchRoundTripCashFares } from "./api/roundTrip.js";
import { getSerpApiUsage, quotaLabel, quotaPercent, quotaState } from "./api/serpapiQuota.js";

// ── Persistent state (LocalStorage) ─────────────────────────────────
const LS_ROUTES = "pointsboard.routes.v1";
const LS_SETTINGS = "pointsboard.settings.v2";
const LS_HISTORY = "pointsboard.history.v1";
const LS_FX = "pointsboard.fx.v1";
const HISTORY_MAX = 20;
const queueSignature = (trips) => JSON.stringify(trips.map(tripKey));

async function mapWithConcurrency(items, limit, fn) {
  const output = new Array(items.length);
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = index++;
      output[current] = await fn(items[current]);
    }
  });
  await Promise.all(workers);
  return output;
}

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
function saveJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked — keep working in memory */
  }
}

function loadSafeHistory() {
  return sanitizeLiveHistory(loadJSON(LS_HISTORY, []), HISTORY_MAX);
}

// Saved routes from every earlier version are the favorites: same storage
// key, same records. migrateFavorites only fills in missing defaults.
function loadStartupRoutes() {
  return sortSavedRoutes(migrateFavorites(loadJSON(LS_ROUTES, [])));
}


export default function App() {
  // One-click search: the form (draft) is the trip being searched. Favorites
  // (the persisted "saved routes") are optional shortcuts, and the comparison
  // queue is an optional batch. Demo favorites live in memory only, so Demo
  // can never overwrite what the user saved.
  const [routes, setRoutes] = useState(loadStartupRoutes);
  const [demoRoutes, setDemoRoutes] = useState(DEMO_ROUTES);
  const [settings, setSettings] = useState(() =>
    loadJSON(LS_SETTINGS, { proxyBase: "", theme: "day", dataMode: "live" })
  );
  const [history, setHistory] = useState(loadSafeHistory);
  const [draft, setDraft] = useState(() => newDraft());
  const [editingId, setEditingId] = useState(null);
  const [queue, setQueue] = useState([]);
  const [queueNotice, setQueueNotice] = useState(null);
  const [lastRun, setLastRun] = useState(null);
  const [requestScope, setRequestScope] = useState(() => new AbortController());
  const activeSearch = useRef(null);
  const liveForm = useRef(null);
  const [formErrors, setFormErrors] = useState([]);
  const [formNotice, setFormNotice] = useState(null);
  const [showPresets, setShowPresets] = useState(false);
  const [pax, setPax] = useState(1);
  const [filters, setFilters] = useState({ ...DEFAULT_UI_FILTERS });
  const [results, setResults] = useState([]);
  const [searchedAt, setSearchedAt] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [searched, setSearched] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showDataNote, setShowDataNote] = useState(false);
  const [activeTab, setActiveTab] = useState("rewards"); // rewards | sameFlight | cash
  const [recommendationPrefs, setRecommendationPrefs] = useState({ ...DEFAULT_RECOMMENDATION_PREFS });
  const [cppLibrary, setCppLibrary] = useState(EMPTY_CPP_LIBRARY);
  const [baseCppLibrary, setBaseCppLibrary] = useState(EMPTY_CPP_LIBRARY);
  const [cppLibraryError, setCppLibraryError] = useState("");
  const [liveFxRates, setLiveFxRates] = useState(() => loadJSON(LS_FX, {}));
  const [demoFxRates, setDemoFxRates] = useState({});
  const [demoCppLibrary, setDemoCppLibrary] = useState(null);
  const [cashAutoResults, setCashAutoResults] = useState(null);
  const [roundTripData, setRoundTripData] = useState(null);
  const [serpUsage, setSerpUsage] = useState({ available: false });

  useEffect(() => saveJSON(LS_ROUTES, routes), [routes]);
  useEffect(() => saveJSON(LS_SETTINGS, settings), [settings]);
  useEffect(() => saveJSON(LS_HISTORY, history), [history]);
  useEffect(() => saveJSON(LS_FX, liveFxRates), [liveFxRates]);
  useEffect(() => {
    let cancelled = false;
    if (settings.dataMode !== "live") {
      setSerpUsage({ available: false });
      return () => { cancelled = true; };
    }
    const signal = requestScope.signal;
    getSerpApiUsage(settings.proxyBase, signal).then((usage) => {
      if (!cancelled && !signal.aborted) setSerpUsage(usage);
    });
    return () => { cancelled = true; };
  }, [settings.proxyBase, settings.dataMode, requestScope]);

  async function refreshSerpUsage() {
    const signal = requestScope.signal;
    if (settings.dataMode !== "live" || signal.aborted) return;
    const usage = await getSerpApiUsage(settings.proxyBase, signal);
    if (!signal.aborted) setSerpUsage(usage);
  }
  useEffect(() => {
    let cancelled = false;
    loadCppLibrary()
      .then((library) => {
        if (cancelled) return;
        setBaseCppLibrary(library);
        const stored = loadStoredCppOverride();
        if (stored) {
          try {
            setCppLibrary(saveStoredCppOverride(stored));
          } catch {
            clearStoredCppOverride();
            setCppLibrary(library);
          }
        } else {
          setCppLibrary(library);
        }
        setCppLibraryError("");
      })
      .catch((err) => { if (!cancelled) setCppLibraryError(err.message || "CPP library failed to load"); });
    return () => { cancelled = true; };
  }, []);

  function applyCppOverride(document) {
    try {
      const nextLibrary = isDemo ? buildCppLibrary(document, { override: true }) : saveStoredCppOverride(document);
      if (isDemo) setDemoCppLibrary(nextLibrary);
      else setCppLibrary(nextLibrary);
      setCppLibraryError("");
      return nextLibrary;
    } catch (err) {
      setCppLibraryError(err.message || "CPP override could not be applied");
      throw err;
    }
  }

  function resetCppOverride() {
    if (isDemo) setDemoCppLibrary(baseCppLibrary);
    else {
      clearStoredCppOverride();
      setCppLibrary(baseCppLibrary);
    }
    setCppLibraryError("");
  }

  // Day/Night: flip the .dark class on <html>; tokens do the rest.
  useEffect(() => {
    document.documentElement.classList.toggle("dark", settings.theme === "night");
  }, [settings.theme]);

  // Any open information popover closes when the user clicks elsewhere.
  useEffect(() => {
    const closeOpenPopovers = (event) => {
      document.querySelectorAll("details[data-pb-popover][open]").forEach((details) => {
        if (!details.contains(event.target)) details.removeAttribute("open");
      });
    };
    document.addEventListener("pointerdown", closeOpenPopovers);
    return () => document.removeEventListener("pointerdown", closeOpenPopovers);
  }, []);

  const isDemo = settings.dataMode === "demo";
  const fxRates = isDemo ? demoFxRates : liveFxRates;
  const setFxRates = isDemo ? setDemoFxRates : setLiveFxRates;
  const displayCppLibrary = isDemo ? demoCppLibrary || baseCppLibrary : cppLibrary;
  const favorites = isDemo ? demoRoutes : routes;
  const setFavorites = isDemo ? setDemoRoutes : setRoutes;

  // Everything shown below the form describes the search that actually ran.
  const selectedRoutes = useMemo(() => lastRun?.trips || [], [lastRun]);
  const routeExpansion = useMemo(() => expandSelectedRoutes(selectedRoutes), [selectedRoutes]);
  const roundTripRoute = selectedRoutes.length === 1 && selectedRoutes[0].tripType === "roundtrip" ? selectedRoutes[0] : null;
  const roundTripPairs = useMemo(
    () => roundTripRoute ? roundTripDatePairs(roundTripRoute.date, roundTripRoute.returnDate, roundTripRoute.flex || 0) : [],
    [roundTripRoute?.date, roundTripRoute?.returnDate, roundTripRoute?.flex]
  );
  const draftTrip = useMemo(() => draftToTrip(draft, "draft"), [draft]);
  const draftValid = useMemo(() => validateTrip(draft, { live: !isDemo }).ok, [draft, isDemo]);
  const currentSignature = searchSignature({ trip: draftTrip, cabins: filters.cabins, programs: filters.programs, pax });
  const resultsArePrevious = Boolean(lastRun && (loading || lastRun.signature !== currentSignature ||
    (lastRun.kind === "comparison" && lastRun.queueSignature !== queueSignature(queue))));
  const resultPax = lastRun?.pax ?? pax;

  useEffect(() => {
    if (roundTripRoute && activeTab === "sameFlight") setActiveTab("rewards");
  }, [roundTripRoute, activeTab]);

  // v11.4.7 keeps the user's reward-cabin selection intact for round trips.
  // cashCabin remains on saved-route records only for backward compatibility
  // and Cash Fares tab prefilling; reward CPP cash searches use filters.cabins.
  const priorRoundTripRef = useRef(false);
  useEffect(() => {
    priorRoundTripRef.current = Boolean(roundTripRoute);
  }, [roundTripRoute?.id, roundTripRoute?.cashCabin]);

  // Cash tab fields follow the first selected route. A reward search also
  // sends its already-fetched live fare lists to the Cash Fares tab so the
  // same SerpApi lookups are not repeated.
  const prefillSource = selectedRoutes[0] || null;
  const cashPrefill = prefillSource
    ? {
        origin: prefillSource.origin,
        destination: prefillSource.destination,
        date: prefillSource.date,
        returnDate: prefillSource.returnDate || "",
        tripType: prefillSource.tripType || "oneway",
        cashCabin: prefillSource.cashCabin || "economy",
        flex: prefillSource.tripType === "roundtrip" ? Math.min(3, prefillSource.flex || 0) : prefillSource.flex || 0,
      }
    : null;
  // Keep the completed passenger count while the other result filters can narrow cached rows.
  const effectiveFilters = useMemo(() => ({ ...filters, pax: resultPax }), [filters, resultPax]);
  const valuedResults = useMemo(() => results.map((row) => enrichResult(row, displayCppLibrary, fxRates)), [results, displayCppLibrary, fxRates]);
  const foreignCurrencies = useMemo(() => currenciesNeedingFx(results), [results]);
  const filtered = useMemo(() => applyFilters(valuedResults, effectiveFilters), [valuedResults, effectiveFilters]);
  const displayedRoundTripData = useMemo(() => {
    if (!roundTripData) return null;
    if (!Array.isArray(roundTripData.scenarios)) return roundTripData;

    const sameProgram = [];
    const splitProgram = [];
    const directionalFilters = { ...effectiveFilters, maxTaxesUsd: "" };
    const maximumRoundTripTaxes = effectiveFilters.maxTaxesUsd === "" ? null : Number(effectiveFilters.maxTaxesUsd);
    const taxesPass = (combo) => maximumRoundTripTaxes == null ||
      (Number.isFinite(maximumRoundTripTaxes) && maximumRoundTripTaxes >= 0 && Number.isFinite(combo.taxesUsd) && combo.taxesUsd <= maximumRoundTripTaxes);
    for (const scenario of roundTripData.scenarios) {
      const outbound = applyFilters(
        (scenario.outboundRows || []).map((row) => enrichResult(row, displayCppLibrary, fxRates)),
        directionalFilters
      );
      const returning = applyFilters(
        (scenario.returnRows || []).map((row) => enrichResult(row, displayCppLibrary, fxRates)),
        directionalFilters
      );
      const scenarioCash = (roundTripData.cashRows || []).filter((row) =>
        row.origin === scenario.route.origin &&
        row.destination === scenario.route.destination &&
        row.datePairKey === scenario.pair.key
      );
      const combinations = buildRoundTripCombinations({
        outboundRows: outbound,
        returnRows: returning,
        cashRows: scenarioCash,
        pax: resultPax,
      });
      sameProgram.push(...combinations.sameProgram.filter(taxesPass));
      splitProgram.push(...combinations.splitProgram.filter(taxesPass));
    }

    const sortCombos = (left, right) => {
      const leftCost = Number.isFinite(left.economicCost) ? left.economicCost : Infinity;
      const rightCost = Number.isFinite(right.economicCost) ? right.economicCost : Infinity;
      const leftCash = Number.isFinite(left.cashFare) ? left.cashFare : Infinity;
      const rightCash = Number.isFinite(right.cashFare) ? right.cashFare : Infinity;
      return leftCost - rightCost ||
        ((right.cpp ?? right.derivedBlendedCpp ?? -Infinity) - (left.cpp ?? left.derivedBlendedCpp ?? -Infinity)) ||
        leftCash - rightCash || left.id.localeCompare(right.id);
    };
    const unique = (rows) => [...new Map(rows.map((row) => [row.id, row])).values()].sort(sortCombos).slice(0, 80);
    return {
      ...roundTripData,
      sameProgram: unique(sameProgram),
      splitProgram: unique(splitProgram),
      activeFilters: effectiveFilters,
    };
  }, [roundTripData, effectiveFilters, displayCppLibrary, fxRates, resultPax]);

  // ── Form, favorites, presets, comparison ───────────────────────────
  const clearFormFeedback = () => { setFormErrors([]); setFormNotice(null); };
  const updateDraft = (next) => { setDraft(next); if (formErrors.length) setFormErrors([]); if (formNotice) setFormNotice(null); };

  // The saved route is only touched by an explicit "Update favorite".
  const editFavorite = (route) => {
    setDraft(routeToDraft(route));
    setEditingId(route.id);
    clearFormFeedback();
    setShowPresets(false);
    requestAnimationFrame(() => document.getElementById("search-form-anchor")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  const cancelEdit = () => { setEditingId(null); clearFormFeedback(); };
  const editingFavorite = editingId ? favorites.find((route) => route.id === editingId) || null : null;

  const deleteRoute = (id) => {
    setFavorites((rs) => rs.filter((r) => r.id !== id));
    setQueue((q) => q.filter((trip) => trip.sourceId !== id));
    if (editingId === id) setEditingId(null);
  };
  const togglePin = (id) => setFavorites((rs) => rs.map((r) => (r.id === id ? { ...r, pinned: !r.pinned } : r)));

  const addRoute = (trip) => {
    const route = { ...trip, id: `${trip.origin}-${trip.destination}-${Date.now()}`, createdAt: Date.now() };
    setFavorites((rs) => [route, ...rs]);
    return route;
  };

  function saveFavorite(mode) {
    const check = validateTrip(draft, { live: !isDemo });
    if (!check.ok) { setFormErrors(check.errors); setFormNotice(null); return; }
    const trip = draftToTrip(draft, "save");
    const duplicate = findDuplicateFavorite(favorites, trip, mode === "update" ? editingId : null);
    if (duplicate) { setFormErrors([]); setFormNotice({ type: "error", text: `${formatTripLabel(trip)} is already a favorite.` }); return; }
    setFormErrors([]);
    if (mode === "update" && editingId) {
      const { id: _ignored, ...fields } = trip;
      setFavorites((rs) => rs.map((r) => (r.id === editingId ? { ...r, ...fields } : r)));
      setFormNotice({ type: "ok", text: `Favorite updated: ${formatTripLabel(trip)}.` });
    } else {
      const route = addRoute(trip);
      setFormNotice({ type: "ok", text: `Saved as favorite: ${formatTripLabel(trip)}.${isDemo ? " Demo favorites are kept in memory only." : ""}` });
      if (editingId) setEditingId(route.id);
    }
  }

  const pickPreset = (preset) => {
    setDraft((current) => applyPreset(current, preset));
    setShowPresets(false);
    clearFormFeedback();
    setFormNotice({ type: "ok", text: `Filled the form with ${preset.origin} → ${preset.destination}. Nothing was saved.` });
  };

  function queueTrip(trip, source) {
    const outcome = addToComparison(queue, { ...trip, id: `cmp-${Date.now()}-${queue.length}`, sourceId: source || null });
    setQueue(outcome.queue);
    setQueueNotice({ kind: outcome.kind, message: outcome.message, previous: outcome.previous || null });
  }
  function addDraftToComparison() {
    const check = validateTrip(draft, { live: !isDemo });
    if (!check.ok) { setFormErrors(check.errors); return; }
    setFormErrors([]);
    queueTrip(draftToTrip(draft, "queued"), null);
  }
  const addFavoriteToComparison = (route) => queueTrip(route, route.id);
  const removeFromComparison = (id) => { setQueue((q) => q.filter((trip) => trip.id !== id)); setQueueNotice(null); };
  const clearComparison = () => { setQueue([]); setQueueNotice(null); };
  const undoQueueSwitch = () => { if (queueNotice?.previous) setQueue(queueNotice.previous); setQueueNotice(null); };

  // Primary action: search the trip currently shown in the form. No saving,
  // no comparison batch, and no saved routes are required.
  function searchFromForm() {
    const check = validateTrip(draft, { live: !isDemo });
    if (!check.ok) { setFormErrors(check.errors); setFormNotice(null); return; }
    const trip = draftToTrip(draft, `run-${Date.now()}`);
    startSearch([trip], { kind: "form", error: (errors) => { setFormErrors(errors); } });
  }
  function runFavorite(route) {
    const check = validateTrip(route, { live: !isDemo });
    if (!check.ok) { editFavorite(route); setFormErrors(check.errors); return; }
    setDraft(routeToDraft(route));
    setEditingId(null);
    clearFormFeedback();
    setFavorites((rs) => rs.map((r) => (r.id === route.id ? { ...r, lastRunAt: Date.now() } : r)));
    startSearch([{ ...route }], { kind: "favorite", error: (errors) => setFormErrors(errors) });
  }
  function runComparison() {
    if (queue.length === 0) return;
    startSearch(queue, { kind: "comparison", error: (errors) => setQueueNotice({ kind: "full", message: errors[0].message, previous: null }) });
  }

  function startSearch(trips, { kind, error }) {
    if (activeSearch.current || !trips.length) return;
    const problems = trips.flatMap((trip) => validateTrip(trip, { live: !isDemo }).errors);
    if (filters.cabins.length === 0) problems.push({ field: "cabin", message: "Select at least one cabin." });
    if (filters.programs.length === 0) problems.push({ field: "programs", message: "Select at least one reward program in Advanced filters." });
    if (problems.length) { error(problems); return; }
    setFormErrors([]);
    setFormNotice(null);
    const nextRun = {
      kind,
      trips,
      cabins: [...filters.cabins],
      programs: [...filters.programs],
      pax,
      signature: kind === "favorite" ? searchSignature({ trip: trips[0], cabins: filters.cabins, programs: filters.programs, pax }) : currentSignature,
      queueSignature: kind === "comparison" ? queueSignature(trips) : null,
    };
    setActiveTab("rewards");
    void runSearch(nextRun);
    // On phones the results sit below the form, so bring them into view.
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      requestAnimationFrame(() => document.querySelector('[data-testid="results-header"]')?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
  }

  // ── Search across up to 5 one-way routes or one round trip ──────────
  async function runSearch(nextRun) {
    const { trips } = nextRun;
    // Locals describe THIS run, independent of the form and of render timing.
    const selectedRoutes = trips;
    const routeExpansion = expandSelectedRoutes(trips);
    const roundTripRoute = trips.length === 1 && trips[0].tripType === "roundtrip" ? trips[0] : null;
    const roundTripPairs = roundTripRoute ? roundTripDatePairs(roundTripRoute.date, roundTripRoute.returnDate, roundTripRoute.flex || 0) : [];
    const expandedRoutes = routeExpansion.routes;

    if (isDemo) {
      setLastRun(nextRun);
      if (roundTripRoute) {
        setResults([]);
        setRoundTripData(null);
        setSearchedAt(Date.now());
        setSearched(true);
        setError("Round-trip mode requires live provider data. Demo mode preserves the existing one-way examples and performs no API calls.");
        return;
      }
      const ts = Date.now();
      const demo = getDemoResultsForRoutes(expandedRoutes).map((row) => ({ ...row, checkedAt: ts }));
      setRoundTripData(null);
      setResults(demo);
      setSearchedAt(ts);
      setSearched(true);
      setError(demo.length ? "" : "No demo results match the selected route and date. Choose a dated example from Demo Favorites.");
      return;
    }

    const controller = new AbortController();
    const signal = AbortSignal.any([requestScope.signal, controller.signal]);
    activeSearch.current = controller;
    setLoading(true);
    setError("");
    try {
      if (roundTripRoute) {
        if (!roundTripPairs.length) throw new Error("Return date must be after the departure date.");
        const selectedCashCabins = [...filters.cabins];
        const awardTasks = expandedRoutes.flatMap((route) =>
          roundTripDatePairs(route.date, route.returnDate, route.flex || 0).map((pair) => ({ route, pair }))
        );

        const awardScenarios = await mapWithConcurrency(awardTasks, 2, async ({ route, pair }) => ({
          route,
          pair,
          awards: await searchRoundTripAwardScenario({
            proxyBase: settings.proxyBase,
            origin: route.origin,
            destination: route.destination,
            outboundDate: pair.outboundDate,
            returnDate: pair.returnDate,
            programIds: filters.programs,
            signal,
          }),
        }));

        signal.throwIfAborted();
        const selectedSet = new Set(selectedCashCabins);
        const cashTaskMap = new Map();
        for (const scenario of awardScenarios) {
          const outboundCabins = new Set((scenario.awards.outbound || []).map((row) => row.cabin).filter((cabin) => selectedSet.has(cabin)));
          const returnCabins = new Set((scenario.awards.return || []).map((row) => row.cabin).filter((cabin) => selectedSet.has(cabin)));
          for (const cabin of outboundCabins) {
            if (!returnCabins.has(cabin)) continue;
            const key = `${scenario.route.origin}|${scenario.route.destination}|${scenario.pair.key}|${cabin}`;
            cashTaskMap.set(key, { route: scenario.route, pair: scenario.pair, cabin });
          }
        }

        const cashTasks = serpUsage.exhausted ? [] : [...cashTaskMap.values()];
        const cashPerTask = await mapWithConcurrency(cashTasks, 1, ({ route, pair, cabin }) =>
          searchRoundTripCashFares({
            proxyBase: settings.proxyBase,
            origin: route.origin,
            destination: route.destination,
            departDate: pair.outboundDate,
            returnDate: pair.returnDate,
            flex: 0,
            cabin,
            adults: 1,
            datePairs: [pair],
            maxProviderRequests: 3,
            signal,
          })
        );

        signal.throwIfAborted();
        const ts = Date.now();
        const cashRows = cashPerTask.flat();
        const allAwardRows = [];
        const scenarios = awardScenarios.map((scenario) => {
          const outboundRows = assertLiveResults(scenario.awards.outbound || []).map((row) => ({ ...row, checkedAt: ts }));
          const returnRows = assertLiveResults(scenario.awards.return || []).map((row) => ({ ...row, checkedAt: ts }));
          allAwardRows.push(...outboundRows, ...returnRows);
          return { route: scenario.route, pair: scenario.pair, outboundRows, returnRows };
        });
        const safeAwardRows = dedupeExpandedResults(allAwardRows);
        const cashCabinsUsed = [...new Set(cashRows.map((row) => row.cabin))];
        const data = {
          route: roundTripRoute,
          scenarios,
          cashRows,
          cashCabins: selectedCashCabins,
          programIdsSearched: [...filters.programs],
          searchedAt: ts,
        };
        setLastRun(nextRun);
        setSearched(true);
        setResults(safeAwardRows);
        setRoundTripData(data);
        setSearchedAt(ts);
        setCashAutoResults({
          id: ts,
          tripType: "roundtrip",
          rows: cashRows,
          searchedAt: ts,
          cabins: selectedCashCabins,
          routeCount: 1,
          origin: roundTripRoute.origin,
          destination: roundTripRoute.destination,
          date: roundTripRoute.date,
          returnDate: roundTripRoute.returnDate,
          flex: roundTripRoute.flex || 0,
        });
        const cabinLabel = cashCabinsUsed.length ? cashCabinsUsed.join("+") : selectedCashCabins.join("+");
        const label = `${roundTripRoute.origin}⇄${roundTripRoute.destination} ${roundTripRoute.date}–${roundTripRoute.returnDate}${roundTripRoute.flex ? ` shift ±${roundTripRoute.flex}d` : ""} · ${cabinLabel}${pax > 1 ? ` · ${pax} pax` : ""}`;
        setHistory((historyRows) => [
          {
            id: `h-${ts}`,
            schemaVersion: 5,
            tripType: "roundtrip",
            dataMode: "live",
            label,
            ts,
            pax,
            cabins: nextRun.cabins,
            programs: nextRun.programs,
            routes: selectedRoutes,
            results: safeAwardRows.slice(0, 220),
            roundTripData: data,
          },
          ...historyRows,
        ].slice(0, HISTORY_MAX));
        return;
      }

      const perRoute = await mapWithConcurrency(expandedRoutes, 1, (r) =>
        searchAwardsWithCash({
          proxyBase: settings.proxyBase,
          origin: r.origin,
          destination: r.destination,
          date: r.date,
          programIds: filters.programs,
          flex: r.flex || 0,
          cabins: filters.cabins,
          includeCash: !serpUsage.exhausted,
          signal,
        })
      );
      signal.throwIfAborted();
      const ts = Date.now();
      const merged = dedupeExpandedResults(assertLiveResults(perRoute.flatMap((bundle) => bundle.awards))).map((row) => ({ ...row, checkedAt: ts }));
      const cashRoute = selectedRoutes[0] || null;
      const cashRows = [...new Map(
        perRoute
          .flatMap((bundle) => bundle.cashFares || [])
          .filter((row) => !cashRoute || (row.origin === cashRoute.origin && row.destination === cashRoute.destination))
          .map((row) => [row.id, row])
      ).values()];
      setLastRun(nextRun);
      setSearched(true);
      setRoundTripData(null);
      setResults(merged);
      setSearchedAt(ts);
      setCashAutoResults({
        id: ts,
        tripType: "oneway",
        rows: cashRows,
        searchedAt: ts,
        cabins: [...filters.cabins],
        routeCount: cashRoute ? 1 : 0,
        origin: cashRoute?.origin || "",
        destination: cashRoute?.destination || "",
        date: cashRoute?.date || "",
        returnDate: "",
        flex: cashRoute?.flex || 0,
      });

      const label =
        selectedRoutes
          .map((r) => `${r.origin}→${r.destination} ${r.date}${r.flex ? `±${r.flex}d` : ""}${r.nearbyOrigin || r.nearbyDestination ? " +nearby" : ""}`)
          .join(" · ") + (pax > 1 ? ` · ${pax} pax` : "");
      setHistory((h) =>
        [
          { id: `h-${ts}`, schemaVersion: 3, tripType: "oneway", dataMode: "live", label, ts, pax, cabins: nextRun.cabins, programs: nextRun.programs, routes: selectedRoutes, results: merged.slice(0, 180) },
          ...h,
        ].slice(0, HISTORY_MAX)
      );
    } catch (e) {
      if (!signal.aborted) {
        setError(e.message || "Search failed.");
        controller.abort();
      }
    } finally {
      if (activeSearch.current === controller) {
        activeSearch.current = null;
        setLoading(false);
        void refreshSerpUsage();
      }
    }
  }

  function cancelAwardSearch() {
    activeSearch.current?.abort();
    activeSearch.current = null;
    setLoading(false);
  }

  function clearResults() {
    cancelAwardSearch();
    setResults([]);
    setRoundTripData(null);
    setSearchedAt(null);
    setSearched(false);
    setError("");
    setLastRun(null);
  }

  // Clear all: results AND the comparison batch. The form and favorites stay.
  function clearAll() {
    clearResults();
    setQueue([]);
    setQueueNotice(null);
  }

  function loadHistory(id) {
    const entry = history.find((h) => h.id === id);
    if (!entry) return;
    if (settings.dataMode !== "live" || !isSafeLiveHistoryEntry(entry)) {
      setError("Saved-search history can only restore verified live results while Live mode is active.");
      return;
    }
    cancelAwardSearch();
    const savedRoutes = Array.isArray(entry.routes) ? entry.routes.filter((route) => route?.id) : [];
    const restored = savedRoutes.slice(0, entry.tripType === "roundtrip" ? 1 : MAX_SELECTED);
    const restoredDraft = restored.length ? routeToDraft(restored[0]) : draft;
    const restoredQueue = restored.length > 1 ? restored : [];
    const restoredPax = entry.pax || 1;
    const restoredCabins = entry.cabins || entry.roundTripData?.cashCabins || filters.cabins;
    const restoredPrograms = entry.programs || entry.roundTripData?.programIdsSearched || filters.programs;
    setDraft(restoredDraft);
    setEditingId(null);
    setQueue(restoredQueue);
    setQueueNotice(null);
    setFilters((current) => ({ ...current, cabins: restoredCabins, programs: restoredPrograms }));
    setLastRun({
      kind: restoredQueue.length ? "comparison" : "history",
      trips: restored,
      cabins: restoredCabins,
      programs: restoredPrograms,
      pax: restoredPax,
      signature: searchSignature({ trip: restoredDraft, cabins: restoredCabins, programs: restoredPrograms, pax: restoredPax }),
      queueSignature: restoredQueue.length ? queueSignature(restoredQueue) : null,
    });
    setResults(entry.results);
    const savedRoundTrip = entry.tripType === "roundtrip" ? entry.roundTripData || null : null;
    setRoundTripData(savedRoundTrip);
    if (savedRoundTrip?.cashRows?.length) {
      const route = savedRoutes[0] || savedRoundTrip.route || {};
      setCashAutoResults({
        id: `saved-${entry.id}-${Date.now()}`,
        tripType: "roundtrip",
        rows: savedRoundTrip.cashRows,
        searchedAt: entry.ts,
        cabins: savedRoundTrip.cashCabins?.length ? savedRoundTrip.cashCabins : [route.cashCabin || "economy"],
        routeCount: 1,
        origin: route.origin,
        destination: route.destination,
        date: route.date,
        returnDate: route.returnDate,
        flex: route.flex || 0,
        restoreOnly: true,
      });
    }
    setSearchedAt(entry.ts);
    setPax(restoredPax);
    setSearched(true);
    setError("");
    setActiveTab("rewards");
  }

  function toggleDemo() {
    requestScope.abort();
    setRequestScope(new AbortController());
    clearResults();
    setCashAutoResults(null);
    setSerpUsage({ available: false });
    setShowPresets(false);
    clearFormFeedback();
    setCppLibraryError("");
    if (!isDemo) {
      liveForm.current = { draft, queue, queueNotice, editingId, filters, pax, recommendationPrefs };
      setDraft(newDraft());
      setQueue([]);
      setQueueNotice(null);
      setEditingId(null);
      setFilters({ ...DEFAULT_UI_FILTERS });
      setPax(1);
      setRecommendationPrefs({ ...DEFAULT_RECOMMENDATION_PREFS });
      setDemoRoutes(DEMO_ROUTES);
      setDemoFxRates({});
      setDemoCppLibrary(null);
    } else {
      const previous = liveForm.current;
      setDraft(previous?.draft || newDraft());
      setQueue(previous?.queue || []);
      setQueueNotice(previous?.queueNotice || null);
      setEditingId(previous?.editingId || null);
      setFilters(previous?.filters || { ...DEFAULT_UI_FILTERS });
      setPax(previous?.pax || 1);
      setRecommendationPrefs(previous?.recommendationPrefs || { ...DEFAULT_RECOMMENDATION_PREFS });
    }
    setSettings((current) => ({ ...current, dataMode: isDemo ? "live" : "demo" }));
  }

  return (
    <div className="min-h-screen bg-paper text-ink">
      {/* ── Ops bar ── */}
      <header className="border-b-2 border-ink bg-paper">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-3 px-4 py-3">
          <h1 className="flex items-baseline gap-2 font-data text-lg font-bold tracking-[0.2em]">
            <span>POINTS<span className="text-magenta">BOARD</span></span>
            <span className="rounded border border-line bg-card px-1.5 py-0.5 text-[10px] font-bold tracking-normal text-ink-soft">v11.5.1</span>
          </h1>
          <p className="hidden text-xs text-ink-soft sm:block">
            award space · taxes · cash fares · cents per point
          </p>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {settings.dataMode === "live" && (() => {
              const state = quotaState(serpUsage);
              const percent = quotaPercent(serpUsage);
              const stateClass = {
                healthy: "border-emerald-600 bg-emerald-100 text-emerald-900",
                warning: "border-amber-500 bg-amber-100 text-amber-950",
                critical: "border-red-400 bg-red-100 text-red-900",
                exhausted: "border-red-900 bg-red-800 text-white",
                unavailable: "border-line bg-card text-ink-soft",
              }[state];
              return (
                <button
                  type="button"
                  onClick={() => void refreshSerpUsage()}
                  title={serpUsage.planRenewalDate ? `Renews ${serpUsage.planRenewalDate}` : "Refresh SerpApi usage"}
                  className={`rounded-full border-2 px-3.5 py-1.5 font-data text-[12px] font-bold shadow-sm ${stateClass}`}
                >
                  {quotaLabel(serpUsage)}{percent == null ? "" : ` · ${percent.toFixed(1)}% used`}
                </button>
              );
            })()}
            <span className={`rounded-full border px-2 py-0.5 font-data text-[10px] uppercase tracking-wider ${settings.dataMode === "live" ? "border-deal text-deal" : "border-warn text-warn"}`}>
              {settings.dataMode === "live" ? "live · seats.aero" : "demo · pre-built data"}
            </span>
            <label className="flex items-center gap-2 rounded-full border border-line bg-card px-2 py-1 font-data text-[10px] font-semibold uppercase tracking-wider">
              <span>Demo data</span>
              <input type="checkbox" checked={isDemo} onChange={toggleDemo} aria-label="Toggle demo data mode"/>
            </label>
            <button type="button" onClick={() => setShowDataNote((v) => !v)} className="rounded-full border border-line bg-card px-2 py-1 font-data text-[10px] uppercase">Mode details</button>
            <button
              type="button"
              onClick={() =>
                setSettings((s) => ({ ...s, theme: s.theme === "night" ? "day" : "night" }))
              }
              className="rounded border border-line bg-card px-2 py-1 text-xs hover:border-ink"
              aria-pressed={settings.theme === "night"}
              title="Toggle day/night theme"
            >
              {settings.theme === "night" ? "☀ Day" : "☾ Night"}
            </button>
            <button
              type="button"
              onClick={() => setShowSettings((s) => !s)}
              className="rounded border border-line bg-card px-2 py-1 text-xs hover:border-ink"
              aria-expanded={showSettings}
            >
              Settings
            </button>
          </div>
        </div>

        {settings.dataMode === "live" && serpUsage.exhausted && (
          <div className="border-t-2 border-red-950 bg-red-800">
            <p className="mx-auto max-w-[1440px] px-4 py-2.5 text-sm font-bold text-white">
              SerpApi monthly limit reached — Cash Fare search suspended until the following month{serpUsage.planRenewalDate ? ` (renews ${serpUsage.planRenewalDate})` : ""}. Award-space searches remain available.
            </p>
          </div>
        )}
        {settings.dataMode === "live" && serpUsage.warning && !serpUsage.exhausted && (
          <div className={`border-t ${serpUsage.critical ? "border-red-400 bg-red-100" : "border-amber-500 bg-amber-100"}`}>
            <p className={`mx-auto max-w-[1440px] px-4 py-2 text-[12px] font-semibold ${serpUsage.critical ? "text-red-900" : "text-amber-950"}`}>
              SerpApi quota warning: {serpUsage.thisMonthUsage} of {serpUsage.searchesPerMonth} searches used this cycle; {serpUsage.totalSearchesLeft} remaining{serpUsage.planRenewalDate ? ` until ${serpUsage.planRenewalDate}` : ""}. Cash-fare searches remain quota-guarded.
            </p>
          </div>
        )}
        {showDataNote && (
          <div className="border-t border-line bg-deal-soft">
            <p className="mx-auto max-w-[1440px] px-4 py-2 text-[11px] text-ink">
              <span className="font-semibold">Strict mode separation:</span> Live mode calls only seats.aero and the configured cash-fare service. Demo mode performs no award or cash-fare API calls and loads only clearly flagged pre-built scenarios. Turning Demo off clears demo results, and Live mode rejects demo-tagged history or returned rows.
            </p>
          </div>
        )}
        {showSettings && (
          <div className="border-t border-line bg-paper-deep">
            <div className="mx-auto flex max-w-[1440px] flex-wrap items-end gap-4 px-4 py-3">
              <label className="flex min-w-64 flex-1 flex-col gap-1 text-xs">
                Proxy base URL (optional)
                <input
                  value={settings.proxyBase}
                  onChange={(e) => setSettings((s) => ({ ...s, proxyBase: e.target.value.trim() }))}
                  placeholder="Leave empty — same origin as this app"
                  className="rounded border border-line bg-card px-2 py-1 font-data text-xs"
                />
              </label>
              <p className="w-full text-[11px] text-ink-soft">
                Served from your Cloudflare Worker, the app calls{" "}
                <code className="font-data">/api/search</code> on its own domain, so leave this
                empty. Only fill it in if you host the page somewhere else (e.g. GitHub Pages) and
                need to point it at your Cloudflare URL. Your seats.aero key always stays on the
                server.
              </p>
            </div>
          </div>
        )}
      </header>

      {/* ── Search form: the primary, one-click path ── */}
      <div id="search-form-anchor" />
      <SearchForm
        draft={draft}
        onDraftChange={updateDraft}
        filters={filters}
        onFiltersChange={setFilters}
        pax={pax}
        onPaxChange={setPax}
        editingFavorite={editingFavorite}
        onSearch={searchFromForm}
        onSaveFavorite={saveFavorite}
        onCancelEdit={cancelEdit}
        onBrowsePresets={() => setShowPresets(true)}
        onAddToComparison={addDraftToComparison}
        loading={loading}
        demo={isDemo}
        errors={formErrors}
        searchError={error}
        notice={formNotice}
        queueCount={queue.length}
        serpExhausted={Boolean(serpUsage.exhausted)}
      />
      {showPresets && <PresetPicker onPick={pickPreset} onClose={() => setShowPresets(false)} />}

      {/* ── Main grid ── */}
      <main className="mx-auto grid max-w-[1440px] grid-cols-1 gap-5 px-4 py-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="order-2 flex flex-col gap-5 lg:order-1">
          <RouteManager
            routes={favorites}
            demo={isDemo}
            editingId={editingId}
            queue={queue}
            queueNotice={queueNotice}
            loading={loading}
            onRun={runFavorite}
            onEdit={editFavorite}
            onDelete={deleteRoute}
            onTogglePin={togglePin}
            onAddToCompare={addFavoriteToComparison}
            onRemoveFromCompare={removeFromComparison}
            onRunComparison={runComparison}
            onClearComparison={clearComparison}
            onUndoQueue={undoQueueSwitch}
            onDismissQueueNotice={() => setQueueNotice(null)}
          />
        </aside>

        <section aria-label="Search results" className="order-1 min-w-0 lg:order-2">
          {/* ── Tabs: Reward Results ↔ Cash Fares ── */}
          <div className="mb-3 flex flex-wrap gap-1 border-b-2 border-line" role="tablist">
            {[
              ["rewards", "Recommendations + Results"],
              ["sameFlight", "Exact Same Flight"],
              ["cash", "Cash Fares"],
            ].map(([id, label]) => {
              const disabled = id === "sameFlight" && Boolean(roundTripRoute);
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === id}
                  aria-disabled={disabled}
                  disabled={disabled}
                  title={disabled ? "Exact Same Flight remains available for one-way searches; round trips are shown as paired outbound and return legs." : undefined}
                  onClick={() => !disabled && setActiveTab(id)}
                  className={`-mb-0.5 rounded-t border-2 border-b-0 px-4 py-2 font-data text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${
                    activeTab === id
                      ? id === "rewards"
                        ? "border-magenta bg-magenta/10 text-magenta-deep"
                        : id === "sameFlight"
                          ? "border-warn bg-warn/15 text-warn"
                          : "border-deal bg-deal-soft text-deal"
                      : "border-transparent bg-paper-deep text-ink-soft hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <FxPanel
            currencies={foreignCurrencies}
            fxRates={fxRates}
            onChange={setFxRates}
          />
          <CppReferencePanel library={displayCppLibrary} error={cppLibraryError} onApply={applyCppOverride} onReset={resetCppOverride} />

          <div hidden={activeTab !== "cash"}>
            <div className={activeTab === "cash" ? "rounded-b-md border border-deal bg-deal-soft/40 p-3" : ""}>
              <CashFares key={isDemo ? "demo" : "live"} proxyBase={settings.proxyBase} requestSignal={requestScope.signal} prefill={cashPrefill} autoResults={isDemo ? null : cashAutoResults} cashSearchSuspended={settings.dataMode === "live" && serpUsage.exhausted} renewalDate={serpUsage.planRenewalDate} demoMode={isDemo} />
            </div>
          </div>

          <div hidden={!["rewards", "sameFlight"].includes(activeTab)}>
            <div className={activeTab === "rewards" ? "rounded-b-md border border-magenta bg-magenta/5 p-3" : activeTab === "sameFlight" ? "rounded-b-md border border-warn bg-warn/5 p-3" : ""}>
          <div className="mb-3 rounded border border-ink bg-paper-deep p-3" data-testid="results-header">
            {selectedRoutes.length > 0 && (searched || loading) ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="ran-label">
                <span className="text-[10px] font-semibold uppercase tracking-[0.15em] text-ink-soft">Results for</span>
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 font-data">
                  {selectedRoutes.map((r) => (
                    <span key={r.id} className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
                      <span className="whitespace-nowrap text-lg font-bold">{r.origin}<span aria-hidden="true" className="mx-1 text-ink-soft">{r.tripType === "roundtrip" ? "⇄" : "→"}</span>{r.destination}</span>
                      <span className="text-xs text-ink-soft">
                        {r.date}{r.tripType === "roundtrip" && r.returnDate ? ` to ${r.returnDate}` : ""}
                        {(r.flex || 0) > 0 && <span className="text-magenta"> {r.tripType === "roundtrip" ? "shift " : ""}±{r.flex}d</span>}
                        {(r.nearbyOrigin || r.nearbyDestination) && <span className="text-deal"> +nearby</span>}
                      </span>
                      {r.tripType === "roundtrip" && <span className="rounded border border-magenta px-1 py-0.5 text-[9px] font-bold uppercase text-magenta">selected reward cabins → cash CPP</span>}
                    </span>
                  ))}
                </div>
                <span className="font-data text-[11px] text-ink-soft">
                  {cabinSummary(lastRun?.cabins || filters.cabins)} · {(lastRun?.pax || pax)} passenger{(lastRun?.pax || pax) === 1 ? "" : "s"}{isDemo ? " · demo data" : ""}
                  {searchedAt ? ` · ${new Date(searchedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : ""}
                </span>
                {resultsArePrevious && (
                  <span role="status" data-testid="previous-results-flag" className="flex flex-wrap items-center gap-2 rounded border border-warn bg-warn/15 px-2 py-1 text-[11px] font-semibold text-warn">
                    {loading ? "Previous results — a new search is running." : "Previous results — search inputs changed."}
                    <button type="button" onClick={searchFromForm} disabled={loading || !draftValid} className="rounded bg-magenta px-2 py-0.5 text-[11px] font-bold text-white disabled:opacity-40">Search the form now</button>
                  </span>
                )}
              </div>
            ) : (
              <p className="text-sm text-ink-soft">{loading ? "Searching award flights…" : <>Enter a trip above and press <span className="font-semibold text-ink">Search award flights</span>.</>}</p>
            )}

            {selectedRoutes.length > 0 && routeExpansion.routes.length !== selectedRoutes.length && (
              <div className="mt-2 w-full rounded border border-deal bg-deal-soft px-2 py-1 text-[11px] text-deal">
                Nearby-airport expansion: {selectedRoutes.length} route{selectedRoutes.length === 1 ? "" : "s"} → {routeExpansion.routes.length} bounded route combination{routeExpansion.routes.length === 1 ? "" : "s"}{routeExpansion.truncated ? " (capped to protect API quota)" : ""}.
              </div>
            )}
            {roundTripRoute && (
              <div className="mt-2 w-full rounded border border-magenta bg-magenta/5 px-2 py-1 text-[11px] text-ink">
                Round-trip mode will evaluate {routeExpansion.routes.length * roundTripPairs.length} route/date-pair scenario{routeExpansion.routes.length * roundTripPairs.length === 1 ? "" : "s"}. Dates shift together, cash flexibility is capped at ±3 days, and cash pricing is requested only for selected reward cabins that have award space in both directions.
              </div>
            )}
            {!isDemo && serpUsage.exhausted && (
              <div role="status" className="mt-2 w-full rounded border border-red-900 bg-red-100 px-2 py-1 text-[11px] font-semibold text-red-900">
                Cash pricing is unavailable this cycle (SerpApi limit reached). Award results are still live; cash fares, realized CPP, and cash savings show as unavailable.
              </div>
            )}

            <div className="mt-2 flex flex-wrap items-center gap-2">
              {settings.dataMode === "live" && history.length > 0 && (
                <select
                  value=""
                  onChange={(e) => e.target.value && loadHistory(e.target.value)}
                  aria-label="Load a saved recommendation search"
                  className="max-w-52 rounded border border-line bg-card px-1.5 py-1.5 text-xs"
                >
                  <option value="">Saved searches ({history.length})</option>
                  {history.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.label}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={clearResults}
                disabled={!searched && results.length === 0}
                className="rounded border border-ink bg-ink px-3 py-1.5 text-xs font-semibold text-paper hover:bg-magenta-deep hover:text-white disabled:opacity-40"
                title="Clear the search results only (the form, favorites and comparison stay)"
              >
                Clear results
              </button>
              <button
                type="button"
                onClick={clearAll}
                disabled={!searched && results.length === 0 && queue.length === 0}
                className="rounded border border-ink bg-ink px-3 py-1.5 text-xs font-semibold text-paper hover:bg-magenta-deep hover:text-white disabled:opacity-40"
                title="Clear the search results AND the comparison batch (the form and favorites stay)"
              >
                Clear all
              </button>
            </div>
          </div>

          {activeTab === "rewards" && !roundTripRoute && (
            <div className="mb-3 flex flex-wrap items-center gap-3 rounded border border-line bg-paper-deep px-3 py-2">
              <label htmlFor="sort-results" className="text-xs font-semibold uppercase tracking-[0.15em] text-heading">Sort by</label>
              <select id="sort-results" value={filters.sort} onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value }))} className="min-w-64 rounded border-2 border-magenta bg-magenta/10 px-2.5 py-2.5 text-sm font-semibold">
                <option value="cpp">Best CPP first</option>
                <option value="duration">Shortest travel time first</option>
                <option value="layover">Shortest layover time first</option>
                <option value="taxes">Lowest fees/taxes first</option>
                <option value="stops">Least number of stops first</option>
                <option value="points">Lowest points redemption first</option>
                <option value="economicCost">Lowest economic redemption cost first</option>
              </select>
            </div>
          )}

          {activeTab === "rewards" ? (
            roundTripRoute ? (
              <RoundTripResults data={displayedRoundTripData} loading={loading && !lastRun} error={lastRun && !isDemo ? "" : error} searched={searched} searchedAt={searchedAt} selectedPrograms={filters.programs} filters={effectiveFilters} />
            ) : (
              <>
                <RecommendationPanel
                  results={filtered}
                  prefs={recommendationPrefs}
                  onPrefsChange={setRecommendationPrefs}
                  dataMode={settings.dataMode || "live"}
                  cppLibrary={displayCppLibrary}
                  cppLibraryError={cppLibraryError}
                  fxRates={fxRates}
                  searchedAt={searchedAt}
                  pax={resultPax}
                />
                <FlightResults
                  results={filtered}
                  total={results.length}
                  loading={loading && !lastRun}
                  error={lastRun && !isDemo ? "" : error}
                  searched={searched}
                  routes={selectedRoutes}
                  pax={resultPax}
                  searchedAt={searchedAt}
                  dataMode={settings.dataMode || "live"}
                />
              </>
            )
          ) : (
            <SameFlightView results={filtered} pax={resultPax} dataMode={settings.dataMode || "live"} />
          )}
          </div>
          </div>
        </section>
      </main>

      <footer className="mx-auto max-w-[1440px] px-4 pb-6 text-[11px] text-ink-soft">
        Award data © seats.aero. Live mode never creates a synthetic cash fare. CPP uses an exact cash itinerary when flight numbers match; otherwise it is labeled as a probable schedule match, same-airline benchmark, or route/cabin benchmark. When no live fare is available, cash fare, CPP, and cash-based savings remain unavailable. CPP = ((cash fare − taxes and fees) ÷ points) × 100. <span className="font-data font-semibold text-magenta">build v11.5.1</span>
      </footer>
    </div>
  );
}
