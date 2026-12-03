import { describe, expect, it } from 'vitest';
import { BUILDINGS } from './catalog/buildings';
import { roomGrid } from './interiors';
import { fitsSlot, planInterior } from './interiorPlan';

const sig = (p: ReturnType<typeof planInterior>) => JSON.stringify(p!.rooms.map((r) => [r.objects.map((o) => [o.kind, o.x, o.y]), r.doors.map((d) => [d.x, d.y])]));

describe('interior plans', () => {
  it('are deterministic and differ between buildings', () => {
    expect(sig(planInterior({ type: 'house_sys', seed: 7 }))).toBe(sig(planInterior({ type: 'house_sys', seed: 7 })));
    const looks = new Set(Array.from({ length: 12 }, (_, i) => sig(planInterior({ type: 'house_sys', seed: i + 1 })) + planInterior({ type: 'house_sys', seed: i + 1 })!.style.wall));
    expect(looks.size).toBeGreaterThanOrEqual(11);
  });

  it('keeps every door and usable object reachable in every building type and seed', () => {
    for (const b of BUILDINGS)
      for (let seed = 1; seed <= 25; seed++) {
        const p = planInterior({ type: b.id, seed, level: 5, renovation: seed % 4 });
        if (!p) continue;
        for (const room of p.rooms) {
          const g = roomGrid(room);
          for (const d of room.doors) expect(g[d.y * room.w + d.x], `${b.id}/${seed}/${room.id} door ${d.id}`).toBe(0);
          for (const ob of room.objects) {
            expect(ob.x >= 0 && ob.y >= 0 && ob.x + ob.w <= room.w && ob.y + ob.d <= room.d, `${b.id}/${seed}/${room.id}/${ob.id}`).toBe(true);
          }
        }
        // doors point to rooms that exist
        for (const room of p.rooms) for (const d of room.doors) if (d.kind !== 'exit') expect(p.rooms.some((r) => r.id === d.to), `${b.id} ${d.to}`).toBe(true);
      }
  });

  it('homes grow rooms with their level and take furniture into slots', () => {
    const l1 = planInterior({ type: 'house_sys', seed: 3 })!;
    const l5 = planInterior({ type: 'house_sys', seed: 3, level: 5 })!;
    expect(l5.rooms.length - l1.rooms.length).toBe(4);
    expect(l5.rooms.map((r) => r.id)).toEqual(expect.arrayContaining(['study', 'guest', 'gym', 'cinema']));
    expect(l1.slots.length).toBeGreaterThan(5);
    const slot = l1.slots.find((s) => s.w >= 2 && s.d >= 2)!;
    expect(fitsSlot('furniture_bed', slot)).toBe(true);
    expect(fitsSlot('furniture_bed', { w: 1, d: 1 })).toBe(false);
    expect(fitsSlot('bread', slot)).toBe(false);
    const withBed = planInterior({ type: 'house_sys', seed: 3, decor: { [slot.id]: 'furniture_bed' } })!;
    const bed = withBed.rooms.find((r) => r.id === slot.room)!.objects.find((o) => o.item === 'furniture_bed');
    expect(bed).toMatchObject({ kind: 'bed', x: slot.x, y: slot.y });
    // a business has no decor slots; renovation changes the finishes
    const cafe = planInterior({ type: 'cafe', seed: 9 })!;
    expect(cafe.slots).toHaveLength(0);
    expect(planInterior({ type: 'cafe', seed: 9, renovation: 3 })!.style.tier).toBe(3);
  });
});
