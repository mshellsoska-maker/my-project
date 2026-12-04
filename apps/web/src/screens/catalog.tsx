/**
 * Design system + asset catalog: palette, type, and every procedural 3D asset rendered by the same code the
 * world uses (isometric thumbnails). Doubles as a visual regression page for art changes.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import * as THREE from 'three';
import { BUILDINGS } from '@parallel/shared';
import { batchThumb, characterThumb, charKey, crowdThumb, thumbnail } from '../game/thumbs';
import { TILE_COLORS } from '../game/three/chunk';
import { bench, building, lamp, tree, vehicle, type Season } from '../game/three/models';
import { NPC_LOOKS } from '../game/looks';
import { portalPreview } from '../game/three/tunnels';
import { bikeGeo, streetPreview } from '../game/three/street';
import { STREET_KINDS } from '@parallel/world-generator';
import { DECOR_SAMPLES, decorSample } from '../game/three/decor';
import { nameOf } from '../lib/names';
import { Tile } from '@parallel/shared';

const PALETTE: [string, string, string][] = [
  ['Background', '#10141E', 'bg'],
  ['Surface', '#1C2333', 'surface'],
  ['Primary', '#6366F1', 'primary'],
  ['Accent', '#22D3EE', 'cyan'],
  ['Success', '#34D399', 'success'],
  ['Rewards', '#FBBF24', 'reward'],
  ['Text', '#F1F5F9', 'text'],
];

function Thumb({ k, make, label, sub }: { k: string; make: () => THREE.Object3D; label: string; sub?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    thumbnail(k, make, (u) => live && setUrl(u));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k]);
  return (
    <div className="flex flex-col items-center rounded-[14px] border border-white/[0.06] bg-gradient-to-b from-surface2/80 to-surface/60 p-1.5">
      <div className="flex aspect-square w-full items-center justify-center">{url ? <img src={url} alt={label} className="h-full w-full object-contain" /> : <div className="h-6 w-6 animate-pulse rounded-full bg-white/10" />}</div>
      <div className="w-full truncate text-center text-[11px] leading-tight font-bold">{label}</div>
      {sub && <div className="w-full truncate text-center text-[10px] text-muted">{sub}</div>}
    </div>
  );
}

function Section({ title, children, cols = 3 }: { title: string; children: ReactNode; cols?: number }) {
  return (
    <section className="mb-5">
      <h3 className="mb-2 text-[13px] font-bold tracking-wide text-cyan uppercase">{title}</h3>
      <div className={`grid gap-2 ${cols === 4 ? 'grid-cols-4' : cols === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>{children}</div>
    </section>
  );
}

const NATURE = ['oak', 'pine', 'snowpine', 'palm', 'bush', 'flowers', 'rock', 'cactus', 'streettree'];
const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];
/** Extra silhouettes of the landmark types (variant 0 of every type is in the main list). */
const LANDMARK_VARIANTS: [string, number, Season][] = [
  ['skyscraper', 1, 'summer'],
  ['skyscraper', 2, 'summer'],
  ['skyscraper', 3, 'summer'],
  ['sky_residence', 1, 'summer'],
  ['sky_residence', 2, 'summer'],
  ['sky_residence', 3, 'winter'],
  ['villa', 1, 'summer'],
  ['villa', 0, 'winter'],
  ['carousel', 1, 'winter'],
];

function vehicleThumb(kind: 'car' | 'van' | 'bus', c: number) {
  return () => {
    const [g, l] = vehicle(kind, c);
    const grp = new THREE.Group();
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.4, metalness: 0.15 });
    grp.add(new THREE.Mesh(g, m), new THREE.Mesh(l, m));
    return grp;
  };
}

