import { describe, it, expect } from 'vitest';
import { CARTRIDGE_PRESETS, CartridgeSpec } from '../../types/cartridge';
import {
  analyzeChamberCollision,
  analyzeSetback,
  calculateBrassCaseWeight,
  calculateCIPDeltaL,
  calculateDatumHeadspace,
  calculateHeadspaceGauges,
  calculateMillerStability,
  calculateVolumetrics,
  computeBulletDisplacementCuIn,
  computeRifledBoreArea,
  effectiveShoulderLength,
  exportGrtLoadXml,
  exportLoadBenchRecipe,
  exportQuickloadBul,
  exportQuickloadVol,
  exportRangeStudioBallistics,
  exportWildcatSpec,
  generateDxf,
  getBeltEndZ,
  getBulletRadiusAt,
  getCaseOuterSampleZ,
  getExtractorBevelStartZ,
  getInnerRadiusAt,
  getOuterRadiusAt,
  isStraightWall,
  parseGrtLoadXml,
  parseWildcatSpec,
  resolveBulletProfile,
  resolveChamberSpec,
} from '../index';
import {
  buildCaseAndBulletGeometries,
  generateCartridgeStlBinary,
} from '../../utils/cartridgeHelpers';
import {
  ACTION_PRESETS,
  STANDARD_CALIBERS,
  transformAckleyFireform,
  transformActionTruncation,
  transformNeckCaliber,
} from '../../utils/wildcatting';
import { generateFormingTypst, generateReamerTypst } from '../../utils/typstTemplates';

