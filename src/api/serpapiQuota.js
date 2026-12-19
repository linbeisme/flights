async function fetchJson(url, timeoutMs = 15000, signal) {
  signal?.throwIfAborted();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: signal ? AbortSignal.any([controller.signal, signal]) : controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function getSerpApiUsage(proxyBase = "", signal) {
  const base = (proxyBase || "").replace(/\/$/, "");
  try {
    return await fetchJson(`${base}/api/serpapi-usage`, 15000, signal);
  } catch (error) {
    return { available: false, reason: error.message || "SerpApi usage unavailable" };
  }
}

export function quotaPercent(usage) {
  if (!usage?.available || !Number.isFinite(usage.thisMonthUsage) || !Number.isFinite(usage.searchesPerMonth) || usage.searchesPerMonth <= 0) return null;
  return Math.max(0, (usage.thisMonthUsage / usage.searchesPerMonth) * 100);
}

export function quotaState(usage) {
  const percent = quotaPercent(usage);
  if (percent == null) return "unavailable";
  if (percent >= 100) return "exhausted";
  if (percent > 95) return "critical";
  if (percent > 75) return "warning";
  return "healthy";
}

export function quotaLabel(usage) {
  if (!usage?.available || !Number.isFinite(usage.thisMonthUsage) || !Number.isFinite(usage.searchesPerMonth)) return "SerpApi usage unavailable";
  const left = Number.isFinite(usage.totalSearchesLeft) ? usage.totalSearchesLeft : Math.max(0, usage.searchesPerMonth - usage.thisMonthUsage);
  return `SerpApi ${usage.thisMonthUsage} / ${usage.searchesPerMonth} · ${left} left`;
}
