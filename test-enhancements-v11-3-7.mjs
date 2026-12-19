import assert from "node:assert/strict";
import fs from "node:fs";

const app = fs.readFileSync("src/App.jsx", "utf8");
const routes = fs.readFileSync("src/components/RouteManager.jsx", "utf8");
const cash = fs.readFileSync("src/components/CashFares.jsx", "utf8");
const api = fs.readFileSync("src/api/flightApi.js", "utf8");
const html = fs.readFileSync("index.html", "utf8");

// v11.5: the add-route form became the one-click search form; saving is optional.
const searchForm = fs.readFileSync("src/components/SearchForm.jsx", "utf8");
assert.equal((searchForm.match(/<form onSubmit=\{submit\}/g) || []).length, 1);
for (const label of ["Search award flights", "Save as favorite", "Browse presets", "Add to comparison", "Advanced filters", "Reverse route"]) {
  assert.ok(searchForm.includes(label), label);
}
for (const label of ["Favorites", "Hide routes", "Compare routes", "Run", "Edit"]) {
  assert.ok(routes.includes(label), label);
}
assert.ok(!routes.includes("Restore defaults"), "Restore defaults was replaced by Browse presets");

// Reward search reuses the same live cash datasets and passes them to the unchanged Cash Fares view.
assert.match(api, /export async function searchAwardsWithCash/);
assert.match(api, /cashRowsFromDatasets/);
assert.match(app, /searchAwardsWithCash\(/);
assert.match(app, /autoResults=\{isDemo \? null : cashAutoResults\}/); // Demo never receives live cash datasets
assert.match(cash, /autoResults/);
assert.match(cash, /setRows\(liveRows\)/);

// Previous controls remain present.
for (const label of ["Clear results", "Clear all", "Recommendations + Results", "Exact Same Flight", "Cash Fares"]) {
  assert.ok(app.includes(label));
}
for (const label of ["Get cash fares", "Clear fares", "Reset filters", "Saved searches"]) {
  assert.ok(cash.includes(label));
}

// The bookmark icon now uses the uploaded red-airplane PNG; the page title contains no airplane emoji.
assert.ok(fs.existsSync("public/red-airplane-favicon.png"));
assert.match(html, /red-airplane-favicon\.png/);
assert.doesNotMatch(html, /✈|✈️/);
assert.match(html, /PointsBoard v11\.5\.1/);

console.log("✓ v11.4.7 retained-v11.3.7 regression checks passed: original controls retained, add-route moved, cash fares reused, and uploaded red-airplane favicon configured");