describe('SAAMI / C.I.P. Benchmark Accuracy', () => {
  it('computes exact SAAMI headspace datum circles and lengths for benchmark rifle cartridges', () => {
    const r223 = calculateDatumHeadspace(CARTRIDGE_PRESETS['223_rem']);
    expect(r223.datum_diameter).toBeCloseTo(0.3300, 4);
    expect(r223.datum_length).toBeCloseTo(1.4636, 3);

    const r308 = calculateDatumHeadspace(CARTRIDGE_PRESETS['308_win']);
    expect(r308.datum_diameter).toBeCloseTo(0.4000, 4);
    expect(r308.datum_length).toBeCloseTo(1.6300, 3);

    const r65 = calculateDatumHeadspace(CARTRIDGE_PRESETS['65_creedmoor']);
    expect(r65.datum_diameter).toBeCloseTo(0.4000, 4);
    expect(r65.datum_length).toBeCloseTo(1.5542, 3);

    const r3006 = calculateDatumHeadspace(CARTRIDGE_PRESETS['30_06_springfield']);
    expect(r3006.datum_diameter).toBeCloseTo(0.3750, 4);
    expect(r3006.datum_length).toBeCloseTo(2.0487, 3);

    const g308 = calculateHeadspaceGauges(CARTRIDGE_PRESETS['308_win']);
    expect(g308.go_gauge_inches).toBeCloseTo(1.6300, 3);
    expect(g308.nogo_gauge_inches).toBeCloseTo(1.6340, 3);
    expect(g308.field_gauge_inches).toBeCloseTo(1.6400, 3);
  });

  it('computes true rifled bore cross-sectional area matching QuickLOAD / SAAMI tables', () => {
    // .308 Win: bore 0.300", groove 0.308" -> 0.0726 in^2 (QuickLOAD: 0.0725 in^2 / 46.8 mm^2)
    const area308 = computeRifledBoreArea(0.3000, 0.3080, 0.50);
    expect(area308).toBeCloseTo(0.0726, 4);

    // .223 Rem: bore 0.219", groove 0.224" -> 0.0385 in^2 (24.86 mm^2)
    const area223 = computeRifledBoreArea(0.2190, 0.2240, 0.50);
    expect(area223).toBeCloseTo(0.0385, 4);

    // 6.5 Creedmoor: bore 0.256", groove 0.264" -> 0.0531 in^2 (34.26 mm^2)
    const area65 = computeRifledBoreArea(0.2560, 0.2640, 0.50);
    expect(area65).toBeCloseTo(0.0531, 4);
  });

  it('computes realistic overflow capacity and C26000 brass weight for standard cartridges', () => {
    const v308 = calculateVolumetrics(CARTRIDGE_PRESETS['308_win']);
    expect(v308.overflow_capacity_grains_h2o).toBeGreaterThan(53);
    expect(v308.overflow_capacity_grains_h2o).toBeLessThan(58);
    expect(v308.brass_case_weight_grains).toBeGreaterThan(145);
    expect(v308.brass_case_weight_grains).toBeLessThan(195);
    expect(v308.usable_capacity_grains_h2o).toBeLessThan(v308.overflow_capacity_grains_h2o);

    const v65 = calculateVolumetrics(CARTRIDGE_PRESETS['65_creedmoor']);
    expect(v65.overflow_capacity_grains_h2o).toBeGreaterThan(50);
    expect(v65.overflow_capacity_grains_h2o).toBeLessThan(56);

    const v3006 = calculateVolumetrics(CARTRIDGE_PRESETS['30_06_springfield']);
    expect(v3006.overflow_capacity_grains_h2o).toBeGreaterThan(65);
    expect(v3006.overflow_capacity_grains_h2o).toBeLessThan(72);

    const v223 = calculateVolumetrics(CARTRIDGE_PRESETS['223_rem']);
    expect(v223.overflow_capacity_grains_h2o).toBeGreaterThan(28);
    expect(v223.overflow_capacity_grains_h2o).toBeLessThan(32);
  });

  it('does not bulge internal cavity radius outward under external belt on belted magnums', () => {
    const wm = CARTRIDGE_PRESETS['300_win_mag'];
    const zBelt = wm.web_thickness + 0.02; // Inside belted axial zone
    const zPastBelt = wm.rim_thickness + wm.extractor_width + (wm.belt_width || 0.220) + 0.05;
    const rInsideBelt = getInnerRadiusAt(wm, zBelt);
    const rPastBelt = getInnerRadiusAt(wm, zPastBelt);
    // Cavity radius should vary smoothly from base wall to body, never exceeding structural base radius minus wall.
    expect(rInsideBelt).toBeLessThan(wm.base_diameter / 2 - wm.neck_wall_thickness);
    expect(Math.abs(rInsideBelt - rPastBelt)).toBeLessThan(0.012);

    const brass = calculateBrassCaseWeight(wm);
    expect(brass.brass_case_weight_grains).toBeGreaterThan(200);
    expect(brass.brass_case_weight_grains).toBeLessThan(290);
  });

  it('computes accurate C.I.P. axial Delta L for 6.5 Creedmoor and .308 Win', () => {
    const cip65 = calculateCIPDeltaL(CARTRIDGE_PRESETS['65_creedmoor']);
    expect(cip65.isSafe).toBe(true);
    expect(cip65.deltaL_mm).toBeCloseTo(0.102, 2);

    const cip308 = calculateCIPDeltaL(CARTRIDGE_PRESETS['308_win']);
    expect(cip308.isSafe).toBe(true);
    expect(cip308.deltaL_mm).toBeCloseTo(0.102, 2);
  });
});

