import { hashFloat } from './rng';
import type { BiomeId } from '@parallel/shared';

export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'snow' | 'fog' | 'wind' | 'storm';

export interface Weather {
  kind: WeatherKind;
  /** 0..1 */
  intensity: number;
  /** Wind direction (radians) and strength 0..1, for particles. */
  windAngle: number;
  wind: number;
  /** Slot start/end, ms. */
  from: number;
  until: number;
}

/** Weather changes every slot (default 20 real minutes) per 4×4-chunk region. */
export const WEATHER_SLOT_MS = 20 * 60 * 1000;

function monthOf(ms: number) {
  return new Date(ms).getUTCMonth();
}

/** Deterministic weather for a region at a time. No external API, same everywhere. */
export function weatherAt(seed: number, cx: number, cy: number, biome: BiomeId, nowMs: number): Weather {
  const slot = Math.floor(nowMs / WEATHER_SLOT_MS);
  const rx = Math.floor(cx / 4);
  const ry = Math.floor(cy / 4);
  const r = hashFloat(seed ^ 0x5eed, rx, ry, slot);
  const r2 = hashFloat(seed ^ 0x77a1, rx, ry, slot);
  const month = monthOf(nowMs);
  const winter = month === 11 || month <= 1;
  const cold = biome === 'snow' || (winter && biome !== 'desert');
  const dry = biome === 'desert';

  let kind: WeatherKind;
  if (dry) {
    kind = r < 0.75 ? 'clear' : r < 0.9 ? 'wind' : 'cloudy';
  } else if (cold) {
    kind = r < 0.35 ? 'clear' : r < 0.55 ? 'cloudy' : r < 0.85 ? 'snow' : r < 0.93 ? 'fog' : 'wind';
  } else {
    kind = r < 0.45 ? 'clear' : r < 0.65 ? 'cloudy' : r < 0.82 ? 'rain' : r < 0.88 ? 'storm' : r < 0.94 ? 'fog' : 'wind';
  }
  return {
    kind,
    intensity: 0.35 + r2 * 0.65,
    windAngle: hashFloat(seed, rx, ry, slot + 7) * Math.PI * 2,
    wind: kind === 'wind' || kind === 'storm' ? 0.6 + r2 * 0.4 : r2 * 0.3,
    from: slot * WEATHER_SLOT_MS,
    until: (slot + 1) * WEATHER_SLOT_MS,
  };
}
