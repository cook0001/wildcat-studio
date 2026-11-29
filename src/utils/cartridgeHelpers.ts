import * as THREE from 'three';
import { getVersion } from '@tauri-apps/api/app';
import {
  BulletProfile,
  CartridgeSpec,
  CARTRIDGE_PRESETS,
} from '../types/cartridge';
import { BulletOption, BULLET_OPTIONS } from '../data/bullets';
import {
  effectiveSeatingDepth,
  effectiveShoulderLength,
  exportQuickloadVol,
  generateDxf,
  getBulletRadiusAt,
  getCaseOuterSampleZ,
  getInnerRadiusAt,
  getOuterRadiusAt,
  isStraightWall,
  resolveBulletProfile,
} from '../engine';

const AUTO_UPDATE_STORAGE_KEY = 'wildcat_auto_check_updates';
export const CARTRIDGE_PRESET_COUNT = Object.keys(CARTRIDGE_PRESETS).length;

export function isAutoUpdateEnabled(): boolean {
  const current = localStorage.getItem(AUTO_UPDATE_STORAGE_KEY);
  if (current !== null) return current === 'true';
  const legacy = localStorage.getItem('wildcat_check_updates_startup');
  return legacy !== null ? legacy === 'true' : true;
}

export function setAutoUpdateEnabled(enabled: boolean): void {
  localStorage.setItem(AUTO_UPDATE_STORAGE_KEY, String(enabled));
  localStorage.removeItem('wildcat_check_updates_startup');
}

