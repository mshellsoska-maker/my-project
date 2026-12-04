/**
 * Graphics quality presets. "auto" picks a level from the device (CPU cores, memory, GPU, screen) and then
 * steps down once at runtime if the measured frame rate stays low. Saved per device in localStorage.
 */
export type QualityLevel = 'low' | 'medium' | 'high';
export type QualityPref = 'auto' | QualityLevel;
/** Block decoration detail (three/decor.ts): 0 = flat ground marks only, 1 = + main props, 2 = everything. */
export type DecorLevel = 0 | 1 | 2;

export interface Quality {
  level: QualityLevel;
  /** Renderer pixel ratio cap (1 = CSS pixels; 2 = sharp on retina). */
  pixelRatio: number;
  antialias: boolean;
  shadows: boolean;
  shadowMap: number;
  softShadows: boolean;
  /** Ambient population per developed chunk. */
  cars: number;
  walkers: number;
  /** Of the cars, how many are buses (they stop at bus stops). */
  buses: number;
  /** Cyclists in the bike lanes of roads along X. */
  cyclists: number;
  /** Chance that a walker comes with a companion (counts toward `walkers`). */
  pairs: number;
  /** NPCs and cars cast shadows. */
  crowdShadows: boolean;
  /** Seasonal drift particles, glass blur in UI. */
  effects: boolean;
  /** Additive warm light pools on the ground at night (street lamps, shopfronts, doors). */
  lightPools: boolean;
  /** Facade detail: 0 = simplest (no railings, icons, rooftop clutter), 1 = most, 2 = everything. */
  facadeDetail: number;
  /** Block decoration (fences, parked cars, terraces, containers…): 0 = flat ground marks only, 1 = + main props, 2 = all. */
  decor: DecorLevel;
}

const PRESETS: Record<QualityLevel, Omit<Quality, 'pixelRatio'> & { maxRatio: number }> = {
  low: { level: 'low', maxRatio: 1, antialias: false, shadows: false, shadowMap: 512, softShadows: false, cars: 3, walkers: 2, buses: 1, cyclists: 0, pairs: 0.2, crowdShadows: false, effects: false, lightPools: false, facadeDetail: 0, decor: 0 },
  medium: { level: 'medium', maxRatio: 1.5, antialias: true, shadows: true, shadowMap: 1024, softShadows: false, cars: 5, walkers: 4, buses: 1, cyclists: 1, pairs: 0.3, crowdShadows: false, effects: true, lightPools: true, facadeDetail: 1, decor: 1 },
  high: { level: 'high', maxRatio: 2, antialias: true, shadows: true, shadowMap: 2048, softShadows: true, cars: 7, walkers: 6, buses: 2, cyclists: 2, pairs: 0.35, crowdShadows: true, effects: true, lightPools: true, facadeDetail: 2, decor: 2 },
};

const PREF_KEY = 'parallel.gfx';
const AUTO_KEY = 'parallel.gfx.auto';
const PERF_KEY = 'parallel.perf';

export const getPref = (): QualityPref => {
  const v = localStorage.getItem(PREF_KEY);
  return v === 'low' || v === 'medium' || v === 'high' ? v : 'auto';
};
export const setPref = (p: QualityPref) => {
  localStorage.setItem(PREF_KEY, p);
  if (p === 'auto') localStorage.removeItem(AUTO_KEY);
};
const ICONS_KEY = 'parallel.cityIcons';
/** Icons over city services (job center, bank, shops…). Personal markers (home, work…) are always shown. */
export const cityIcons = () => localStorage.getItem(ICONS_KEY) !== '0';
export const setCityIcons = (on: boolean) => localStorage.setItem(ICONS_KEY, on ? '1' : '0');
export const perfOverlay = () => localStorage.getItem(PERF_KEY) === '1' || new URLSearchParams(location.search).has('perf');
export const setPerfOverlay = (on: boolean) => localStorage.setItem(PERF_KEY, on ? '1' : '0');

/** Remembers a runtime downgrade so "auto" starts at the level that actually ran smoothly. */
export const rememberAuto = (l: QualityLevel) => localStorage.setItem(AUTO_KEY, l);

function gpuName(): string {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl');
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  } catch {
    return '';
  }
}

export function detectLevel(): QualityLevel {
  const saved = localStorage.getItem(AUTO_KEY);
  if (saved === 'low' || saved === 'medium' || saved === 'high') return saved;
  const cores = navigator.hardwareConcurrency ?? 4;
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
  const gpu = gpuName();
  if (/SwiftShader|llvmpipe|Mali-[4T]|Adreno \(TM\) [2-5]\d\d|PowerVR SGX/i.test(gpu) || cores <= 2 || mem <= 2) return 'low';
  if (/Apple GPU|Adreno \(TM\) [67]\d\d|Mali-G7\d|Mali-G6[1-9]|Xclipse|NVIDIA|Radeon|Intel\(R\) (Iris|Arc)/i.test(gpu) && cores >= 6 && mem >= 4) return 'high';
  return cores >= 8 && mem >= 6 ? 'high' : 'medium';
}

let activeDecor: DecorLevel = 1;
/** Decor level of the last resolved quality (chunk building reads it when the caller passes none). */
const DEV_DECOR = import.meta.env.DEV ? new URLSearchParams(location.search).get('decor') : null;
export const decorLevel = (): DecorLevel => (DEV_DECOR === '0' || DEV_DECOR === '1' || DEV_DECOR === '2' ? (Number(DEV_DECOR) as DecorLevel) : activeDecor);

export function resolveQuality(pref: QualityPref = getPref()): Quality {
  const level = pref === 'auto' ? detectLevel() : pref;
  const { maxRatio, ...p } = PRESETS[level];
  activeDecor = p.decor;
  return { ...p, pixelRatio: Math.min(window.devicePixelRatio || 1, maxRatio) };
}

export const lowerLevel = (l: QualityLevel): QualityLevel | null => (l === 'high' ? 'medium' : l === 'medium' ? 'low' : null);
