// ZDBSP node builder wrapper. Uses the vendored wasm build via a relative ESM
// import (browser-safe: the wasm is located via import.meta.url inside vendor).
import { buildNodesVanilla } from '../vendor/zdbsp-wasm/index.mjs';
import { validateCompiledWad } from './wad.js';

/**
 * Compile a temporary geometry PWAD (Uint8Array) into a finished vanilla
 * PWAD with SEGS/SSECTORS/NODES/REJECT/BLOCKMAP.
 * Returns { wad, stats, warnings, errors }.
 */
export async function buildNodes(wadBytes, mapName, level) {
  // NOTE: passing an explicit mapName to the vendored wasm build returns the
  // input unchanged (0 nodes) in zdbsp-wasm as shipped. Omitting it makes
  // ZDBSP auto-detect the single map in the PWAD and build nodes correctly.
  // The output still starts with the MAP01 marker followed by the 10 lumps.
  void mapName;
  const result = await buildNodesVanilla(wadBytes);
  if (!result || !result.success) {
    const msg = result && result.error ? result.error : 'unknown error';
    throw new Error(`ZDBSP failed: ${msg}`);
  }
  const wad = result.data instanceof Uint8Array ? result.data : new Uint8Array(result.data);
  const check = validateCompiledWad(wad, level, { requireGameConf: false });
  const warnings = [];
  if (!check.ok) {
    warnings.push(...check.errors.map((e) => `ZDBSP output: ${e}`));
  }
  if (!check.ok) {
    throw new Error(`ZDBSP output validation failed: ${check.errors.join('; ')}`);
  }
  return { wad, stats: result.stats || {}, warnings };
}

export { validateCompiledWad };
