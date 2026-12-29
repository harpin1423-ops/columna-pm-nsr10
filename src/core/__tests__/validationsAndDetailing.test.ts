import { describe, expect, it } from 'vitest';
import { DEFAULT_REBAR_CATALOG } from '../../data/nsr10Bars';
import { computeTransverseDetailing, generatePresetBars, mirrorSelectedBars } from '../rebarLayout';
import type { MaterialProps, RebarPresetConfig, SectionGeometry } from '../types';
import { fromDisplayForce, toDisplayForce, toDisplayStress } from '../units';
import { validateColumnNSR10 } from '../validations';

describe('Validaciones Normativas y Detallamiento Transversal NSR-10', () => {
  const baseMat: MaterialProps = {
    fc: 28,
    fy: 420,
    fyt: 420,
    Es: 200000,
    ecu: 0.003,
  };

  it('genera ganchos suplementarios automáticamente cuando la distancia libre supera 150 mm (NSR-10 C.7.10.5.3)', () => {
    const wideGeom: SectionGeometry = {
      shape: 'rectangular',
      b: 750,
      h: 750,
      D: 750,
      L: 3500,
      cc: 40,
      transverseType: 'ties',
      tieBarId: 'No.3',
      tieSpacing: 120,
      maxAggregateSize: 19,
      seismicCategory: 'DES',
    };
    const preset: RebarPresetConfig = {
      kind: 'perimeter',
      nx: 4,
      ny: 4,
      cornerBarId: 'No.8',
      faceBarId: 'No.8',
      topCount: 4,
      topBarId: 'No.8',
      bottomCount: 4,
      bottomBarId: 'No.8',
      sideEachCount: 2,
      sideBarId: 'No.8',
      circularCount: 8,
      startAngleDeg: 0,
      bundleCount: 1,
    };

    const bars = generatePresetBars(wideGeom, preset, DEFAULT_REBAR_CATALOG);
    const det = computeTransverseDetailing(wideGeom, bars, DEFAULT_REBAR_CATALOG);
    expect(det.crossties.length).toBeGreaterThanOrEqual(2);
    expect(det.legsX).toBeGreaterThan(2);
    expect(det.legsY).toBeGreaterThan(2);
  });

  it('detecta incumplimientos de recubrimiento < 40 mm, separación libre C.7.6.3 y estribo No. 4 para No. 11', () => {
    const geom: SectionGeometry = {
      shape: 'square',
      b: 260,
      h: 260,
      D: 260,
      L: 3000,
      cc: 25, // < 40 mm -> advertencia C.7.7.1
      transverseType: 'ties',
      tieBarId: 'No.3', // insuficiente para No. 11 -> error C.7.10.5.1
      tieSpacing: 120,
      maxAggregateSize: 19,
      seismicCategory: 'DES',
    };
    const crowdedBars = [
      { id: 'B1', x: -75, y: 75, barId: 'No.11', bundleCount: 1 as const },
      { id: 'B2', x: -35, y: 75, barId: 'No.11', bundleCount: 1 as const }, // muy cerca de B1
      { id: 'B3', x: 75, y: 75, barId: 'No.11', bundleCount: 1 as const },
      { id: 'B4', x: -75, y: -75, barId: 'No.11', bundleCount: 1 as const },
      { id: 'B5', x: 75, y: -75, barId: 'No.11', bundleCount: 1 as const },
    ];
    const det = computeTransverseDetailing(geom, crowdedBars, DEFAULT_REBAR_CATALOG);
    const val = validateColumnNSR10(geom, baseMat, crowdedBars, det, DEFAULT_REBAR_CATALOG);

    expect(val.allPassed).toBe(false);
    expect(val.hasWarnings).toBe(true);
    expect(val.barErrors['B1']?.length).toBeGreaterThan(0);
    expect(val.barErrors['B2']?.length).toBeGreaterThan(0);

    const tieItem = val.items.find((i) => i.id === 'tie_diameter');
    expect(tieItem?.passed).toBe(false);
  });

  it('espeja barras en Modo B y convierte unidades SI <-> MKS con exactitud', () => {
    const initial = [{ id: 'B1', x: -120, y: 180, barId: 'No.8', bundleCount: 1 as const }];
    const mirroredY = mirrorSelectedBars(initial, ['B1'], 'Y');
    expect(mirroredY).toHaveLength(2);
    expect(mirroredY[1]!.x).toBe(120);
    expect(mirroredY[1]!.y).toBe(180);

    const fTf = toDisplayForce(980.665, 'MKS');
    expect(fTf).toBeCloseTo(100, 5);
    expect(fromDisplayForce(fTf, 'MKS')).toBeCloseTo(980.665, 5);
    expect(toDisplayStress(28, 'MKS')).toBeCloseTo(285.52, 1);
  });
});
