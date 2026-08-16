import { isOriginAllowed, jsonResponse, preflightResponse } from "./_shared.js";
import { getSerpApiUsage } from "./serpapiUsage.js";

export async function onRequest({ request, env }) {
  if (request.method === "OPTIONS") return preflightResponse(request, env);
  if (!isOriginAllowed(request, env)) return jsonResponse({ error: "Origin not allowed" }, 403, request, env);
  if (request.method !== "GET") return jsonResponse({ error: "Method not allowed" }, 405, request, env);
  if (!env.SERPAPI_KEY) return jsonResponse({ available: false, reason: "SERPAPI_KEY is not configured" }, 200, request, env);
  try {
    const usage = await getSerpApiUsage(env.SERPAPI_KEY);
    return jsonResponse(usage, 200, request, env);
  } catch (error) {
    return jsonResponse({ available: false, reason: `SerpApi usage unavailable: ${error.message}` }, 200, request, env);
  }
}
