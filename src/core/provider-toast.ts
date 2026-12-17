/**
 * FamilyDashBoard — Provider "blocked-by-network" Toast
 *
 * when a provider transitions from
 * "ok"/"degraded" to "down" (3+ consecutive failures with no stale fallback),
 * surface a single, rate-limited toast so the user knows _which_ card is
 * silent because the corp proxy / hostile network blocked it — instead of
 * watching a perpetual "Loading…" spinner.
 *
 * Also surfaces a degradation toast when a provider first flips to "degraded".
 *
 * Design notes:
 *  - One toast per provider per `RATE_LIMIT_MS` window (default: 10 minutes).
 *  - Pure side-effect module — caller (provider-adapter) decides _when_ to
 *    notify; this module decides _whether_ to actually surface it.
 *  - No DOM in tests: `showToast` itself is a no-op when `#toast` is missing.
 */

import { showToast } from "../ui/toast";
import { nowMs } from "./temporal";
import { onProviderStatusChange } from "./provider";
import type { ProviderStatus } from "./provider";

const RATE_LIMIT_MS = 10 * 60 * 1000;

const _lastNotifyAt = new Map<string, number>();

// Track whether each provider was previously non-ok so recovery toasts only
// fire when the provider actually came back from a real degraded/down state.
const _wasNonOk = new Set<string>();
// Providers whose current incident already surfaced a toast (one per incident).
const _incidentToasted = new Set<string>();
let _unsubscribe: (() => void) | null = null;

/** While the device is offline every provider fails; the offline indicator covers it. */
function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/** True when the provider's open incident has already shown its single toast. */
export function hasIncidentToast(providerId: string): boolean {
  return _incidentToasted.has(providerId);
}

/**
 * Notify the user that a provider appears blocked by the network. Rate-limited
 * to one toast per `providerId` per 10-minute window.
 *
 * Caller responsibility: only invoke when (a) the provider has just flipped to
 * `down` AND (b) no stale cache fallback was served (otherwise the UX is fine).
 */
export function notifyProviderBlocked(
  providerId: string,
  displayName: string,
  now: number = nowMs(),
): boolean {
  if (isOffline()) return false;
  const last = _lastNotifyAt.get(providerId);
  if (last !== undefined && now - last < RATE_LIMIT_MS) {
    return false;
  }
  _lastNotifyAt.set(providerId, now);
  // Hebrew RTL message — terse, non-blocking.
  showToast(`⚠️ ${displayName}: חסום ע"י הרשת`, 5000);
  return true;
}

/**
 * Notify the user that a provider has degraded. Rate-limited per provider.
 */
export function notifyProviderDegraded(providerId: string, now: number = nowMs()): boolean {
  if (isOffline()) return false;
  const key = `${providerId}:degraded`;
  const last = _lastNotifyAt.get(key);
  if (last !== undefined && now - last < RATE_LIMIT_MS) {
    return false;
  }
  _lastNotifyAt.set(key, now);
  showToast(`🟡 ${providerId}: מגיב באיטיות`, 4000);
  return true;
}

/**
 * Notify the user that a provider has recovered from degraded or down state.
 * Rate-limited per provider. Only shown when previous status was non-ok.
 */
function notifyProviderRecovered(providerId: string, now: number = nowMs()): boolean {
  const key = `${providerId}:recovered`;
  const last = _lastNotifyAt.get(key);
  if (last !== undefined && now - last < RATE_LIMIT_MS) {
    return false;
  }
  _lastNotifyAt.set(key, now);
  showToast(`✅ ${providerId}: חזר לתקינות`, 3500);
  return true;
}

/**
 * Wire the automatic incident toast listener. An incident runs from a provider's
 * first non-ok status until it recovers and gets at most one opening toast plus
 * one recovery toast; escalating from degraded to down stays silent (the status
 * is visible in diagnostics) and nothing is shown while the device is offline.
 * Call once during app init.
 */
export function initProviderDegradationToasts(): void {
  if (_unsubscribe !== null) return;
  _unsubscribe = onProviderStatusChange((id: string, newStatus: ProviderStatus) => {
    if (newStatus === "ok") {
      if (_wasNonOk.delete(id) && _incidentToasted.delete(id)) notifyProviderRecovered(id);
      return;
    }
    if (_wasNonOk.has(id)) return;
    _wasNonOk.add(id);
    const shown =
      newStatus === "degraded" ? notifyProviderDegraded(id) : notifyProviderBlocked(id, id);
    if (shown) _incidentToasted.add(id);
  });
}

/**
 * Reset the rate-limit window. Test-only.
 * @internal
 */
export function _resetProviderToast(): void {
  _unsubscribe?.();
  _unsubscribe = null;
  _lastNotifyAt.clear();
  _wasNonOk.clear();
  _incidentToasted.clear();
}
