/**
 * Night lighting without real lights: the chunk "lit" batch carries a per-vertex `aLight` attribute
 * (see LitBuilder in models.ts) and a small shader patch turns it into emissive light:
 *  - windows (aLight.y > 0): a random subset glows warm after dusk; each window re-rolls on/off every
 *    25–95 s, and the lit share follows the game hour (busy evening, few lights late at night);
 *  - glows (aLight.y ≤ 0): signs, lamp heads, awnings shine in their own vertex colour × -aLight.y.
 * Everything is driven by three uniforms set once per frame: no geometry rebuilds, no extra draw calls.
 */
import * as THREE from 'three';

export interface NightUniforms {
  /** 0..1 how much artificial light is on (game clock `lamps`). */
  uLamps: { value: number };
  /** 0..1 share of windows lit right now (see windowShare). */
  uShare: { value: number };
  /** Seconds (kept small, < 1 day, for float precision); slowly re-rolls which windows are lit. */
  uTime: { value: number };
  /** Overall emissive strength. */
  uGlow: { value: number };
}

/** Share of windows lit by game hour: people come home at dusk, go to bed after midnight. */
export function windowShare(hour: number): number {
  const keys: [number, number][] = [
    [0, 0.42],
    [2, 0.24],
    [4.5, 0.16],
    [6, 0.4],
    [8, 0.3],
    [16, 0.3],
    [18, 0.62],
    [20.5, 0.78],
    [22.5, 0.66],
    [24, 0.42],
  ];
  for (let i = 1; i < keys.length; i++) {
    const [h1, v1] = keys[i]!;
    const [h0, v0] = keys[i - 1]!;
    if (hour <= h1) return v0 + (v1 - v0) * ((hour - h0) / (h1 - h0));
  }
  return keys[0]![1];
}

/** Patches the chunk "lit" material: emissive comes from aLight + vertex colours (see file header). */
export function patchLitMaterial(m: THREE.MeshStandardMaterial): NightUniforms {
  const u: NightUniforms = { uLamps: { value: 0 }, uShare: { value: 0.6 }, uTime: { value: 0 }, uGlow: { value: 1.7 } };
  m.emissive.set('#000000');
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec2 aLight;
uniform float uLamps;
uniform float uShare;
uniform float uTime;
varying vec3 vGlow;`,
      )
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
{
  vec3 g;
  if (aLight.y > 0.0) {
    float k = aLight.x;
    float period = 25.0 + 70.0 * fract(k * 13.71);
    float slot = mod(floor(uTime / period + k * 7.0), 89.0);
    float h = fract(sin(k * 127.1 + slot * 3.117) * 43758.5453);
    float on = step(h, uShare * aLight.y);
    float t = fract(k * 37.3);
    vec3 warm = vec3(1.0, 0.56, 0.22) * (0.75 + 0.5 * fract(k * 5.17));
    vec3 cream = vec3(1.0, 0.8, 0.5);
    vec3 cool = vec3(0.45, 0.62, 1.0);
    g = (t < 0.68 ? warm : t < 0.9 ? cream : cool) * on;
  } else {
    g = vColor.rgb * -aLight.y;
  }
  vGlow = g * uLamps;
}`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uGlow;
varying vec3 vGlow;`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += vGlow * uGlow;');
  };
  m.customProgramCacheKey = () => 'parallel-lit-v1';
  return u;
}

/** Car lights: emissive = vertex colour × emissiveIntensity, so headlights glow white and tail lights red. */
export function patchVertexEmissive(m: THREE.MeshStandardMaterial) {
  m.emissive.set('#ffffff');
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance *= vColor.rgb;');
  };
  m.customProgramCacheKey = () => 'parallel-vertex-emissive-v1';
}

/** White radial falloff for additive light pools; the pool colour comes from vertex colours. */
export function poolTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,0.95)');
  gr.addColorStop(0.25, 'rgba(255,255,255,0.6)');
  gr.addColorStop(0.6, 'rgba(255,255,255,0.18)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
