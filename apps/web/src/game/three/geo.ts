/**
 * Geometry batching: many small primitives (walls, windows, trees, lamps…) are baked into ONE BufferGeometry
 * with per-vertex colours, so a whole 32×32 chunk costs a handful of draw calls on a phone.
 * Everything is generated from code — no third-party models or textures (see ASSET_LICENSES.md).
 */
import * as THREE from 'three';

const tmpV = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpS = new THREE.Vector3();
const tmpP = new THREE.Vector3();
const tmpE = new THREE.Euler();
const normalM = new THREE.Matrix3();
const colorCache = new Map<string, THREE.Color>();

/** sRGB hex/css → linear Color (cached). */
export function col(c: string | number): THREE.Color {
  const k = String(c);
  let v = colorCache.get(k);
  if (!v) {
    v = new THREE.Color(c as THREE.ColorRepresentation);
    colorCache.set(k, v);
  }
  return v;
}

/** Lighten (f>0) or darken (f<0) a colour, returning a new linear Color. */
export function tone(c: string | THREE.Color, f: number): THREE.Color {
  const base = typeof c === 'string' ? col(c) : c;
  const out = base.clone();
  if (f >= 0) out.lerp(col('#ffffff'), f);
  else out.multiplyScalar(1 + f);
  return out;
}

function prep(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  n.deleteAttribute('uv');
  n.computeVertexNormals();
  return n;
}

/** Shared unit templates (non-indexed, flat normals). */
export const T = {
  box: prep(new THREE.BoxGeometry(1, 1, 1)),
  cyl6: prep(new THREE.CylinderGeometry(0.5, 0.5, 1, 6)),
  cyl8: prep(new THREE.CylinderGeometry(0.5, 0.5, 1, 8)),
  cyl12: prep(new THREE.CylinderGeometry(0.5, 0.5, 1, 12)),
  cone6: prep(new THREE.ConeGeometry(0.5, 1, 6)),
  cone8: prep(new THREE.ConeGeometry(0.5, 1, 8)),
  ico0: prep(new THREE.IcosahedronGeometry(0.5, 0)),
  ico1: prep(new THREE.IcosahedronGeometry(0.5, 1)),
  dodeca: prep(new THREE.DodecahedronGeometry(0.5, 0)),
  octa: prep(new THREE.OctahedronGeometry(0.5, 0)),
  cap: prep(new THREE.SphereGeometry(0.5, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2)),
  sphere: prep(new THREE.SphereGeometry(0.5, 10, 7)),
  torus: prep(new THREE.TorusGeometry(0.4, 0.1, 5, 12)),
};
export type Template = keyof typeof T;

/**
 * Face culling for static world geometry. The world camera never turns (true isometric, looking from +x +y +z),
 * so faces that point away from it are never seen: dropping them while baking saves ~30–40% of the triangles.
 * Materials of such geometry cast shadows from both sides (`shadowSide: DoubleSide`), so silhouettes stay whole.
 */
const VIEW = new THREE.Vector3(1, 1, 1).normalize();
const hidden = (n: THREE.Vector3) => n.dot(VIEW) < -1e-3;

