/**
 * Renders a character portrait with the same 3D model as the world, into a 2D canvas. One small shared
 * offscreen WebGL renderer serves every avatar on screen.
 */
import * as THREE from 'three';
import type { Appearance } from '@parallel/shared';
import { makeCharacter } from './three/character';

let ctx: { r: THREE.WebGLRenderer; scene: THREE.Scene; cam: THREE.PerspectiveCamera; mat: THREE.Material } | null = null;
export const AVATAR_W = 240;
export const AVATAR_H = 440;

function setup() {
  if (ctx) return ctx;
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1);
  r.setSize(AVATAR_W, AVATAR_H, false);
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#e8f3ff', '#6b6280', 1.6));
  const key = new THREE.DirectionalLight('#fff3e0', 2.2);
  key.position.set(1.5, 2.5, 2.5);
  const rim = new THREE.DirectionalLight('#b9a8ff', 1.2);
  rim.position.set(-2, 1.5, -1.5);
  scene.add(key, rim);
  const cam = new THREE.PerspectiveCamera(22, AVATAR_W / AVATAR_H, 0.1, 20);
  cam.position.set(0.55, 0.62, 1.6);
  cam.lookAt(0, 0.33, 0);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.7 });
  ctx = { r, scene, cam, mat };
  return ctx;
}

/** Draws the avatar into `target` (cleared first). Returns false if WebGL is unavailable. */
export function drawAvatar(target: HTMLCanvasElement, look: Appearance): boolean {
  try {
    const c = setup();
    const ch = makeCharacter(look, c.mat, false);
    ch.root.rotation.y = 0.15;
    ch.armL.rotation.z = -0.12;
    ch.armR.rotation.z = 0.12;
    c.scene.add(ch.root);
    c.r.render(c.scene, c.cam);
    c.scene.remove(ch.root);
    const g = target.getContext('2d')!;
    g.clearRect(0, 0, target.width, target.height);
    g.drawImage(c.r.domElement, 0, 0, target.width, target.height);
    return true;
  } catch {
    return false;
  }
}