describe('Parametric Bullet Displacement & Stability Physics', () => {
  it('displaces strictly less water for a boat-tail bullet than an equal-length flat-base bullet', () => {
    const baseSpec = CARTRIDGE_PRESETS['308_win'];
    const flatBase: CartridgeSpec = {
      ...baseSpec,
      bullet_profile: { base_type: 'flat_base', boat_tail_length_in: 0, boat_tail_base_dia_in: baseSpec.bullet_diameter },
    };
    const boatTail: CartridgeSpec = {
      ...baseSpec,
      bullet_profile: { base_type: 'boat_tail', boat_tail_length_in: 0.200, boat_tail_base_dia_in: 0.252 },
    };
    const vFlat = computeBulletDisplacementCuIn(flatBase, 0.380);
    const vBt = computeBulletDisplacementCuIn(boatTail, 0.380);
    expect(vBt).toBeLessThan(vFlat);
    expect(vBt / vFlat).toBeGreaterThan(0.80);
    expect(vBt / vFlat).toBeLessThan(0.96);
  });

  it('uses Don Miller cube-root velocity scaling, atmospheric STP, Courtney-Miller plastic-tip correction, and Bryan Litz spin drift', () => {
    const spec = CARTRIDGE_PRESETS['308_win'];

    // Verify exact cube-root velocity scaling at subsonic 1050 fps vs 2800 fps
    const stp2800 = calculateMillerStability(spec, 10, 2800, { plasticTipLengthIn: 0 });
    const sub1050 = calculateMillerStability(spec, 10, 1050, { plasticTipLengthIn: 0 });
    expect(sub1050.velocity_factor).toBeCloseTo(Math.cbrt(1050 / 2800), 3);
    expect(sub1050.sg / stp2800.sg).toBeCloseTo(Math.cbrt(1050 / 2800), 2);

    // Cold dense air lowers Sg; warm thin air increases Sg
    const cold = calculateMillerStability(spec, 10, 2800, { temperatureF: 0, pressureInHg: 30.5, plasticTipLengthIn: 0 });
    const hotHigh = calculateMillerStability(spec, 10, 2800, { temperatureF: 95, pressureInHg: 24.5, plasticTipLengthIn: 0 });
    expect(cold.sg).toBeLessThan(stp2800.sg);
    expect(hotHigh.sg).toBeGreaterThan(stp2800.sg);

    // Courtney-Miller plastic-tip correction raises Sg vs treating full length as solid metal
    const allMetal = calculateMillerStability(CARTRIDGE_PRESETS['65_creedmoor'], 8, 2700, {
      material: 'lead_core',
      plasticTipLengthIn: 0,
    });
    const tipped = calculateMillerStability(CARTRIDGE_PRESETS['65_creedmoor'], 8, 2700, {
      material: 'polymer_tip',
      plasticTipLengthIn: 0.16,
    });
    expect(tipped.sg).toBeGreaterThan(allMetal.sg);

    // Bryan Litz spin drift formula: 1.25 * (Sg + 1.2) * TOF^1.83
    const driftRes = calculateMillerStability(spec, 10, 2700, { tofSeconds: 1.75, plasticTipLengthIn: 0 });
    const expectedDrift = 1.25 * (driftRes.sg + 1.2) * Math.pow(1.75, 1.83);
    expect(driftRes.spin_drift_inches).toBeCloseTo(expectedDrift, 0);
  });
});

describe('Hybrid Chamber Collision, Lands Jump & Setback Analysis', () => {
  it('validates clean fit and positive lands jump on standard .308 Win and detects tight-neck / jam interference', () => {
    const win308 = CARTRIDGE_PRESETS['308_win'];
    const clean = analyzeChamberCollision(win308);
    expect(clean.has_interference).toBe(false);
    expect(clean.neck_clearance_in).toBeCloseTo(0.003, 4);
    expect(clean.jam_coal_in).toBeGreaterThan(2.5);
    expect(clean.cbto_in).toBeGreaterThan(win308.case_length);

    // Negative neck clearance override must trigger interference error
    const pinched = analyzeChamberCollision({
      ...win308,
      chamber_overrides: { neck_clearance: -0.002 },
    });
    expect(pinched.has_interference).toBe(true);
    expect(pinched.issues.some((i) => i.severity === 'error' && i.zone.includes('Neck'))).toBe(true);

    // Overly long COAL jammed into lands must report negative jump
    const jammed = analyzeChamberCollision({
      ...win308,
      coal: clean.jam_coal_in + 0.030,
    });
    expect(jammed.jump_to_lands_in).toBeLessThan(0);
    expect(jammed.issues.some((i) => i.zone === 'Rifling Lands')).toBe(true);
  });

  it('computes barrel setback from .30-06 to .308 Win cleanly', () => {
    const res = analyzeSetback(CARTRIDGE_PRESETS['30_06_springfield'], CARTRIDGE_PRESETS['308_win']);
    expect(res.can_rechamber_clean).toBe(false);
    expect(res.required_setback_inches).toBeGreaterThan(0.35);
    expect(res.required_setback_inches).toBeLessThan(0.70);
  });
});

