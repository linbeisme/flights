import assert from "node:assert/strict";
import fs from "node:fs";
import { normalizeSerpApiUsage } from "./functions/api/serpapiUsage.js";
import { onRequest as usageHandler } from "./functions/api/serpapi-usage.js";
import { onRequest as cashFareHandler } from "./functions/api/cashfare.js";

const normalized = normalizeSerpApiUsage({
  searches_per_month: 250,
  this_month_usage: 200,
  plan_searches_left: 50,
  total_searches_left: 50,
  plan_renewal_date: "2026-09-14",
});
assert.equal(normalized.warningThreshold, 188);
assert.equal(normalized.warning, true);
assert.equal(normalized.totalSearchesLeft, 50);
assert.equal(normalized.planRenewalDate, "2026-09-14");
console.log("✓ retained SerpApi quota warning behavior under v11.4.7 thresholds");

{
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const parsed = new URL(url);
    assert.match(parsed.pathname, /account/);
    return new Response(JSON.stringify({
      api_key: "MUST_NOT_LEAK",
      account_email: "private@example.com",
      searches_per_month: 250,
      this_month_usage: 201,
      total_searches_left: 49,
      plan_searches_left: 49,
      plan_renewal_date: "2026-09-14",
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const response = await usageHandler({ request: new Request("https://app.test/api/serpapi-usage"), env: { SERPAPI_KEY: "secret" } });
    const text = await response.text();
    const body = JSON.parse(text);
    assert.equal(body.thisMonthUsage, 201);
    assert.equal(body.warning, true);
    assert.doesNotMatch(text, /MUST_NOT_LEAK|private@example\.com|secret/);
  } finally { globalThis.fetch = originalFetch; }
}
console.log("✓ SerpApi usage endpoint exposes quota only and never leaks account/key details");

{
  const originalFetch = globalThis.fetch;
  let searchCalls = 0;
  globalThis.fetch = async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname.includes("/account")) {
      return new Response(JSON.stringify({ searches_per_month: 250, this_month_usage: 250, total_searches_left: 0, plan_searches_left: 0 }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    searchCalls += 1;
    throw new Error("Search endpoint must not be called when quota is exhausted");
  };
  try {
    const response = await cashFareHandler({
      request: new Request("https://app.test/api/cashfare?origin=LAX&destination=JFK&date=2026-10-10&cabin=economy&list=1"),
      env: { SERPAPI_KEY: "test" },
    });
    const body = await response.json();
    assert.equal(body.source, "unavailable");
    assert.match(body.reason, /quota guard blocked/);
    assert.equal(searchCalls, 0);
  } finally { globalThis.fetch = originalFetch; }
}
console.log("✓ exhausted SerpApi quota blocks cash searches before consuming a search");

{
  const originalFetch = globalThis.fetch;
  const searchCalls = [];
  globalThis.fetch = async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname.includes("/account")) {
      return new Response(JSON.stringify({ searches_per_month: 250, this_month_usage: 240, total_searches_left: 10, plan_searches_left: 10 }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    searchCalls.push(parsed);
    if (!parsed.searchParams.has("departure_token")) {
      return new Response(JSON.stringify({ best_flights: [1,2,3,4].map((n) => ({
        price: 4000 + n * 100,
        departure_token: `token-${n}`,
        total_duration: 700,
        flights: [{ airline: "Example", flight_number: `EX ${n}`, departure_airport: { time: "2026-10-10 08:00" }, arrival_airport: { time: "2026-10-10 20:00" } }],
        layovers: [],
      })) }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({ best_flights: [{
      price: 5000,
      total_duration: 700,
      flights: [{ airline: "Example", flight_number: "EX 99", departure_airport: { time: "2026-10-20 08:00" }, arrival_airport: { time: "2026-10-20 20:00" } }],
      layovers: [],
    }] }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const response = await cashFareHandler({
      request: new Request("https://app.test/api/cashfare?origin=LAX&destination=TPE&date=2026-10-10&returnDate=2026-10-20&tripType=roundtrip&cabin=business&list=1&maxProviderRequests=3"),
      env: { SERPAPI_KEY: "test" },
    });
    const body = await response.json();
    assert.equal(body.providerRequests, 3);
    assert.equal(searchCalls.length, 3, "round trip must use one initial request plus at most two follow-ups");
  } finally { globalThis.fetch = originalFetch; }
}
console.log("✓ round-trip SerpApi consumption is capped at 3 provider requests per cabin/date pair");

const app = fs.readFileSync("src/App.jsx", "utf8");
const flightApi = fs.readFileSync("src/api/flightApi.js", "utf8");
const routeManager = fs.readFileSync("src/components/SearchForm.jsx", "utf8"); // v11.5: this copy now lives in the search form
const worker = fs.readFileSync("worker/index.js", "utf8");
assert.match(app, /cabins: filters\.cabins/);
assert.match(app, /returnCabins\.has\(cabin\)/);
assert.match(app, /mapWithConcurrency\(cashTasks, 1/);
assert.match(app, /SerpApi quota warning/);
assert.match(flightApi, /selectedCabins\.has\("business"\)/);
assert.match(flightApi, /quotaCap/);
assert.match(routeManager, /Only cabins with award space in both directions are sent to SerpApi/);
assert.match(worker, /\/api\/serpapi-usage/);
console.log("✓ selected-cabin-only CPP flow and quota UI are retained in v11.4.7");