export async function getAppVersionLabel(): Promise<string> {
  const fallback = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.2.0';
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    try {
      return await getVersion();
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getActiveBulletPreset(cartridge: CartridgeSpec): BulletOption | undefined {
  return BULLET_OPTIONS.find(
    (b) =>
      Math.abs(b.caliber_inches - cartridge.bullet_diameter) < 0.003 &&
      b.weight_grains === cartridge.bullet_weight_grains
  );
}

export function applyBulletPresetToCartridge(cartridge: CartridgeSpec, selected: BulletOption): CartridgeSpec {
  const wallT = cartridge.neck_wall_thickness || 0.015;
  const newMouth = +(selected.caliber_inches + 2 * wallT).toFixed(4);
  const neckTaper = Math.max(0, (cartridge.neck_diameter_base || cartridge.neck_diameter_mouth) - cartridge.neck_diameter_mouth);
  const newNeckBase = +(newMouth + neckTaper).toFixed(4);
  const caliberChanged = Math.abs(selected.caliber_inches - cartridge.bullet_diameter) > 0.003;
  const straightWall = isStraightWall(cartridge);

  const newShoulderStart = straightWall
    ? Math.max(cartridge.shoulder_start_diameter, newMouth)
    : Math.max(cartridge.shoulder_start_diameter, newNeckBase + 0.020);
  const deltaR = Math.max(0, (newShoulderStart - newNeckBase) / 2);
  const newShoulderLen =
    !straightWall && cartridge.shoulder_angle > 0.5 && deltaR > 0.001
      ? +(deltaR / Math.tan((cartridge.shoulder_angle * Math.PI) / 180)).toFixed(4)
      : straightWall
      ? 0
      : effectiveShoulderLength(cartridge);

  const minNeckLen = straightWall ? 0 : Math.min(Math.max(0.10, selected.caliber_inches * 0.7), cartridge.case_length * 0.25);
  const newBodyLen = straightWall
    ? cartridge.body_length
    : +Math.min(cartridge.body_length, Math.max(cartridge.web_thickness + 0.15, cartridge.case_length - newShoulderLen - minNeckLen)).toFixed(4);

  const seatDepth = selected.recommended_seating_depth || cartridge.seating_depth || 0.300;
  const newCoal = +(cartridge.case_length + selected.length_inches - seatDepth).toFixed(4);
  return {
    ...cartridge,
    bullet_diameter: selected.caliber_inches,
    bullet_weight_grains: selected.weight_grains,
    bullet_length: selected.length_inches,
    seating_depth: seatDepth,
    coal: newCoal,
    neck_diameter_mouth: newMouth,
    neck_diameter_base: newNeckBase,
    shoulder_start_diameter: newShoulderStart,
    shoulder_length: newShoulderLen,
    body_length: newBodyLen,
    bullet_profile: undefined,
    ...(caliberChanged
      ? {
          bore_diameter: undefined,
          groove_diameter: undefined,
          freebore_length: undefined,
          chamber_overrides: undefined,
        }
      : {}),
  };
}

export function buildClosedSvgContour(
  points: ReadonlyArray<readonly [number, number]>,
  formatCoord: (z: number, r: number) => string = (z, r) => `${z.toFixed(4)} ${r.toFixed(4)}`
): string {
  if (points.length === 0) return '';
  let d = `M ${formatCoord(points[0][0], -points[0][1])}`;
  for (let i = 1; i < points.length; i++) {
    d += ` L ${formatCoord(points[i][0], -points[i][1])}`;
  }
  for (let i = points.length - 1; i >= 0; i--) {
    d += ` L ${formatCoord(points[i][0], points[i][1])}`;
  }
  return `${d} Z`;
}

export function buildQuickloadVol(spec: CartridgeSpec): string {
  return exportQuickloadVol(spec);
}

export function buildDxfDrawing(spec: CartridgeSpec): string {
  return generateDxf(spec);
}

export function getBulletSampleX(
  cartridge: CartridgeSpec,
  profile: BulletProfile,
  uniformSteps = 84
): number[] {
  const len = Math.max(0.05, cartridge.bullet_length);
  const btLen = profile.boat_tail_length_in;
  const bearingEnd = Math.min(len - 0.01, btLen + (profile.bearing_surface_length_in ?? len * 0.35));
  const raw: number[] = [0, len];

  for (let i = 1; i < uniformSteps; i++) {
    raw.push((i / uniformSteps) * len);
  }

  // Exact geometric junctions
  if (btLen > 0.0005 && btLen < len) raw.push(btLen);
  if (bearingEnd > 0.001 && bearingEnd < len) raw.push(bearingEnd);

  // Case mouth intersection
  const zBulletBase = cartridge.coal - len;
  const xMouth = cartridge.case_length - zBulletBase;
  if (xMouth > 0.0005 && xMouth < len - 0.0005) {
    raw.push(xMouth);
  }

  // Heeled rimfire step
  if (profile.is_heeled && profile.heel_diameter_in) {
    const seatDepth = effectiveSeatingDepth(cartridge);
    for (const x of [seatDepth - 0.004, seatDepth - 0.002, seatDepth]) {
      if (x > 0 && x < len) raw.push(x);
    }
  }

  // Polymer tip split plane
  if (profile.plastic_tip_length_in > 0.01 && profile.plastic_tip_length_in < len - 0.02) {
    raw.push(len - profile.plastic_tip_length_in);
  }

  // Driving bands / crimp cannelure relief breakpoints
  const bearingLen = bearingEnd - btLen;
  if (profile.driving_band_count && profile.driving_band_count > 0 && bearingLen > 0.12) {
    const count = profile.driving_band_count;
    const grooveHalfW = Math.min(0.018, (bearingLen / (count + 1)) * 0.18);
    for (let i = 1; i <= count; i++) {
      const center = btLen + (i / (count + 1)) * bearingLen;
      for (const dx of [-grooveHalfW, -grooveHalfW * 0.5, 0, grooveHalfW * 0.5, grooveHalfW]) {
        const x = center + dx;
        if (x > 0 && x < len) raw.push(x);
      }
    }
  } else if (profile.cannelure_pos_in && profile.cannelure_pos_in > btLen + 0.02 && profile.cannelure_pos_in < bearingEnd - 0.02) {
    const halfW = Math.min(0.014, cartridge.bullet_diameter * 0.045);
    for (const dx of [-halfW, 0, halfW]) {
      const x = profile.cannelure_pos_in + dx;
      if (x > 0 && x < len) raw.push(x);
    }
  }

  raw.sort((a, b) => a - b);
  const deduped: number[] = [];
  for (const x of raw) {
    if (deduped.length === 0 || x - deduped[deduped.length - 1] > 1e-5) {
      deduped.push(x);
    }
  }
  if (deduped[deduped.length - 1] < len) deduped.push(len);
  return deduped;
}

export function buildCaseAndBulletGeometries(
  cartridge: CartridgeSpec,
  phiLength: number = Math.PI * 2
): {
  caseGeo: THREE.LatheGeometry;
  bulletGeo: THREE.LatheGeometry;
  polymerTipGeo: THREE.LatheGeometry | null;
} {
  const zOffset = -cartridge.coal / 2;
  const casePts: THREE.Vector2[] = [];
  const tRim = cartridge.rim_thickness;
  const rRim = cartridge.rim_diameter / 2;
  const hasPrimerPocket =
    cartridge.rim_type !== 'rimfire' &&
    cartridge.primer_pocket_dia > 0 &&
    cartridge.primer_pocket_depth > 0;
  const pPocketDepth = hasPrimerPocket ? Math.min(cartridge.primer_pocket_depth, cartridge.web_thickness * 0.9) : 0;
  const pPocketR = hasPrimerPocket ? cartridge.primer_pocket_dia / 2 : 0;
  const flashR = hasPrimerPocket && cartridge.flash_hole_dia > 0 ? cartridge.flash_hole_dia / 2 : 0;

  if (hasPrimerPocket) {
    casePts.push(new THREE.Vector2(0, pPocketDepth + zOffset));
    casePts.push(new THREE.Vector2(pPocketR, pPocketDepth + zOffset));
    casePts.push(new THREE.Vector2(pPocketR, zOffset));
  } else {
    casePts.push(new THREE.Vector2(0, zOffset));
  }
  casePts.push(new THREE.Vector2(Math.max(0.01, rRim - 0.008), zOffset));
  casePts.push(new THREE.Vector2(rRim, Math.min(0.006, tRim * 0.5) + zOffset));
  casePts.push(new THREE.Vector2(rRim, tRim + zOffset));

  const sampleZs = getCaseOuterSampleZ(cartridge, 112, tRim);
  for (const z of sampleZs) {
    if (z <= tRim + 1e-6) continue;
    casePts.push(new THREE.Vector2(getOuterRadiusAt(cartridge, z), z + zOffset));
  }

  const innerMouthR = Math.max(0.01, cartridge.neck_diameter_mouth / 2 - cartridge.neck_wall_thickness);
  casePts.push(new THREE.Vector2(innerMouthR, cartridge.case_length + zOffset));

  const cavitySteps = 64;
  for (let i = cavitySteps; i >= 0; i--) {
    const z = cartridge.web_thickness + (i / cavitySteps) * Math.max(0.01, cartridge.case_length - cartridge.web_thickness);
    casePts.push(new THREE.Vector2(getInnerRadiusAt(cartridge, z), z + zOffset));
  }
  if (hasPrimerPocket && flashR > 0) {
    casePts.push(new THREE.Vector2(flashR, cartridge.web_thickness + zOffset));
    casePts.push(new THREE.Vector2(flashR, pPocketDepth + zOffset));
    casePts.push(new THREE.Vector2(0, pPocketDepth + zOffset));
  } else {
    casePts.push(new THREE.Vector2(0, cartridge.web_thickness + zOffset));
  }

  const caseGeo = new THREE.LatheGeometry(casePts, 72, 0, phiLength);
  caseGeo.computeVertexNormals();

  const bulletProfile = resolveBulletProfile(cartridge);
  const bulletLen = Math.max(0.05, cartridge.bullet_length);
  const zBulletBase = cartridge.coal - bulletLen;
  const sampleXs = getBulletSampleX(cartridge, bulletProfile, 84);

  const hasPolymerTip =
    bulletProfile.plastic_tip_length_in > 0.01 &&
    bulletProfile.plastic_tip_length_in < bulletLen * 0.4;
  const xTipStart = hasPolymerTip ? bulletLen - bulletProfile.plastic_tip_length_in : bulletLen;
  const hasHollowPoint =
    !hasPolymerTip &&
    (bulletProfile.hollow_point_dia_in ?? 0) > 0.008 &&
    (bulletProfile.hollow_point_depth_in ?? 0) > 0.01;

  const bulletPts: THREE.Vector2[] = [new THREE.Vector2(0, zBulletBase + zOffset)];
  for (const x of sampleXs) {
    if (x > xTipStart + 1e-5) break;
    const clampedX = Math.min(x, xTipStart);
    const r = Math.max(0.0015, getBulletRadiusAt(cartridge, clampedX, bulletProfile, true));
    bulletPts.push(new THREE.Vector2(r, zBulletBase + clampedX + zOffset));
  }

  if (hasHollowPoint) {
    const rTipOuter = Math.max(0.004, getBulletRadiusAt(cartridge, bulletLen, bulletProfile, true));
    const rHpTop = Math.min(rTipOuter * 0.85, (bulletProfile.hollow_point_dia_in ?? 0) / 2);
    const hpDepth = Math.min(bulletLen * 0.40, bulletProfile.hollow_point_depth_in ?? 0);
    const rHpBottom = Math.max(0.002, rHpTop * 0.42);
    bulletPts.push(new THREE.Vector2(rHpTop, zBulletBase + bulletLen + zOffset));
    bulletPts.push(new THREE.Vector2(rHpBottom, zBulletBase + bulletLen - hpDepth + zOffset));
    bulletPts.push(new THREE.Vector2(0, zBulletBase + bulletLen - hpDepth + zOffset));
  } else {
    bulletPts.push(new THREE.Vector2(0, zBulletBase + xTipStart + zOffset));
  }

  const bulletGeo = new THREE.LatheGeometry(bulletPts, 64, 0, phiLength);
  bulletGeo.computeVertexNormals();

  let polymerTipGeo: THREE.LatheGeometry | null = null;
  if (hasPolymerTip) {
    const tipPts: THREE.Vector2[] = [new THREE.Vector2(0, zBulletBase + xTipStart + zOffset)];
    const rStart = Math.max(0.0015, getBulletRadiusAt(cartridge, xTipStart, bulletProfile, false));
    tipPts.push(new THREE.Vector2(rStart, zBulletBase + xTipStart + zOffset));
    for (const x of sampleXs) {
      if (x <= xTipStart + 1e-5) continue;
      const r = Math.max(0.0015, getBulletRadiusAt(cartridge, x, bulletProfile, false));
      tipPts.push(new THREE.Vector2(r, zBulletBase + x + zOffset));
    }
    tipPts.push(new THREE.Vector2(0, zBulletBase + bulletLen + zOffset));
    polymerTipGeo = new THREE.LatheGeometry(tipPts, 48, 0, phiLength);
    polymerTipGeo.computeVertexNormals();
  }

  return { caseGeo, bulletGeo, polymerTipGeo };
}

export function generateCartridgeStlBinary(
  cartridge: CartridgeSpec,
  phiLength: number = Math.PI * 2
): Uint8Array {
  const { caseGeo, bulletGeo, polymerTipGeo } = buildCaseAndBulletGeometries(cartridge, phiLength);
  const geometries = polymerTipGeo ? [caseGeo, bulletGeo, polymerTipGeo] : [caseGeo, bulletGeo];
  const rotMatrix = new THREE.Matrix4().makeRotationZ(Math.PI / 2);

  try {
    let totalTriangles = 0;
    for (const geo of geometries) {
      geo.applyMatrix4(rotMatrix);
      totalTriangles += geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3;
    }

    const buffer = new ArrayBuffer(84 + totalTriangles * 50);
    const view = new DataView(buffer);
    const header = 'Wildcat Studio Binary STL (inches)';
    for (let i = 0; i < header.length && i < 80; i++) {
      view.setUint8(i, header.charCodeAt(i));
    }
    view.setUint32(80, totalTriangles, true);

    const vA = new THREE.Vector3();
    const vB = new THREE.Vector3();
    const vC = new THREE.Vector3();
    const cb = new THREE.Vector3();
    const ab = new THREE.Vector3();

    let offset = 84;
    const writeVertex = (v: THREE.Vector3) => {
      view.setFloat32(offset, v.x, true);
      view.setFloat32(offset + 4, v.y, true);
      view.setFloat32(offset + 8, v.z, true);
      offset += 12;
    };

    for (const geo of geometries) {
      const pos = geo.attributes.position;
      const idx = geo.index;
      const count = idx ? idx.count : pos.count;

      for (let i = 0; i < count; i += 3) {
        const i0 = idx ? idx.getX(i) : i;
        const i1 = idx ? idx.getX(i + 1) : i + 1;
        const i2 = idx ? idx.getX(i + 2) : i + 2;

        vA.fromBufferAttribute(pos, i0);
        vB.fromBufferAttribute(pos, i1);
        vC.fromBufferAttribute(pos, i2);

        cb.subVectors(vC, vB);
        ab.subVectors(vA, vB);
        cb.cross(ab).normalize();

        writeVertex(cb);
        writeVertex(vA);
        writeVertex(vB);
        writeVertex(vC);
        view.setUint16(offset, 0, true);
        offset += 2;
      }
    }

    return new Uint8Array(buffer);
  } finally {
    for (const geo of geometries) geo.dispose();
  }
}
