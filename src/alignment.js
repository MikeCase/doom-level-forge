// Sidedef texture-width alignment helpers (pure ESM, no Node built-ins).
// Textures with a width that is a multiple of 64 and >= 64 tile on their own
// width grid; everything narrower/irregular aligns to the 64-unit grid.

export function isWidthGrid(w) {
  return Number.isInteger(w) && w >= 64 && w % 64 === 0;
}

/** xoff that aligns startCoord (texture left edge) to the texture/64 grid. */
export function alignXoff(startCoord, width) {
  const grid = isWidthGrid(width) ? width : 64;
  const mod = ((startCoord % grid) + grid) % grid;
  return mod === 0 ? 0 : grid - mod;
}

/** Primary texture name of a sidedef (middle, then upper, then lower). */
export function primaryTexture(sd) {
  for (const k of ['middle', 'upper', 'lower']) {
    const n = sd[k];
    if (typeof n === 'string' && n !== '-') return n;
  }
  return null;
}

/**
 * Compute the canonical xoff for a sidedef whose left edge is at startCoord.
 * textures may be a Map of name -> { w } or a plain object.
 */
export function xoffForTextures(textures, sd, startCoord) {
  const name = primaryTexture(sd);
  if (!name) return 0;
  const tex = textures instanceof Map ? textures.get(name) : textures[name];
  if (!tex) return 0;
  return alignXoff(startCoord, tex.w);
}

/** Alignment grid (texture width or 64) for a texture width. */
export function alignmentGrid(width) {
  return isWidthGrid(width) ? width : 64;
}
