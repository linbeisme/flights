import assert from "node:assert/strict";
import fs from "node:fs";
import { normalizeSerpApiUsage } from "./functions/api/serpapiUsage.js";
import { quotaState, quotaPercent } from "./src/api/serpapiQuota.js";
import { segmentMetadata } from "./src/api/flightApi.js";

function usage(used, total = 250) {
  return normalizeSerpApiUsage({ searches_per_month: total, this_month_usage: used, total_searches_left: Math.max(0, total-used) });
}
assert.equal(quotaState(usage(0)), "healthy");
assert.equal(quotaState(usage(187)), "healthy");
assert.equal(quotaState(usage(188)), "warning");
assert.equal(quotaState(usage(237)), "warning");
assert.equal(quotaState(usage(238)), "critical");
assert.equal(quotaState(usage(249)), "critical");
assert.equal(quotaState(usage(250)), "exhausted");
assert.equal(quotaPercent(usage(250)), 100);
console.log("✓ SerpApi status bands: ≤75% green, >75–95% yellow, >95–<100% light red, ≥100% dark red/suspended");

const metadata = segmentMetadata([
  { FlightNumber: "BR67", FareClass: "I", AircraftName: "77W", AircraftCode: "77W" },
  { FlightNumber: "BR68", FareClass: "I", AircraftName: "789", AircraftCode: "789" },
]);
assert.equal(metadata.aircraft, "77W / 789");
assert.equal(metadata.fareClasses, "I");
assert.equal(metadata.segmentDetails.length, 2);
console.log("✓ Seats.aero segment AircraftName/AircraftCode and FareClass are normalized without inventing missing data");

const app = fs.readFileSync("src/App.jsx", "utf8");
const recommendation = fs.readFileSync("src/components/RecommendationPanel.jsx", "utf8");
const flightResults = fs.readFileSync("src/components/FlightResults.jsx", "utf8");
const cashFares = fs.readFileSync("src/components/CashFares.jsx", "utf8");
const roundTrip = fs.readFileSync("src/components/RoundTripResults.jsx", "utf8");
assert.match(app, /v11\.4\.7/);
assert.match(app, /Cash Fare search suspended until the following month/);
assert.match(app, /bg-red-800/);
assert.match(app, /bg-amber-100/);
assert.match(app, /bg-emerald-100/);
assert.match(recommendation, /text-lg font-extrabold/);
assert.match(recommendation, /text-xl font-extrabold/);
assert.match(recommendation, /Aircraft:/);
assert.match(recommendation, /Fare class:/);
assert.match(flightResults, /Aircraft:/);
assert.match(flightResults, /Fare class:/);
assert.match(cashFares, /cashSearchSuspended/);
assert.match(roundTrip, /Fare class/);
console.log("✓ v11.4.7 UI enlargements, metadata display, and 100% manual cash-search suspension are wired in");
