import { describe, expect, it } from 'vitest';
import { building, newBatch, placeHorses, placeRide, setFacadeDetail } from './models';

const coaster = (detail: number) => {
  setFacadeDetail(detail);
  const B = newBatch();
  building(B, 'roller_coaster', 0, 1, false, 42, 53, 0.035);
  return B.rides![0]!;
};

describe('roller coaster ride', () => {
  it('has a closed, time-ordered lap: slow up the lift hill, fast down the drop', () => {
    const r = coaster(2);
    expect(r.trains).toBe(2);
    for (let i = 0; i < r.n; i++) expect(r.time[i + 1]!).toBeGreaterThan(r.time[i]!);
    expect(r.lap).toBeGreaterThan(12);
    expect(r.lap).toBeLessThan(45);
    const speeds = Array.from({ length: r.n }, (_, i) => r.ds / (r.time[i + 1]! - r.time[i]!));
    let top = 0;
    for (let i = 0; i < r.n; i++) if (r.frames[i * 12 + 1]! > r.frames[top * 12 + 1]!) top = i;
    expect(Math.max(...speeds.slice(0, top))).toBeLessThan(0.7);
    expect(Math.max(...speeds.slice(top))).toBeGreaterThan(2);
  });

  it('keeps the two trains apart and places every car on finite, orthonormal frames', () => {
    const r = coaster(2);
    const out = new Float32Array(r.trains * r.cars * 16);
    let minGap = Infinity;
    for (let t = 0; t < r.lap; t += 0.05) {
      placeRide(r, t - r.offset, out);
      for (const v of out) expect(Number.isFinite(v)).toBe(true);
      // distance between the head cars of both trains
      const d = Math.hypot(out[12]! - out[r.cars * 16 + 12]!, out[13]! - out[r.cars * 16 + 13]!, out[14]! - out[r.cars * 16 + 14]!);
      minGap = Math.min(minGap, d);
      for (let c = 0; c < r.trains * r.cars; c++) {
        const o = c * 16;
        const len = Math.hypot(out[o]!, out[o + 1]!, out[o + 2]!);
        expect(len).toBeGreaterThan(0.95);
        expect(len).toBeLessThan(1.05);
      }
    }
    expect(minGap).toBeGreaterThan(r.cars * r.gap + 0.3);
  });

  it('runs a single train on the low tier', () => {
    expect(coaster(0).trains).toBe(1);
    setFacadeDetail(2);
  });
});

describe('carousel horses', () => {
  it('bob in opposite phase', () => {
    const B = newBatch();
    building(B, 'carousel', 0, 1, false, 38, 59, 0.035);
    const h = B.spinners![0]!.horses!;
    const out = new Float32Array((h.at.length / 4) * 16);
    placeHorses(h, 0.4, out);
    const y0 = out[13]!;
    const y1 = out[16 + 13]!;
    expect(Math.abs(y0 - h.at[1]! + (y1 - h.at[5]!))).toBeLessThan(1e-6);
    expect(Math.abs(y0 - y1)).toBeGreaterThan(0.01);
  });
});
