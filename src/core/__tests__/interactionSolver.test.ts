import { describe, expect, it } from 'vitest';
import { computeBeta1, DEFAULT_REBAR_CATALOG } from '../../data/nsr10Bars';
import {
  computeCircularSegmentByFibers,
  computeCompressedConcrete,
  computeUniaxialDiagram,
  evaluateLoadCombinations,
  evaluateNeutralAxisState,
  runFullColumnAnalysis,
} from '../interactionSolver';
import { generatePresetBars } from '../rebarLayout';
import type { MaterialProps, PlacedBar, RebarPresetConfig, SectionGeometry } from '../types';

function expectWithinPct(actual: number, expected: number, maxPct = 0.5) {
  const denom = Math.max(1e-6, Math.abs(expected));
  const pct = (Math.abs(actual - expected) / denom) * 100;
  expect(pct).toBeLessThanOrEqual(maxPct);
}

describe('Motor Estructural NSR-10 — Verificación Analítica', () => {
  it('calcula beta_1 exactamente según NSR-10 C.10.2.7.3', () => {
    expect(computeBeta1(21)).toBeCloseTo(0.85, 6);
    expect(computeBeta1(28)).toBeCloseTo(0.85, 6);
    expect(computeBeta1(35)).toBeCloseTo(0.80, 6);
    expect(computeBeta1(42)).toBeCloseTo(0.75, 6);
    expect(computeBeta1(56)).toBeCloseTo(0.65, 6);
    expect(computeBeta1(70)).toBeCloseTo(0.65, 6);
  });

  it('valida fórmula exacta del segmento circular contra integración por 6000 fibras (error < 0.02 %)', () => {
    const geom: SectionGeometry = {
      shape: 'circular',
      b: 600,
      h: 600,
      D: 600,
      L: 3000,
      cc: 40,
      transverseType: 'spiral',
      tieBarId: 'No.3',
      tieSpacing: 60,
      maxAggregateSize: 19,
      seismicCategory: 'DES',
    };
    const R = 300;
    for (const a of [45, 120, 210, 300, 430, 550]) {
      const exact = computeCompressedConcrete(geom, Math.PI / 2, a);
      const fiber = computeCircularSegmentByFibers(R, a, 6000);
      expectWithinPct(exact.Acomp, fiber.area, 0.02);
      expectWithinPct(R - exact.centroidDepthFromTop, fiber.centroidW, 0.02);
    }
  });

  it('Caso 1: Columna rectangular simétrica 400×500 mm con 6 barras No. 8 y estribos No. 3 (tolerancia <= 0.5 %)', () => {
    const geometry: SectionGeometry = {
      shape: 'rectangular',
      b: 400,
      h: 500,
      D: 500,
      L: 3200,
      cc: 40,
      transverseType: 'ties',
      tieBarId: 'No.3',
      tieSpacing: 150,
      maxAggregateSize: 19,
      seismicCategory: 'DES',
    };
    const materials: MaterialProps = {
      fc: 28,
      fy: 420,
      fyt: 420,
      Es: 200000,
      ecu: 0.003,
    };
    const preset: RebarPresetConfig = {
      kind: 'two-faces-x',
      nx: 3,
      ny: 2,
      cornerBarId: 'No.8',
      faceBarId: 'No.8',
      topCount: 3,
      topBarId: 'No.8',
      bottomCount: 3,
      bottomBarId: 'No.8',
      sideEachCount: 0,
      sideBarId: 'No.8',
      circularCount: 8,
      startAngleDeg: 0,
      bundleCount: 1,
    };

    const bars = generatePresetBars(geometry, preset, DEFAULT_REBAR_CATALOG);
    expect(bars).toHaveLength(6);

    const diagram = computeUniaxialDiagram('X', geometry, materials, bars, DEFAULT_REBAR_CATALOG);
    expect(diagram.positiveBranch.length).toBeGreaterThanOrEqual(200);

    // Valores resueltos a mano:
    // P0 = [0.85*28*(200000 - 3060) + 420*3060]/1000 = 5972.372 kN
    // phi*Pn,max = 0.80 * 0.65 * 5972.372 = 3105.63344 kN
    expectWithinPct(diagram.P0, 5972.372, 0.05);
    expectWithinPct(diagram.phiPnMax, 3105.6334, 0.05);
    expectWithinPct(diagram.Pt, -1285.2, 0.05);

    // Punto balanceado: cb = (0.003/0.0051)*437.8 = 257.5294 mm
    // Pnb = 2047.514 kN, Mnb = 527.4181 kN·m, phi = 0.65
    const bal = diagram.notablePositive.find((n) => n.key === 'balanced')!;
    expect(bal).toBeDefined();
    expectWithinPct(bal.point.c, 257.5294, 0.05);
    expectWithinPct(bal.point.Pn, 2047.514, 0.1);
    expectWithinPct(bal.point.Mn, 527.4181, 0.1);
    expectWithinPct(bal.point.phiPn, 1330.8841, 0.1);
    expectWithinPct(bal.point.phiMn, 342.8218, 0.1);

    // Límite control por tracción (et = 0.005): c = 164.175 mm
    // Pn = 1219.6929 kN, Mn = 460.3565 kN·m, phi = 0.90
    const tc = diagram.notablePositive.find((n) => n.key === 'tension_control')!;
    expect(tc).toBeDefined();
    expectWithinPct(tc.point.c, 164.175, 0.05);
    expectWithinPct(tc.point.Pn, 1219.6929, 0.1);
    expectWithinPct(tc.point.Mn, 460.3565, 0.1);
    expect(tc.point.phi).toBeCloseTo(0.90, 4);

    // Simetría +Mx vs -Mx
    const balNeg = diagram.notableNegative.find((n) => n.key === 'balanced')!;
    expectWithinPct(Math.abs(balNeg.point.Mn), bal.point.Mn, 0.01);
  });

  it('Caso 2: Columna rectangular asimétrica 350×550 mm (f\'c = 35 MPa, 4 No. 8 arriba + 2 No. 6 abajo, tolerancia <= 0.5 %)', () => {
    const geometry: SectionGeometry = {
      shape: 'rectangular',
      b: 350,
      h: 550,
      D: 550,
      L: 3000,
      cc: 40,
      transverseType: 'ties',
      tieBarId: 'No.3',
      tieSpacing: 150,
      maxAggregateSize: 19,
      seismicCategory: 'DES',
    };
    const materials: MaterialProps = {
      fc: 35, // beta1 = 0.80
      fy: 420,
      fyt: 420,
      Es: 200000,
      ecu: 0.003,
    };
    const bars: PlacedBar[] = [
      // 4 No. 8 en cara superior (y = +275 - (40 + 9.5 + 12.7) = +212.8 mm)
      { id: 'B1', x: -112.8, y: 212.8, barId: 'No.8', bundleCount: 1 },
      { id: 'B2', x: -37.6, y: 212.8, barId: 'No.8', bundleCount: 1 },
      { id: 'B3', x: 37.6, y: 212.8, barId: 'No.8', bundleCount: 1 },
      { id: 'B4', x: 112.8, y: 212.8, barId: 'No.8', bundleCount: 1 },
      // 2 No. 6 en cara inferior (y = -275 + (40 + 9.5 + 9.55) = -215.95 mm)
      { id: 'B5', x: -115.95, y: -215.95, barId: 'No.6', bundleCount: 1 },
      { id: 'B6', x: 115.95, y: -215.95, barId: 'No.6', bundleCount: 1 },
    ];

    const diagram = computeUniaxialDiagram('X', geometry, materials, bars, DEFAULT_REBAR_CATALOG);

    // P0 = [0.85*35*(192500 - 2608) + 420*2608]/1000 = 6744.647 kN
    // Centroide plástico y_pc = +18.02086 mm
    expectWithinPct(diagram.P0, 6744.647, 0.05);
    expectWithinPct(diagram.plasticCentroid.y, 18.02086, 0.05);

    // En P0 (compresión pura) el momento respecto al centroide plástico debe ser exactamente 0
    expect(Math.abs(diagram.positiveBranch[0]!.Mn)).toBeLessThan(1e-6);

    // Falla balanceada +Mx (compresión arriba, dt = 275 + 215.95 = 490.95 mm, yc = 275 - 18.02086 = 256.97914 mm):
    // cb = (3/5.1)*490.95 = 288.79412 mm; ab = 0.80*cb = 231.03529 mm
    // Cc = 0.85*35*350*231.03529/1000 = 2405.65498 kN; brazo = 256.97914 - 115.51765 = 141.46149 mm -> Mc = 340.3075 kN·m
    // Acero sup (d1=62.2 < ab, fluye en compresión): Fs1 = 2040*(420-29.75)/1000 = 796.110 kN; brazo = 256.97914 - 62.2 = 194.77914 -> Ms1 = 155.0656 kN·m
    // Acero inf (d2=490.95, fluye en tracción): Fs2 = -568*420/1000 = -238.560 kN; brazo = 256.97914 - 490.95 = -233.97086 -> Ms2 = +55.8161 kN·m
    // Pnb+ = 2405.6550 + 796.110 - 238.560 = 2963.2050 kN
    // Mnb+ = 340.3075 + 155.0656 + 55.8161 = 551.1892 kN·m
    const balPos = diagram.notablePositive.find((n) => n.key === 'balanced')!;
    expectWithinPct(balPos.point.Pn, 2963.205, 0.1);
    expectWithinPct(balPos.point.Mn, 551.1892, 0.1);

    // En flexión asimétrica, la rama negativa tiene capacidad distinta a la positiva
    const balNeg = diagram.notableNegative.find((n) => n.key === 'balanced')!;
    expect(Math.abs(balNeg.point.Pn - balPos.point.Pn)).toBeGreaterThan(500);
  });

  it('Caso 3: Columna circular D = 500 mm con espiral No. 3 y 8 barras No. 8 (tolerancia <= 0.5 %)', () => {
    const geometry: SectionGeometry = {
      shape: 'circular',
      b: 500,
      h: 500,
      D: 500,
      L: 3500,
      cc: 40,
      transverseType: 'spiral',
      tieBarId: 'No.3',
      tieSpacing: 55,
      maxAggregateSize: 19,
      seismicCategory: 'DES',
    };
    const materials: MaterialProps = {
      fc: 28,
      fy: 420,
      fyt: 420,
      Es: 200000,
      ecu: 0.003,
    };
    const preset: RebarPresetConfig = {
      kind: 'circular',
      nx: 3,
      ny: 3,
      cornerBarId: 'No.8',
      faceBarId: 'No.8',
      topCount: 3,
      topBarId: 'No.8',
      bottomCount: 3,
      bottomBarId: 'No.8',
      sideEachCount: 0,
      sideBarId: 'No.8',
      circularCount: 8,
      startAngleDeg: 0,
      bundleCount: 1,
    };

    const bars = generatePresetBars(geometry, preset, DEFAULT_REBAR_CATALOG);
    expect(bars).toHaveLength(8);

    const full = runFullColumnAnalysis(geometry, materials, bars, [
      { id: 'L1', name: '1.2D + 1.6L', Pu: 2500, Mux: 160, Muy: 110 },
      { id: 'L2', name: 'Sobrecarga extrema', Pu: 4200, Mux: 350, Muy: 300 },
    ]);

    // P0 = [0.85*28*(196349.5408 - 4080) + 420*4080]/1000 = 6289.6151 kN
    // phi*Pn,max = 0.85 * 0.75 * 6289.6151 = 4009.6296 kN
    expectWithinPct(full.diagramX.P0, 6289.6151, 0.05);
    expectWithinPct(full.diagramX.phiPnMax, 4009.6296, 0.05);

    // Evaluar estado analítico exacto en a = R = 250 mm (c = 250 / 0.85 = 294.117647 mm):
    const cSemi = 250 / 0.85;
    const { point } = evaluateNeutralAxisState(
      cSemi,
      Math.PI / 2,
      geometry,
      materials,
      bars,
      DEFAULT_REBAR_CATALOG,
      'X',
      'positive',
    );

    // Verificación manual en semicírculo comprimido:
    // Cc = 2336.5595 kN, Mc = 247.9167 kN·m
    // Barra 90°: Fs = 510*396.2/1000 = 202.0620 kN, y = +187.8 -> M = 37.9472 kN·m
    // 2 Barras 45°,135°: Fs = 2*510*337.1012/1000 = 343.8432 kN, y = +132.7947 -> M = 45.6605 kN·m
    // 2 Barras 0°,180°: Fs = 2*510*66.2/1000 = 67.5240 kN, y = 0 -> M = 0
    // 2 Barras 225°,315°: Fs = 2*510*(-180.9012)/1000 = -184.5192 kN, y = -132.7947 -> M = 24.5032 kN·m
    // Barra 270°: Fs = 510*(-293.1096)/1000 = -149.4859 kN, y = -187.8 -> M = 28.0735 kN·m
    // Pn_hand = 2336.5595 + 202.0620 + 343.8432 + 67.5240 - 184.5192 - 149.4859 = 2615.9836 kN
    // Mn_hand = 247.9167 + 37.9472 + 45.6605 + 0 + 24.5032 + 28.0735 = 384.1011 kN·m
    expectWithinPct(point.Pn, 2615.9836, 0.05);
    expectWithinPct(point.Mn, 384.1011, 0.05);

    // Validaciones normativas deben aprobarse todas
    expect(full.validations.allPassed).toBe(true);

    // Combinación L1 debe cumplir y L2 debe fallar
    const c1 = evaluateLoadCombinations(
      [{ id: 'L1', name: 'Servicio/Diseño', Pu: 2200, Mux: 140, Muy: 90 }],
      full.diagramX,
      full.diagramY,
      geometry,
      materials,
      bars,
    )[0]!;
    expect(c1.passesBiaxial).toBe(true);
    expect(c1.dcRatioBiaxialExact).toBeGreaterThan(0.3);
    expect(c1.dcRatioBiaxialExact).toBeLessThan(1.0);

    expect(full.loadChecks[1]!.passesBiaxial).toBe(false);
    expect(full.loadChecks[1]!.dcRatioBiaxialExact).toBeGreaterThan(1.0);
  });
});
