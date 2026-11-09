/**
 * Undici import that preserves the process-global dispatcher.
 *
 * Node's `--use-env-proxy` fills the legacy global dispatcher slot with an
 * agent built from `HTTPS_PROXY` and friends. Undici's module top level
 * installs a plain `Agent` whenever the primary slot is unset — which is always
 * the case under `--use-env-proxy`, because Node writes only this legacy slot.
 * Importing Undici therefore replaces the proxy agent with a direct one and
 * strips the proxy from the process-global `fetch` the harness uses for model
 * requests. This module imports Undici, then puts the displaced dispatcher
 * back, so a proxy-configured process keeps its proxy.
 *
 * @module @deepseek-ai/dsh-web-fetch-http/undici
 */

/**
 * The process-global dispatcher slot Node's `--use-env-proxy` fills with an
 * agent built from `HTTPS_PROXY` and friends.
 *
 * Undici 8 records its global dispatcher in `undici.globalDispatcher.2` and
 * mirrors it into this legacy slot. Its module top level installs a plain
 * `Agent` into both slots whenever the primary slot is unset — which is always
 * the case under `--use-env-proxy`, because Node writes only this legacy slot.
 */
const LEGACY_GLOBAL_DISPATCHER_SLOT = Symbol.for('undici.globalDispatcher.1')

/** Symbol-keyed reads and writes on `globalThis` need one widening point. */
type SymbolKeyedGlobals = Record<symbol, unknown>

/**
 * Import Undici, then put back the global dispatcher the import displaced.
 *
 * A slot that was empty before the import is left as Undici installed it, so
 * a process that configured no proxy keeps Undici's own default.
 *
 * @param load - module loader, overridden only by focused tests.
 * @returns the Undici module namespace.
 */
export async function importUndici(
  load: () => Promise<typeof import('undici')> = () => import('undici'),
): Promise<typeof import('undici')> {
  const displaced = (globalThis as unknown as SymbolKeyedGlobals)[LEGACY_GLOBAL_DISPATCHER_SLOT]
  const undici = await load()
  // Undici defines the slot writable and non-configurable, so assignment is the
  // only way back to the displaced value.
  if (displaced !== undefined) {
    (globalThis as unknown as SymbolKeyedGlobals)[LEGACY_GLOBAL_DISPATCHER_SLOT] = displaced
  }
  return undici
}