export function CatalogScreen() {
  const { t } = useTranslation();
  return (
    <div>
      <Section title={t('catalog.palette')} cols={4}>
        {PALETTE.map(([n, hex]) => (
          <div key={n} className="overflow-hidden rounded-[12px] border border-white/[0.08]">
            <div className="h-12" style={{ background: hex }} />
            <div className="bg-surface px-1.5 py-1">
              <div className="text-[11px] font-bold">{n}</div>
              <div className="num text-[10px] text-muted">{hex}</div>
            </div>
          </div>
        ))}
      </Section>
      <section className="mb-5">
        <h3 className="mb-2 text-[13px] font-bold tracking-wide text-cyan uppercase">{t('catalog.type')}</h3>
        <div className="rounded-[14px] border border-white/[0.06] bg-surface/70 p-3">
          <div className="font-display text-2xl font-bold">PARALLEL · Space Grotesk</div>
          <div className="font-display text-lg font-semibold">Твой второй мир · 0123456789</div>
          <div className="mt-1 text-sm">Manrope — Основной текст интерфейса. The quick brown fox jumps over the lazy dog.</div>
          <div className="num mt-1 text-sm font-bold text-reward">◎ 12,450 · ⚡ 87/100</div>
        </div>
      </section>
      <Section title={t('catalog.buildings')}>
        {BUILDINGS.map((b) => (
          <Thumb key={b.id} k={`b:${b.id}`} label={nameOf(b.id)} sub={b.style} make={batchThumb(b.id, (B) => building(B, b.id, 0, 1, false, 0, 0), 'summer')} />
        ))}
        {LANDMARK_VARIANTS.map(([id, v, season]) => (
          <Thumb
            key={`${id}:${v}:${season}`}
            k={`bv:${id}:${v}:${season}`}
            label={nameOf(id)}
            sub={season === 'winter' ? `v${v} · ${t('catalog.winter')}` : `v${v}`}
            make={batchThumb(`bv:${id}:${v}:${season}`, (B) => building(B, id, v, 1, false, 0, 0), season)}
          />
        ))}
        <Thumb k="b:construction" label={t('catalog.construction')} make={batchThumb('c', (B) => building(B, 'apartment', 0, 1, true, 0, 0), 'summer')} />
      </Section>
      <Section title={t('catalog.nature')}>
        {NATURE.map((n) => (
          <Thumb key={n} k={`n:${n}`} label={n} make={batchThumb(n, (B) => tree(B.solid, 0, 0, 0, n, 3), 'summer')} />
        ))}
      </Section>
      <Section title={t('catalog.seasons')} cols={4}>
        {SEASONS.map((s) => (
          <Thumb
            key={s}
            k={`s:${s}`}
            label={t(`catalog.${s}`)}
            make={batchThumb(
              s,
              (B) => {
                B.solid.box(-0.2, -0.04, -0.2, 3.4, 0.04, 2.4, s === 'winter' ? '#eef3f8' : s === 'autumn' ? '#a6b552' : '#7cc35a');
                building(B, 'house_sys', 1, 1, false, 0, 0);
                tree(B.solid, 2.6, 0.5, 0, 'oak', 2);
                tree(B.solid, 2.6, 1.6, 0, 'pine', 4);
              },
              s,
            )}
          />
        ))}
      </Section>
      <Section title={t('catalog.props')}>
        <Thumb k="p:lamp" label="lamp" make={batchThumb('lamp', (B) => lamp(B, 0, 0, 0, 0))} />
        <Thumb k="p:bench" label="bench" make={batchThumb('bench', (B) => bench(B.solid, 0, 0, 0, true))} />
        <Thumb k="p:tunnel" label="tunnel" make={batchThumb('tunnel', portalPreview, 'summer')} />
        <Thumb
          k="p:fountain"
          label="fountain"
          make={batchThumb('fountain', (B) => {
            B.solid.add('cyl12', 0, 0.08, 0, 1.2, 0.16, 1.2, '#d9d2c4');
            B.water.add('cyl12', 0, 0.14, 0, 1.05, 0.04, 1.05, '#7fd3f0');
            B.solid.add('cyl8', 0, 0.3, 0, 0.1, 0.4, 0.1, '#e8e2d6');
          })}
        />
        {STREET_KINDS.map((k) => (
          <Thumb key={k} k={`st:${k}`} label={k} make={batchThumb(`st:${k}`, streetPreview(k), 'summer')} />
        ))}
        {(['busstop', 'bin', 'parking'] as const).map((k) => (
          <Thumb key={`w:${k}`} k={`stw:${k}`} label={k} sub={t('catalog.winter')} make={batchThumb(`stw:${k}`, streetPreview(k, 'winter'), 'winter')} />
        ))}
      </Section>
      <Section title={t('catalog.decor')}>
        {DECOR_SAMPLES.map(([label, it]) => (
          <Thumb key={label} k={`d:${label}`} label={label} sub={it.kind} make={batchThumb(`d:${label}`, (B) => decorSample(B, it), 'summer')} />
        ))}
        {DECOR_SAMPLES.filter(([l]) => ['parked car', 'cafe terrace', 'shed', 'hay bales', 'barn', 'orchard tree', 'harvest corner', 'farm pond', 'crops', 'snowman / leaves / picnic', 'sled / birdhouse', 'Christmas tree / big bed', 'flower bed', 'lot for sale'].includes(l)).map(([label, it]) => (
          <Thumb key={`w:${label}`} k={`dw:${label}`} label={label} sub={t('catalog.winter')} make={batchThumb(`dw:${label}`, (B) => decorSample(B, it), 'winter')} />
        ))}
      </Section>
      <Section title={t('catalog.vehicles')}>
        {[0, 1, 2, 4, 5, 7].map((c) => (
          <Thumb key={c} k={`v:car:${c}`} label={`car ${c + 1}`} make={vehicleThumb('car', c)} />
        ))}
        <Thumb k="v:van" label="van" make={vehicleThumb('van', 3)} />
        <Thumb k="v:bus" label="bus" make={vehicleThumb('bus', 0)} />
        <Thumb k="v:bike" label="cyclist" make={() => new THREE.Mesh(bikeGeo(1, true), new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.7 }))} />
      </Section>
      <Section title={t('catalog.people')} cols={4}>
        {NPC_LOOKS.slice(0, 8).map((a, i) => (
          <Thumb key={i} k={charKey(a)} label={`#${i + 1}`} sub={`${a.hair} · ${a.top}`} make={characterThumb(a)} />
        ))}
        {(['walker', 'sitter', 'balloon', 'seller'] as const).map((kind, i) => (
          <Thumb key={kind} k={`crowd:${kind}`} label={kind} sub="crowd" make={crowdThumb(kind, NPC_LOOKS[i + 2])} />
        ))}
      </Section>
      <Section title={t('catalog.ground')} cols={4}>
        {Object.entries(TILE_COLORS).map(([id, c]) => (
          <div key={id} className="overflow-hidden rounded-[12px] border border-white/[0.08]">
            <div className="h-9" style={{ background: c }} />
            <div className="truncate bg-surface px-1.5 py-1 text-[10px] font-semibold">{Object.entries(Tile).find(([, v]) => String(v) === id)?.[0].toLowerCase()}</div>
          </div>
        ))}
      </Section>
    </div>
  );
}
