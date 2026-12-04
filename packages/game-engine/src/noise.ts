import { hashFloat } from './rng';

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Gradient for lattice point from hash. */
function grad(seed: number, ix: number, iy: number, dx: number, dy: number): number {
  const a = hashFloat(seed, ix, iy) * Math.PI * 2;
  return Math.cos(a) * dx + Math.sin(a) * dy;
}

/** 2D Perlin gradient noise in approximately [-1, 1]. Deterministic for (seed, x, y). */
export function perlin2(seed: number, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const u = fade(fx);
  const v = fade(fy);
  const n00 = grad(seed, x0, y0, fx, fy);
  const n10 = grad(seed, x0 + 1, y0, fx - 1, fy);
  const n01 = grad(seed, x0, y0 + 1, fx, fy - 1);
  const n11 = grad(seed, x0 + 1, y0 + 1, fx - 1, fy - 1);
  return lerp(lerp(n00, n10, u), lerp(n01, n11, u), v) * 1.41421356;
}

/** Fractal Brownian motion, roughly [-1, 1]. */
export function fbm(seed: number, x: number, y: number, octaves = 4, lacunarity = 2, gain = 0.5): number {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * perlin2(seed + i * 1013, x * freq, y * freq);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

/** Ridged noise in [0, 1] — good for rivers (values near 1 on ridges of |noise|≈0). */
export function ridge(seed: number, x: number, y: number): number {
  return 1 - Math.abs(perlin2(seed, x, y));
}