describe('Interchange Formats (QuickLOAD, GRT, Wildcat, LoadBench, RangeStudio, DXF)', () => {
  it('exports QuickLOAD .vol with true rifled bore area and round-trips cleanly', () => {
    const win308 = CARTRIDGE_PRESETS['308_win'];
    const volLine = exportQuickloadVol(win308);
    expect(volLine).toContain('"0.0726"');
    expect(volLine).toContain('"0.308"');
    const parsed = parseWildcatSpec(volLine);
    expect(parsed).not.toBeNull();
    expect(parsed!.name).toBe(win308.name);
    expect(parsed!.case_length).toBeCloseTo(win308.case_length, 3);
  });

  it('exports QuickLOAD/GRT .bul with boat-tail geometry', () => {
    const bulLine = exportQuickloadBul(CARTRIDGE_PRESETS['65_creedmoor']);
    const cols = bulLine.split(',');
    expect(cols.length).toBeGreaterThanOrEqual(9);
    expect(bulLine).toContain('"0.264"');
  });

  it('exports and round-trip parses Gordon\'s Reloading Tool .grtload XML', () => {
    const cm65 = CARTRIDGE_PRESETS['65_creedmoor'];
    const xml = exportGrtLoadXml(cm65);
    expect(xml).toContain('<GordonsReloadingTool');
    expect(xml).toContain('<InnerBallistikInput>');
    expect(xml).toContain('name="casevol"');
    expect(xml).toContain('name="A0"');

    const parsed = parseGrtLoadXml(xml);
    expect(parsed).not.toBeNull();
    expect(parsed!.name).toBe(cm65.name);
    expect(parsed!.case_length).toBeCloseTo(cm65.case_length, 2);
    expect(parsed!.coal).toBeCloseTo(cm65.coal, 2);
    expect(parsed!.bullet_diameter).toBeCloseTo(cm65.bullet_diameter, 3);
    expect(parsed!.bullet_weight_grains).toBeCloseTo(cm65.bullet_weight_grains, 0);
  });

  it('preserves chamber overrides and bullet profiles in .wildcat JSON round-trip', () => {
    const custom: CartridgeSpec = {
      ...CARTRIDGE_PRESETS['65_creedmoor'],
      chamber_overrides: { neck_clearance: 0.002, freebore_length: 0.165 },
      bullet_profile: { base_type: 'boat_tail', boat_tail_length_in: 0.185, ogive_type: 'hybrid' },
    };
    const json = exportWildcatSpec(custom);
    const parsed = parseWildcatSpec(json);
    expect(parsed).not.toBeNull();
    expect(parsed!.chamber_overrides?.freebore_length).toBe(0.165);
    expect(parsed!.bullet_profile?.ogive_type).toBe('hybrid');
  });

  it('exports pure verified geometry in .loadbench and .rsb without fabricated muzzle velocities or trajectories', () => {
    const lb = JSON.parse(exportLoadBenchRecipe(CARTRIDGE_PRESETS['308_win']));
    expect(lb.simulated).toBeUndefined();
    expect(lb.barrel.rifled_bore_area_sq_in).toBeCloseTo(0.0726, 4);
    expect(lb.cartridge.brass_case_weight_grains).toBeGreaterThan(145);

    const rsb = JSON.parse(exportRangeStudioBallistics(CARTRIDGE_PRESETS['308_win']));
    expect(rsb.trajectory).toBeUndefined();
    expect(rsb.projectile.bc_g1).toBeGreaterThan(0.3);
    expect(rsb.projectile.bc_g7).toBeGreaterThan(0.15);
  });

  it('generates valid AutoCAD R12 DXF with all 5 layers', () => {
    const dxf = generateDxf(CARTRIDGE_PRESETS['308_win']);
    expect(dxf).toContain('AC1009');
    expect(dxf).toContain('OUTER_CASE');
    expect(dxf).toContain('INNER_WALL');
    expect(dxf).toContain('CHAMBER');
    expect(dxf).toContain('BULLET');
    expect(dxf.trim().endsWith('EOF')).toBe(true);
  });
});