export class Builder {
  /** Drop faces turned away from the world camera. Only for geometry baked in place and never rotated afterwards. */
  cull = false;
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];

  get empty() {
    return this.pos.length === 0;
  }

  /** Bake a template transformed by position / rotation (Y-X-Z euler) / scale. */
  add(t: Template | THREE.BufferGeometry, x: number, y: number, z: number, sx: number, sy: number, sz: number, color: THREE.Color | string, ry = 0, rx = 0, rz = 0) {
    const g = typeof t === 'string' ? T[t] : t;
    tmpE.set(rx, ry, rz, 'YXZ');
    tmpQ.setFromEuler(tmpE);
    tmpM.compose(tmpP.set(x, y, z), tmpQ, tmpS.set(sx, sy, sz));
    this.addMatrix(g, tmpM, color);
  }

  addMatrix(g: THREE.BufferGeometry, m: THREE.Matrix4, color: THREE.Color | string) {
    const c = typeof color === 'string' ? col(color) : color;
    normalM.getNormalMatrix(m);
    const p = g.attributes.position!;
    const n = g.attributes.normal!;
    for (let i = 0; i < p.count; i++) {
      if (this.cull && i % 3 === 0 && hidden(tmpN.fromBufferAttribute(n, i).applyMatrix3(normalM).normalize())) {
        i += 2;
        continue;
      }
      tmpV.fromBufferAttribute(p, i).applyMatrix4(m);
      tmpN.fromBufferAttribute(n, i).applyMatrix3(normalM).normalize();
      this.pos.push(tmpV.x, tmpV.y, tmpV.z);
      this.nor.push(tmpN.x, tmpN.y, tmpN.z);
      this.col.push(c.r, c.g, c.b);
    }
  }

  /** Axis-aligned box by its min corner and size (most walls, slabs, details). */
  box(x0: number, y0: number, z0: number, sx: number, sy: number, sz: number, color: THREE.Color | string) {
    this.add('box', x0 + sx / 2, y0 + sy / 2, z0 + sz / 2, sx, sy, sz, color);
  }

  tri(a: number[], b: number[], c: number[], color: THREE.Color | string) {
    const cl = typeof color === 'string' ? col(color) : color;
    const ab = new THREE.Vector3(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!);
    const ac = new THREE.Vector3(c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!);
    const nn = ab.cross(ac).normalize();
    if (this.cull && hidden(nn)) return;
    for (const v of [a, b, c]) {
      this.pos.push(v[0]!, v[1]!, v[2]!);
      this.nor.push(nn.x, nn.y, nn.z);
      this.col.push(cl.r, cl.g, cl.b);
    }
  }

  /** Quad a-b-c-d, counter-clockwise when seen from the front. */
  quad(a: number[], b: number[], c: number[], d: number[], color: THREE.Color | string) {
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }

  /** Horizontal rectangle facing up. */
  flat(x0: number, z0: number, x1: number, z1: number, y: number, color: THREE.Color | string) {
    this.quad([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0], color);
  }

  geometry(): THREE.BufferGeometry | null {
    if (this.empty) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/**
 * A rectangle on a building face. face: '+x' | '-x' | '+z' | '-z'. u runs along the face (left→right as seen
 * from outside), v is height. Offset e pushes it out of the wall to avoid z-fighting.
 */
export type Face = '+x' | '-x' | '+z' | '-z';
export function faceRect(b: Builder, face: Face, box: { x0: number; z0: number; x1: number; z1: number }, u0: number, u1: number, v0: number, v1: number, color: THREE.Color | string, e = 0.012) {
  const { x0, z0, x1, z1 } = box;
  switch (face) {
    case '+z':
      b.quad([x0 + u0, v0, z1 + e], [x0 + u1, v0, z1 + e], [x0 + u1, v1, z1 + e], [x0 + u0, v1, z1 + e], color);
      break;
    case '-z':
      b.quad([x1 - u0, v0, z0 - e], [x1 - u1, v0, z0 - e], [x1 - u1, v1, z0 - e], [x1 - u0, v1, z0 - e], color);
      break;
    case '+x':
      b.quad([x1 + e, v0, z1 - u0], [x1 + e, v0, z1 - u1], [x1 + e, v1, z1 - u1], [x1 + e, v1, z1 - u0], color);
      break;
    case '-x':
      b.quad([x0 - e, v0, z0 + u0], [x0 - e, v0, z0 + u1], [x0 - e, v1, z0 + u1], [x0 - e, v1, z0 + u0], color);
      break;
  }
}
export const faceLen = (face: Face, box: { x0: number; z0: number; x1: number; z1: number }) => (face === '+z' || face === '-z' ? box.x1 - box.x0 : box.z1 - box.z0);

/** Small deterministic RNG for decoration. */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}
export const hash2 = (x: number, y: number) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
};
