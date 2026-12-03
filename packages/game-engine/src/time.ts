import { GAME_EPOCH_MS } from '@parallel/shared';

export type DayPhase = 'dawn' | 'morning' | 'day' | 'sunset' | 'night';

export interface GameClock {
  /** Index of the game day since epoch. */
  day: number;
  /** 0..24 fractional hour. */
  hour: number;
  minute: number;
  phase: DayPhase;
  /** 0 (darkest night) … 1 (full daylight). */
  light: number;
  /** 0..1 how much artificial lights (windows, lamps) should glow. */
  lamps: number;
  /** Real ms until the next game hour. */
  msToNextHour: number;
}

export function gameClock(nowMs: number, dayLengthMs: number, epochMs = GAME_EPOCH_MS): GameClock {
  const elapsed = Math.max(0, nowMs - epochMs);
  const day = Math.floor(elapsed / dayLengthMs);
  const frac = (elapsed % dayLengthMs) / dayLengthMs;
  const hour = frac * 24;
  const minute = Math.floor((hour % 1) * 60);
  const phase: DayPhase =
    hour >= 5 && hour < 7 ? 'dawn' : hour >= 7 && hour < 11 ? 'morning' : hour >= 11 && hour < 17 ? 'day' : hour >= 17 && hour < 20 ? 'sunset' : 'night';
  const light = lightAt(hour);
  const lamps = Math.min(1, Math.max(0, (0.75 - light) / 0.45));
  const msPerHour = dayLengthMs / 24;
  const msToNextHour = Math.ceil((1 - (hour % 1)) * msPerHour);
  return { day, hour, minute, phase, light, lamps, msToNextHour };
}

function smooth(t: number) {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

/** Daylight curve: night 0.15, ramps up 5→8, full 8→17, ramps down 17→20.5. */
export function lightAt(hour: number): number {
  const NIGHT = 0.15;
  if (hour < 5 || hour >= 20.5) return NIGHT;
  if (hour < 8) return NIGHT + (1 - NIGHT) * smooth((hour - 5) / 3);
  if (hour < 17) return 1;
  return NIGHT + (1 - NIGHT) * (1 - smooth((hour - 17) / 3.5));
}

/** Ambient tint (RGB 0..255) for a given hour, used by the client night overlay. */
export function ambientTint(hour: number): [number, number, number] {
  // Key-frames: night violet-blue, dawn pink, day white, sunset orange.
  const keys: [number, [number, number, number]][] = [
    [0, [92, 82, 170]],
    [4.5, [92, 82, 170]],
    [6, [235, 170, 175]],
    [8, [255, 255, 255]],
    [16.5, [255, 255, 255]],
    [18.5, [255, 178, 120]],
    [20.5, [110, 90, 175]],
    [24, [92, 82, 170]],
  ];
  for (let i = 1; i < keys.length; i++) {
    const [h1, c1] = keys[i]!;
    const [h0, c0] = keys[i - 1]!;
    if (hour <= h1) {
      const t = (hour - h0) / (h1 - h0 || 1);
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * t),
        Math.round(c0[1] + (c1[1] - c0[1]) * t),
        Math.round(c0[2] + (c1[2] - c0[2]) * t),
      ];
    }
  }
  return [255, 255, 255];
}