describe('All 395 Real Built-in Presets Geometric Invariant Sweep', () => {
  it('validates shoulder geometry, seating depth sync, rimfire tags, positive volumes, and finite outputs across all presets', () => {
    const realPresets = Object.values(CARTRIDGE_PRESETS).filter((c) => c.id !== 'little_boy_ordnance');
    expect(realPresets.length).toBe(395);

    for (const c of realPresets) {
      if (c.category.toLowerCase().includes('rimfire')) {
        expect(c.rim_type, `${c.id} should be rimfire`).toBe('rimfire');
        expect(c.primer_pocket_dia, `${c.id} rimfire primer pocket`).toBe(0);
      }

      if (!isStraightWall(c)) {
        const effSh = effectiveShoulderLength(c);
        expect(Math.abs(effSh - c.shoulder_length), `${c.id} shoulder length mismatch`).toBeLessThan(0.002);
        expect(c.body_length + effSh, `${c.id} shoulder exceeds case_length`).toBeLessThan(c.case_length);
      }

      expect(
        Math.abs(c.case_length + c.bullet_length - c.seating_depth - c.coal),
        `${c.id} COAL/seating_depth invariant`
      ).toBeLessThan(0.005);

      const vol = calculateVolumetrics(c);
      expect(Number.isFinite(vol.overflow_capacity_grains_h2o), `${c.id} finite overflow`).toBe(true);
      expect(vol.overflow_capacity_grains_h2o, `${c.id} positive overflow`).toBeGreaterThan(0);
      expect(vol.brass_case_weight_grains, `${c.id} positive brass weight`).toBeGreaterThan(0);
      expect(vol.rifled_bore_area_sq_in, `${c.id} positive bore area`).toBeGreaterThan(0);

      const chamber = resolveChamberSpec(c);
      expect(chamber.pilot_diameter).toBeLessThan(chamber.groove_diameter);

      const collision = analyzeChamberCollision(c, chamber);
      expect(collision.has_interference, `${c.id} chamber interference: ${collision.issues.map((i) => i.message).join('; ')}`).toBe(false);
      expect(Number.isFinite(collision.jam_coal_in), `${c.id} finite jam COAL`).toBe(true);

      const stab = calculateMillerStability(c, 10, 2600);
      expect(Number.isFinite(stab.sg) && stab.sg > 0, `${c.id} finite Sg`).toBe(true);
    }
  });
});

