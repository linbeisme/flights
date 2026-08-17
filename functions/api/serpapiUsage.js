const ACCOUNT_URL = "https://serpapi.com/account.json";

function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function normalizeSerpApiUsage(data = {}) {
  const searchesPerMonth = finiteNumber(data.searches_per_month);
  const thisMonthUsage = finiteNumber(data.this_month_usage);
  const reportedLeft = finiteNumber(data.total_searches_left ?? data.plan_searches_left);
  const calculatedLeft = searchesPerMonth != null && thisMonthUsage != null
    ? Math.max(0, searchesPerMonth - thisMonthUsage)
    : null;
  const totalSearchesLeft = reportedLeft != null ? Math.max(0, reportedLeft) : calculatedLeft;
  const warningThreshold = searchesPerMonth != null ? Math.max(1, Math.floor(searchesPerMonth * 0.75) + 1) : 188;
  const usagePercent = searchesPerMonth && thisMonthUsage != null ? Math.max(0, (thisMonthUsage / searchesPerMonth) * 100) : null;
  return {
    available: true,
    thisMonthUsage,
    searchesPerMonth,
    planSearchesLeft: finiteNumber(data.plan_searches_left),
    totalSearchesLeft,
    planRenewalDate: data.plan_renewal_date || null,
    warningThreshold,
    usagePercent,
    warning: usagePercent != null && usagePercent > 75,
    critical: usagePercent != null && usagePercent > 95 && usagePercent < 100,
    exhausted: usagePercent != null ? usagePercent >= 100 : totalSearchesLeft != null && totalSearchesLeft <= 0,
  };
}

export async function getSerpApiUsage(apiKey) {
  if (!apiKey) return { available: false, reason: "SERPAPI_KEY is not configured" };
  const response = await fetch(`${ACCOUNT_URL}?api_key=${encodeURIComponent(apiKey)}`);
  if (!response.ok) throw new Error(`SerpApi Account API ${response.status}`);
  const data = await response.json();
  if (data?.error) throw new Error(data.error);
  return normalizeSerpApiUsage(data);
}

export function quotaAllows(usage, requiredRequests = 1) {
  const required = Math.max(1, Number(requiredRequests) || 1);
  return usage?.available === true && Number.isFinite(usage.totalSearchesLeft) && usage.totalSearchesLeft >= required;
}