describe('Audit Regression Tests (Bullet Classification, Setback, Wildcatting, Interchange, Typst)', () => {
  it('classifies Hornady/Barnes boat-tail bullets accurately without false "rn" substring matches', () => {
    const cm65 = resolveBulletProfile(CARTRIDGE_PRESETS['65_creedmoor']);
    expect(cm65.base_type).toBe('boat_tail');
    expect(cm65.boat_tail_length_in).toBeGreaterThan(0.1);
    expect(cm65.ogive_type).toBe('hybrid');
    expect(cm65.material).toBe('polymer_tip');

    const x39 = resolveBulletProfile(CARTRIDGE_PRESETS['762x39_russian']);
    expect(x39.base_type).toBe('boat_tail');
    expect(x39.ogive_type).not.toBe('round_nose');

    // Genuine round-nose bullet still classifies as flat-base round-nose
    const rnBullet = resolveBulletProfile({
      ...CARTRIDGE_PRESETS['8x57_is_mauser'],
      bullet_diameter: 0.323,
      bullet_weight_grains: 170,
      bullet_length: 1.035,
      bullet_profile: undefined,
    });
    expect(rnBullet.base_type).toBe('flat_base');
    expect(rnBullet.ogive_type).toBe('round_nose');

    // Flagship SAAMI precision cartridges maintain positive jump to lands
    for (const id of ['308_win', '65_creedmoor', '6_creedmoor', '6mm_arc', '300_prc']) {
      const col = analyzeChamberCollision(CARTRIDGE_PRESETS[id]);
      expect(col.has_interference, `${id} interference`).toBe(false);
      expect(col.jump_to_lands_in, `${id} positive lands jump`).toBeGreaterThan(0);
    }
  });

  it('distinguishes infeasible bore-mismatch rechambering from valid barrel setback', () => {
    const feasible = analyzeSetback(CARTRIDGE_PRESETS['30_06_springfield'], CARTRIDGE_PRESETS['308_win']);
    expect(feasible.can_rechamber_clean).toBe(false);
    expect(feasible.rechamber_feasible).toBe(true);
    expect(feasible.required_setback_inches).toBeGreaterThan(0.35);

    const infeasible = analyzeSetback(CARTRIDGE_PRESETS['308_win'], CARTRIDGE_PRESETS['223_rem']);
    expect(infeasible.can_rechamber_clean).toBe(false);
    expect(infeasible.rechamber_feasible).toBe(false);
    expect(infeasible.infeasible_reason).toBeTruthy();
  });

  it('preserves geometric invariants across wildcat necking, Ackley fireforming, and action truncation', () => {
    const win308 = CARTRIDGE_PRESETS['308_win'];
    const cal224 = STANDARD_CALIBERS.find((c) => Math.abs(c.inches - 0.224) < 0.001)!;
    const necked = transformNeckCaliber(win308, cal224).cartridge;
    expect(Math.abs(effectiveShoulderLength(necked) - necked.shoulder_length)).toBeLessThan(0.002);
    expect(necked.body_length + effectiveShoulderLength(necked)).toBeLessThan(necked.case_length);
    expect(necked.bore_diameter).toBeUndefined();
    expect(necked.bullet_profile).toBeUndefined();

    const rem280 = CARTRIDGE_PRESETS['280_rem'];
    const ackley = transformAckleyFireform(rem280, 40.0, 0.012).cartridge;
    expect(Math.abs(effectiveShoulderLength(ackley) - ackley.shoulder_length)).toBeLessThan(0.002);
    expect(ackley.body_length + effectiveShoulderLength(ackley)).toBeLessThan(ackley.case_length);
    expect(Math.abs(ackley.case_length + ackley.bullet_length - ackley.seating_depth - ackley.coal)).toBeLessThan(0.002);

    const ar15 = ACTION_PRESETS.find((a) => a.id === 'ar15')!;
    const truncated = transformActionTruncation(win308, ar15);
    expect(truncated.body_length + effectiveShoulderLength(truncated)).toBeLessThan(truncated.case_length);
    expect(Math.abs(truncated.case_length + truncated.bullet_length - truncated.seating_depth - truncated.coal)).toBeLessThan(0.002);
  });

  it('round-trips non-.308 LoadBench recipes accurately and sanitizes malformed JSON specs', () => {
    const rem223 = CARTRIDGE_PRESETS['223_rem'];
    const lbJson = exportLoadBenchRecipe(rem223);
    const parsed = parseWildcatSpec(lbJson);
    expect(parsed).not.toBeNull();
    expect(parsed!.bullet_diameter).toBeCloseTo(rem223.bullet_diameter, 3);
    expect(parsed!.neck_diameter_mouth).toBeCloseTo(rem223.neck_diameter_mouth, 3);
    expect(parsed!.base_diameter).toBeCloseTo(rem223.base_diameter, 3);
    expect(parsed!.max_pressure_bar).toBe(rem223.max_pressure_bar);

    const malformed = parseWildcatSpec(JSON.stringify({
      name: 'Malformed Test',
      case_length: -5,
      bullet_diameter: 0.308,
      base_diameter: Number.NaN,
      coal: -1,
    }));
    expect(malformed).not.toBeNull();
    const vol = calculateVolumetrics(malformed!);
    expect(Number.isFinite(vol.overflow_capacity_grains_h2o)).toBe(true);
    expect(vol.overflow_capacity_grains_h2o).toBeGreaterThan(0);
  });

  it('includes exact rim, beveled extractor groove, and SAAMI belt axial breakpoints in case outer sampling', () => {
    const wm = CARTRIDGE_PRESETS['300_win_mag'];
    const zs = getCaseOuterSampleZ(wm, 80, 0);
    const zGrooveEnd = wm.rim_thickness + wm.extractor_width;
    const zBevelStart = getExtractorBevelStartZ(wm);
    const zBeltEnd = getBeltEndZ(wm);
    expect(zBeltEnd).toBeCloseTo(0.220, 4);
    expect(zBevelStart).toBeLessThan(zGrooveEnd);
    expect(zs.some((z) => Math.abs(z - wm.rim_thickness) < 1e-4)).toBe(true);
    expect(zs.some((z) => Math.abs(z - zBevelStart) < 1e-4)).toBe(true);
    expect(zs.some((z) => Math.abs(z - zGrooveEnd) < 1e-4)).toBe(true);
    expect(zs.some((z) => Math.abs(z - zBeltEnd) < 1e-4)).toBe(true);

    // Midpoint along extractor bevel must transition smoothly between groove floor and belt/body wall
    const zBevelMid = (zBevelStart + zGrooveEnd) / 2;
    const rMid = getOuterRadiusAt(wm, zBevelMid);
    expect(rMid).toBeGreaterThan(wm.extractor_diameter / 2);
    expect(rMid).toBeLessThan((wm.belt_diameter || wm.base_diameter) / 2);
  });

  it('models smooth round-nose domes, heeled rimfire steps, polymer tips, hollow-point cavities, and Nagant recessed bullets', () => {
    // 1. Round-nose handgun bullet (.45 ACP 230gr FMJ RN) forms a smooth dome instead of a flat nose cliff
    const acp45 = CARTRIDGE_PRESETS['45_acp'];
    const acpProfile = resolveBulletProfile(acp45);
    expect(acpProfile.ogive_type).toBe('round_nose');
    expect(acpProfile.meplat_diameter_in).toBeLessThan(acp45.bullet_diameter * 0.15);
    const rTip = getBulletRadiusAt(acp45, acp45.bullet_length, acpProfile);
    const rNearTip = getBulletRadiusAt(acp45, acp45.bullet_length * 0.92, acpProfile);
    expect(rNearTip).toBeGreaterThan(rTip);
    expect(rNearTip).toBeLessThan(acp45.bullet_diameter / 2);

    // 1b. JHP handgun bullet (9x19mm 124gr JHP) populates hollow-point cavity geometry
    const luger = CARTRIDGE_PRESETS['9mm_parabellum'];
    const lugerProfile = resolveBulletProfile(luger);
    expect(lugerProfile.hollow_point_dia_in).toBeGreaterThan(0.1);
    expect(lugerProfile.hollow_point_depth_in).toBeGreaterThan(0.1);

    // 2. Heeled .22 LR rimfire bullet steps down inside the case mouth
    const lr22 = CARTRIDGE_PRESETS['22_lr'];
    const lrProfile = resolveBulletProfile(lr22);
    expect(lrProfile.is_heeled).toBe(true);
    const rHeel = getBulletRadiusAt(lr22, 0.05, lrProfile);
    const rExposed = getBulletRadiusAt(lr22, lr22.seating_depth + 0.05, lrProfile);
    const rCaseInner = lr22.neck_diameter_mouth / 2 - lr22.neck_wall_thickness;
    expect(rHeel).toBeLessThanOrEqual(rCaseInner + 1e-4);
    expect(rExposed).toBeCloseTo(lr22.bullet_diameter / 2, 4);

    // 3. Polymer-tipped rifle cartridge builds distinct polymerTipGeo + valid binary STL
    const creedmoor = CARTRIDGE_PRESETS['65_creedmoor'];
    const { caseGeo, bulletGeo, polymerTipGeo } = buildCaseAndBulletGeometries(creedmoor);
    expect(caseGeo.attributes.position.count).toBeGreaterThan(100);
    expect(bulletGeo.attributes.position.count).toBeGreaterThan(100);
    expect(polymerTipGeo).not.toBeNull();
    caseGeo.dispose();
    bulletGeo.dispose();
    polymerTipGeo?.dispose();

    // 4. Recessed Nagant bullet exports cleanly to binary STL without NaN or empty mesh
    const nagant = CARTRIDGE_PRESETS['762x38r_nagant'];
    const stl = generateCartridgeStlBinary(nagant);
    expect(stl.byteLength).toBeGreaterThan(1000);
  });

  it('maintains zero geometry anomalies across all real cartridge presets', () => {
    const anomalies: string[] = [];
    for (const [id, spec] of Object.entries(CARTRIDGE_PRESETS)) {
      if (id === 'little_boy_ordnance') continue;

      if (spec.rim_type === 'rimmed' || spec.rim_type === 'rimfire') {
        if (spec.extractor_width > 0) anomalies.push(`${id}: rimmed/rimfire has extractor_width=${spec.extractor_width}`);
      } else {
        if (spec.extractor_diameter <= 0 || spec.extractor_diameter >= spec.base_diameter) {
          anomalies.push(`${id}: invalid extractor_diameter=${spec.extractor_diameter} vs base=${spec.base_diameter}`);
        }
      }

      if (spec.rim_type === 'rebated' && spec.rim_diameter >= spec.base_diameter - 0.005) {
        anomalies.push(`${id}: rebated rim (${spec.rim_diameter}) is not smaller than base (${spec.base_diameter})`);
      }

      if (spec.rim_type !== 'rimfire') {
        const innerMouth = spec.neck_diameter_mouth - 2 * spec.neck_wall_thickness;
        if (innerMouth < spec.bullet_diameter - 0.006) {
          anomalies.push(`${id}: inner mouth ${innerMouth.toFixed(4)} < bullet ${spec.bullet_diameter}`);
        }
      }

      if (spec.body_length > spec.case_length + 1e-4) {
        anomalies.push(`${id}: body_length (${spec.body_length}) > case_length (${spec.case_length})`);
      }

      if (spec.rim_type === 'belted' && getBeltEndZ(spec) <= spec.rim_thickness + spec.extractor_width) {
        anomalies.push(`${id}: belt end does not extend past extractor groove`);
      }
    }
    expect(anomalies).toEqual([]);
  });

  it('generates syntactically valid Typst reamer and forming sheets with exact datum and chamber lengths', () => {
    const win308 = CARTRIDGE_PRESETS['308_win'];
    const reamer = resolveChamberSpec(win308);
    const typst = generateReamerTypst(win308, reamer, 'PTG');
    // Symbol cells must wrap underscores in inline raw backticks so Typst never parses unclosed italics
    expect(typst).toContain('[`D_pilot`]');
    expect(typst).toContain('[`L1_ch`]');
    expect(typst).not.toContain('[D_pilot]');
    expect(typst).not.toContain('bore bore');
    // Datum diameter must be 0.4000" (SAAMI datum), not shoulder_start_diameter (0.454")
    expect(typst).toContain('0.4000"');
    // Chamber body length must include headspace clearance
    expect(typst).toContain((win308.body_length + reamer.headspace_clearance).toFixed(4));

    const formingTypst = generateFormingTypst(win308, CARTRIDGE_PRESETS['30_06_springfield'], ['Trim case', 'Full-length size']);
    expect(formingTypst).toContain('Step 1:');
    expect(formingTypst).toContain('Step 2:');
  });
});
