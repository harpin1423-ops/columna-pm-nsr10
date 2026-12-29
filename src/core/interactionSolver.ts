import { computeBeta1, DEFAULT_REBAR_CATALOG, getBarById, type RebarSpec } from '../data/nsr10Bars';
import { computeTransverseDetailing, getEffectiveDims, getEquivalentBarDiameter } from './rebarLayout';
import type {
  BarStepDetail,
  BendingAxis,
  BiaxialSurfaceMesh,
  FullAnalysisOutput,
  InteractionPoint,
  LoadCheckResult,
  LoadCombination,
  MaterialProps,
  NotablePointInfo,
  NotablePointKey,
  PlacedBar,
  SectionGeometry,
  StepByStepTrace,
  StrainZone,
  UniaxialDiagramResult,
} from './types';
import { validateColumnNSR10 } from './validations';

export interface CompressedConcreteResult {
  Acomp: number; // mm^2
  xComp: number; // mm respecto al centro geométrico
  yComp: number; // mm respecto al centro geométrico
  centroidDepthFromTop: number; // mm desde fibra extrema comprimida
  sectionDepth: number; // H total proyectada en dirección del eje neutro (mm)
  wMax: number; // proyección máxima de la fibra extrema comprimida (mm)
}

/**
 * Integración numérica por fibras de alta resolución para sección circular (para validación cruzada).
 */
export function computeCircularSegmentByFibers(
  radius: number,
  a: number,
  numFibers = 4000,
): { area: number; centroidW: number } {
  const aClamped = Math.max(0, Math.min(2 * radius, a));
  if (aClamped <= 1e-9) return { area: 0, centroidW: radius };
  const wMin = radius - aClamped;
  const dw = aClamped / numFibers;
  let area = 0;
  let firstMoment = 0;
  for (let i = 0; i < numFibers; i++) {
    const w = wMin + (i + 0.5) * dw;
    const width = 2 * Math.sqrt(Math.max(0, radius * radius - w * w));
    const dA = width * dw;
    area += dA;
    firstMoment += w * dA;
  }
  return { area, centroidW: area > 0 ? firstMoment / area : radius };
}

/**
 * Recorte exacto de polígono convexo contra el semiplano x*ux + y*uy >= wThreshold (Sutherland-Hodgman).
 */
function clipPolygonHalfPlane(
  poly: Array<{ x: number; y: number }>,
  ux: number,
  uy: number,
  wThreshold: number,
): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  const n = poly.length;
  if (n === 0) return out;

  for (let i = 0; i < n; i++) {
    const curr = poly[i]!;
    const prev = poly[(i + n - 1) % n]!;
    const dCurr = curr.x * ux + curr.y * uy - wThreshold;
    const dPrev = prev.x * ux + prev.y * uy - wThreshold;

    if (dCurr >= -1e-11) {
      if (dPrev < -1e-11) {
        const t = dPrev / (dPrev - dCurr);
        out.push({
          x: prev.x + t * (curr.x - prev.x),
          y: prev.y + t * (curr.y - prev.y),
        });
      }
      out.push(curr);
    } else if (dPrev >= -1e-11) {
      const t = dPrev / (dPrev - dCurr);
      out.push({
        x: prev.x + t * (curr.x - prev.x),
        y: prev.y + t * (curr.y - prev.y),
      });
    }
  }
  return out;
}

/**
 * Calcula área y centroide exactos de la zona comprimida de Whitney para cualquier forma y ángulo alphaRad.
 * El vector unitario (cos(alpha), sin(alpha)) apunta hacia la fibra extrema en compresión.
 */
export function computeCompressedConcrete(
  geometry: SectionGeometry,
  alphaRad: number,
  aRaw: number,
): CompressedConcreteResult {
  const dims = getEffectiveDims(geometry);
  const ux = Math.cos(alphaRad);
  const uy = Math.sin(alphaRad);

  if (geometry.shape === 'circular') {
    const R = dims.D / 2;
    const wMax = R;
    const sectionDepth = 2 * R;
    const a = Math.max(0, Math.min(sectionDepth, aRaw));

    if (a <= 1e-9) {
      return {
        Acomp: 0,
        xComp: R * ux,
        yComp: R * uy,
        centroidDepthFromTop: 0,
        sectionDepth,
        wMax,
      };
    }
    if (a >= sectionDepth - 1e-9) {
      return {
        Acomp: Math.PI * R * R,
        xComp: 0,
        yComp: 0,
        centroidDepthFromTop: R,
        sectionDepth,
        wMax,
      };
    }

    // Fórmula analítica exacta del segmento circular comprimido
    const cosPhi = Math.max(-1, Math.min(1, (R - a) / R));
    const phi = Math.acos(cosPhi);
    const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
    const Acomp = R * R * (phi - sinPhi * cosPhi);
    const wBar = Acomp > 1e-12 ? ((2 / 3) * R * R * R * sinPhi * sinPhi * sinPhi) / Acomp : R;

    return {
      Acomp,
      xComp: wBar * ux,
      yComp: wBar * uy,
      centroidDepthFromTop: R - wBar,
      sectionDepth,
      wMax,
    };
  }

  // Rectangular o cuadrada
  const hb = dims.b / 2;
  const hh = dims.h / 2;
  const wMax = hb * Math.abs(ux) + hh * Math.abs(uy);
  const sectionDepth = 2 * wMax;
  const a = Math.max(0, Math.min(sectionDepth, aRaw));

  if (a <= 1e-9) {
    return {
      Acomp: 0,
      xComp: wMax * ux,
      yComp: wMax * uy,
      centroidDepthFromTop: 0,
      sectionDepth,
      wMax,
    };
  }
  if (a >= sectionDepth - 1e-9) {
    return {
      Acomp: dims.b * dims.h,
      xComp: 0,
      yComp: 0,
      centroidDepthFromTop: wMax,
      sectionDepth,
      wMax,
    };
  }

  // Ruta rápida analítica exacta para ejes ortogonales uniaxiales
  if (Math.abs(ux) < 1e-11) {
    const signY = uy >= 0 ? 1 : -1;
    const Acomp = dims.b * a;
    const yComp = signY * (hh - a / 2);
    return {
      Acomp,
      xComp: 0,
      yComp,
      centroidDepthFromTop: a / 2,
      sectionDepth,
      wMax,
    };
  }
  if (Math.abs(uy) < 1e-11) {
    const signX = ux >= 0 ? 1 : -1;
    const Acomp = dims.h * a;
    const xComp = signX * (hb - a / 2);
    return {
      Acomp,
      xComp,
      yComp: 0,
      centroidDepthFromTop: a / 2,
      sectionDepth,
      wMax,
    };
  }

  // Ángulo oblicuo general (flexión biaxial 3D): recorte exacto del rectángulo
  const rectPoly = [
    { x: -hb, y: -hh },
    { x: hb, y: -hh },
    { x: hb, y: hh },
    { x: -hb, y: hh },
  ];
  const wThreshold = wMax - a;
  const clipped = clipPolygonHalfPlane(rectPoly, ux, uy, wThreshold);
  if (clipped.length < 3) {
    return {
      Acomp: 0,
      xComp: wMax * ux,
      yComp: wMax * uy,
      centroidDepthFromTop: 0,
      sectionDepth,
      wMax,
    };
  }

  let twiceArea = 0;
  let cxAcc = 0;
  let cyAcc = 0;
  for (let i = 0; i < clipped.length; i++) {
    const p0 = clipped[i]!;
    const p1 = clipped[(i + 1) % clipped.length]!;
    const cross = p0.x * p1.y - p1.x * p0.y;
    twiceArea += cross;
    cxAcc += (p0.x + p1.x) * cross;
    cyAcc += (p0.y + p1.y) * cross;
  }

  const Acomp = Math.abs(twiceArea) / 2;
  if (Acomp < 1e-9) {
    return {
      Acomp: 0,
      xComp: wMax * ux,
      yComp: wMax * uy,
      centroidDepthFromTop: 0,
      sectionDepth,
      wMax,
    };
  }
  const xComp = cxAcc / (3 * twiceArea);
  const yComp = cyAcc / (3 * twiceArea);
  const wComp = xComp * ux + yComp * uy;

  return {
    Acomp,
    xComp,
    yComp,
    centroidDepthFromTop: wMax - wComp,
    sectionDepth,
    wMax,
  };
}

/**
 * Calcula el Centroide Plástico (xpc, ypc) y las resistencias axiales extremas P0, Pt, Pn,max y phi*Pn,max.
 */
export function computeSectionAxialLimits(
  geometry: SectionGeometry,
  materials: MaterialProps,
  bars: PlacedBar[],
  catalog: RebarSpec[] = DEFAULT_REBAR_CATALOG,
) {
  const dims = getEffectiveDims(geometry);
  const Ag = dims.Ag;
  let Ast = 0;
  let sumMomentX = 0;
  let sumMomentY = 0;

  for (const b of bars) {
    const spec = getBarById(b.barId, catalog);
    const Asi = spec.area * b.bundleCount;
    Ast += Asi;
    const netStress = materials.fy - 0.85 * materials.fc; // MPa = N/mm^2
    sumMomentX += Asi * netStress * b.x;
    sumMomentY += Asi * netStress * b.y;
  }

  // P0 en Newtons -> convertir a kN
  const P0_N = 0.85 * materials.fc * (Ag - Ast) + materials.fy * Ast;
  const P0 = P0_N / 1000;
  const Pt = (-materials.fy * Ast) / 1000;

  const xpc = P0_N > 1e-6 ? sumMomentX / P0_N : 0;
  const ypc = P0_N > 1e-6 ? sumMomentY / P0_N : 0;

  const alphaMax = geometry.transverseType === 'spiral' ? 0.85 : 0.80;
  const phiComp = geometry.transverseType === 'spiral' ? 0.75 : 0.65;
  const PnMax = alphaMax * P0;
  const phiPnMax = phiComp * PnMax;

  return {
    Ag,
    Ast,
    P0,
    Pt,
    PnMax,
    phiPnMax,
    alphaMax,
    phiComp,
    plasticCentroid: { x: xpc, y: ypc },
  };
}

/**
 * Calcula el factor phi y la zona de deformación según NSR-10 C.9.3.2.
 * @param et Deformación neta de tracción en el acero extremo (+ en tracción).
 */
export function computePhiNSR10(
  et: number,
  ey: number,
  transverseType: SectionGeometry['transverseType'],
): { phi: number; zone: StrainZone; phiComp: number } {
  const phiComp = transverseType === 'spiral' ? 0.75 : 0.65;
  if (et <= ey + 1e-12) {
    return { phi: phiComp, zone: 'compression', phiComp };
  }
  if (et >= 0.005 - 1e-12) {
    return { phi: 0.90, zone: 'tension', phiComp };
  }
  const ratio = (et - ey) / (0.005 - ey);
  const phi = phiComp + (0.90 - phiComp) * ratio;
  return { phi, zone: 'transition', phiComp };
}

/**
 * Evalúa un estado completo de compatibilidad de deformaciones para una profundidad de eje neutro `c`
 * y un ángulo de fibra extrema comprimida `alphaRad`.
 * - c = Infinity -> Compresión pura (P0)
 * - c = -Infinity -> Tracción pura (Pt)
 */
export function evaluateNeutralAxisState(
  c: number,
  alphaRad: number,
  geometry: SectionGeometry,
  materials: MaterialProps,
  bars: PlacedBar[],
  catalog: RebarSpec[] = DEFAULT_REBAR_CATALOG,
  axisForTrace: BendingAxis = 'X',
  senseForTrace: 'positive' | 'negative' = 'positive',
): { point: InteractionPoint; trace: StepByStepTrace } {
  const limits = computeSectionAxialLimits(geometry, materials, bars, catalog);
  const beta1 = computeBeta1(materials.fc);
  const ey = materials.fy / materials.Es;
  const ux = Math.cos(alphaRad);
  const uy = Math.sin(alphaRad);

  const dims = getEffectiveDims(geometry);
  const wMax =
    geometry.shape === 'circular'
      ? dims.D / 2
      : (dims.b / 2) * Math.abs(ux) + (dims.h / 2) * Math.abs(uy);
  const sectionDepth = 2 * wMax;

  // Proyección del centroide plástico desde la fibra extrema comprimida
  const wPc = limits.plasticCentroid.x * ux + limits.plasticCentroid.y * uy;
  const yc = wMax - wPc;

  // Distancia dt al acero más alejado de la fibra extrema comprimida
  let dt = 0;
  const barProjections = bars.map((b, idx) => {
    const spec = getBarById(b.barId, catalog);
    const dbEq = getEquivalentBarDiameter(spec.db, b.bundleCount);
    const Asi = spec.area * b.bundleCount;
    const wi = b.x * ux + b.y * uy;
    const di = wMax - wi;
    if (di > dt) dt = di;
    return { bar: b, idx, spec, dbEq, Asi, wi, di };
  });

  // Caso especial 1: Compresión pura (c = +Infinity)
  if (c === Infinity) {
    const comp = computeCompressedConcrete(geometry, alphaRad, sectionDepth);
    const Cc = (0.85 * materials.fc * comp.Acomp) / 1000;
    const barDetails: BarStepDetail[] = barProjections.map(({ bar, idx, spec, dbEq, Asi, di }) => {
      const esi = materials.ecu;
      const fsi = Math.min(materials.fy, Math.max(-materials.fy, materials.Es * esi));
      const displaced = 0.85 * materials.fc;
      const Fsi = (Asi * (fsi - displaced)) / 1000;
      const FsiGross = (Asi * fsi) / 1000;
      const leverArm = yc - di;
      const momentContribution = (Fsi * leverArm) / 1000;
      return {
        barId: bar.id,
        index: idx + 1,
        label: bar.bundleCount > 1 ? `${bar.bundleCount}×${spec.label}` : spec.label,
        bundleCount: bar.bundleCount,
        x: bar.x,
        y: bar.y,
        db: spec.db,
        dbEq,
        Asi,
        di,
        esi,
        fsi,
        inCompressionBlock: true,
        displacedConcreteStress: displaced,
        Fsi,
        FsiGross,
        leverArm,
        momentContribution,
      };
    });

    const sumFsi = barDetails.reduce((s, b) => s + b.Fsi, 0);
    const Pn = Cc + sumFsi;
    const phiInfo = computePhiNSR10(-materials.ecu, ey, geometry.transverseType);
    const phiPnRaw = phiInfo.phi * Pn;
    const phiPn = Math.min(phiPnRaw, limits.phiPnMax);

    const point: InteractionPoint = {
      index: 0,
      c: Infinity,
      a: sectionDepth,
      Cc,
      concreteCentroidDepth: comp.centroidDepthFromTop,
      Acomp: comp.Acomp,
      Pn,
      Mn: 0,
      Mnx: 0,
      Mny: 0,
      et: -materials.ecu,
      zone: 'compression',
      phi: phiInfo.phi,
      phiPnRaw,
      phiPn,
      phiMn: 0,
      phiMnx: 0,
      phiMny: 0,
      isCapped: phiPnRaw > limits.phiPnMax + 1e-6,
      notableKey: 'P0',
    };

    const trace: StepByStepTrace = {
      axis: axisForTrace,
      sense: senseForTrace,
      angleRad: alphaRad,
      Ag: limits.Ag,
      Ast: limits.Ast,
      rho: limits.Ag > 0 ? limits.Ast / limits.Ag : 0,
      beta1,
      ey,
      sectionDepth,
      yc,
      dt,
      c: Infinity,
      a: sectionDepth,
      Acomp: comp.Acomp,
      concreteCentroidDepth: comp.centroidDepthFromTop,
      Cc,
      concreteLeverArm: yc - comp.centroidDepthFromTop,
      concreteMoment: (Cc * (yc - comp.centroidDepthFromTop)) / 1000,
      bars: barDetails,
      sumFsi,
      sumSteelMoment: barDetails.reduce((s, b) => s + b.momentContribution, 0),
      Pn,
      Mn: 0,
      P0: limits.P0,
      PnMax: limits.PnMax,
      phiPnMax: limits.phiPnMax,
      et: -materials.ecu,
      zone: 'compression',
      phiComp: phiInfo.phiComp,
      phi: phiInfo.phi,
      phiPnRaw,
      phiPn,
      phiMn: 0,
    };
    return { point, trace };
  }

  // Caso especial 2: Tracción pura (c = -Infinity)
  if (c === -Infinity) {
    let Mnx = 0;
    let Mny = 0;
    const barDetails: BarStepDetail[] = barProjections.map(({ bar, idx, spec, dbEq, Asi, di }) => {
      const esi = -ey;
      const fsi = -materials.fy;
      const Fsi = (Asi * fsi) / 1000;
      const leverArm = yc - di;
      const momentContribution = (Fsi * leverArm) / 1000;
      Mnx += (Fsi * (bar.y - limits.plasticCentroid.y)) / 1000;
      Mny += (Fsi * (bar.x - limits.plasticCentroid.x)) / 1000;
      return {
        barId: bar.id,
        index: idx + 1,
        label: bar.bundleCount > 1 ? `${bar.bundleCount}×${spec.label}` : spec.label,
        bundleCount: bar.bundleCount,
        x: bar.x,
        y: bar.y,
        db: spec.db,
        dbEq,
        Asi,
        di,
        esi,
        fsi,
        inCompressionBlock: false,
        displacedConcreteStress: 0,
        Fsi,
        FsiGross: Fsi,
        leverArm,
        momentContribution,
      };
    });

    const sumFsi = barDetails.reduce((s, b) => s + b.Fsi, 0);
    const sumSteelMoment = barDetails.reduce((s, b) => s + b.momentContribution, 0);
    const phi = 0.90;
    const phiComp = geometry.transverseType === 'spiral' ? 0.75 : 0.65;

    const point: InteractionPoint = {
      index: 0,
      c: -Infinity,
      a: 0,
      Cc: 0,
      concreteCentroidDepth: 0,
      Acomp: 0,
      Pn: sumFsi,
      Mn: Math.abs(sumSteelMoment) < 1e-6 ? 0 : sumSteelMoment,
      Mnx: Math.abs(Mnx) < 1e-6 ? 0 : Mnx,
      Mny: Math.abs(Mny) < 1e-6 ? 0 : Mny,
      et: Infinity,
      zone: 'tension',
      phi,
      phiPnRaw: phi * sumFsi,
      phiPn: phi * sumFsi,
      phiMn: Math.abs(sumSteelMoment) < 1e-6 ? 0 : phi * sumSteelMoment,
      phiMnx: Math.abs(Mnx) < 1e-6 ? 0 : phi * Mnx,
      phiMny: Math.abs(Mny) < 1e-6 ? 0 : phi * Mny,
      isCapped: false,
      notableKey: 'pure_tension',
    };

    const trace: StepByStepTrace = {
      axis: axisForTrace,
      sense: senseForTrace,
      angleRad: alphaRad,
      Ag: limits.Ag,
      Ast: limits.Ast,
      rho: limits.Ag > 0 ? limits.Ast / limits.Ag : 0,
      beta1,
      ey,
      sectionDepth,
      yc,
      dt,
      c: -Infinity,
      a: 0,
      Acomp: 0,
      concreteCentroidDepth: 0,
      Cc: 0,
      concreteLeverArm: yc,
      concreteMoment: 0,
      bars: barDetails,
      sumFsi,
      sumSteelMoment,
      Pn: sumFsi,
      Mn: point.Mn,
      P0: limits.P0,
      PnMax: limits.PnMax,
      phiPnMax: limits.phiPnMax,
      et: Infinity,
      zone: 'tension',
      phiComp,
      phi,
      phiPnRaw: point.phiPnRaw,
      phiPn: point.phiPn,
      phiMn: point.phiMn,
    };
    return { point, trace };
  }

  // Estado general para profundidad finita c > 0
  const cSafe = Math.max(1e-4, c);
  const a = Math.min(beta1 * cSafe, sectionDepth);
  const comp = computeCompressedConcrete(geometry, alphaRad, a);
  const Cc = (0.85 * materials.fc * comp.Acomp) / 1000; // kN

  // Momentos vectoriales respecto al centroide plástico (xpc, ypc):
  // Para fibra superior comprimida (+Y), brazo respecto a X es (y - ypc) -> Mnx > 0 comprime fibras +Y
  // Para fibra derecha comprimida (+X), brazo respecto a Y es (x - xpc) -> Mny > 0 comprime fibras +X
  let Mnx = (Cc * (comp.yComp - limits.plasticCentroid.y)) / 1000;
  let Mny = (Cc * (comp.xComp - limits.plasticCentroid.x)) / 1000;

  const barDetails: BarStepDetail[] = barProjections.map(({ bar, idx, spec, dbEq, Asi, di }) => {
    const esi = materials.ecu * ((cSafe - di) / cSafe);
    const fsi = Math.max(-materials.fy, Math.min(materials.fy, materials.Es * esi));
    const inCompressionBlock = di <= a + 1e-9;
    const displacedConcreteStress = inCompressionBlock ? 0.85 * materials.fc : 0;
    const Fsi = (Asi * (fsi - displacedConcreteStress)) / 1000; // kN
    const FsiGross = (Asi * fsi) / 1000; // kN
    const leverArm = yc - di;
    const momentContribution = (Fsi * leverArm) / 1000; // kN·m en la dirección proyectada u

    Mnx += (Fsi * (bar.y - limits.plasticCentroid.y)) / 1000;
    Mny += (Fsi * (bar.x - limits.plasticCentroid.x)) / 1000;

    return {
      barId: bar.id,
      index: idx + 1,
      label: bar.bundleCount > 1 ? `${bar.bundleCount}×${spec.label}` : spec.label,
      bundleCount: bar.bundleCount,
      x: bar.x,
      y: bar.y,
      db: spec.db,
      dbEq,
      Asi,
      di,
      esi,
      fsi,
      inCompressionBlock,
      displacedConcreteStress,
      Fsi,
      FsiGross,
      leverArm,
      momentContribution,
    };
  });

  const concreteLeverArm = yc - comp.centroidDepthFromTop;
  const concreteMoment = (Cc * concreteLeverArm) / 1000;
  const sumFsi = barDetails.reduce((s, b) => s + b.Fsi, 0);
  const sumSteelMoment = barDetails.reduce((s, b) => s + b.momentContribution, 0);

  const Pn = Cc + sumFsi;
  // Momento proyectado sobre la dirección del eje analizado: Mn = Cc*(yc - centroidDepth) + sum(Fsi*(yc - di))
  const MnProjected = concreteMoment + sumSteelMoment;
  const signSense = senseForTrace === 'negative' ? -1 : 1;
  const Mn = signSense * MnProjected;

  // Deformación neta de tracción en el acero extremo (positiva en tracción, NSR-10 C.9.3.2)
  const et = dt > 0 ? materials.ecu * ((dt - cSafe) / cSafe) : -materials.ecu;
  const phiInfo = computePhiNSR10(et, ey, geometry.transverseType);

  const phiPnRaw = phiInfo.phi * Pn;
  const isCapped = phiPnRaw > limits.phiPnMax + 1e-7;
  const phiPn = isCapped ? limits.phiPnMax : phiPnRaw;
  const phiMn = phiInfo.phi * Mn;
  const phiMnx = phiInfo.phi * Mnx;
  const phiMny = phiInfo.phi * Mny;

  const point: InteractionPoint = {
    index: 0,
    c: cSafe,
    a,
    Cc,
    concreteCentroidDepth: comp.centroidDepthFromTop,
    Acomp: comp.Acomp,
    Pn,
    Mn,
    Mnx,
    Mny,
    et,
    zone: phiInfo.zone,
    phi: phiInfo.phi,
    phiPnRaw,
    phiPn,
    phiMn,
    phiMnx,
    phiMny,
    isCapped,
  };

  const trace: StepByStepTrace = {
    axis: axisForTrace,
    sense: senseForTrace,
    angleRad: alphaRad,
    Ag: limits.Ag,
    Ast: limits.Ast,
    rho: limits.Ag > 0 ? limits.Ast / limits.Ag : 0,
    beta1,
    ey,
    sectionDepth,
    yc,
    dt,
    c: cSafe,
    a,
    Acomp: comp.Acomp,
    concreteCentroidDepth: comp.centroidDepthFromTop,
    Cc,
    concreteLeverArm,
    concreteMoment,
    bars: barDetails,
    sumFsi,
    sumSteelMoment,
    Pn,
    Mn: MnProjected,
    P0: limits.P0,
    PnMax: limits.PnMax,
    phiPnMax: limits.phiPnMax,
    et,
    zone: phiInfo.zone,
    phiComp: phiInfo.phiComp,
    phi: phiInfo.phi,
    phiPnRaw,
    phiPn,
    phiMn: phiInfo.phi * MnProjected,
  };

  return { point, trace };
}

/**
 * Encuentra c > 0 tal que f(c) = target mediante bisección monótona de alta precisión.
 */
function solveNeutralAxisBisection(
  evalFn: (c: number) => number,
  target: number,
  cLowInitial: number,
  cHighInitial: number,
): number {
  let lo = cLowInitial;
  let hi = cHighInitial;
  let fLo = evalFn(lo) - target;
  let fHi = evalFn(hi) - target;

  // Expandir rango si es necesario
  let guard = 0;
  while (fLo > 0 && lo > 1e-4 && guard < 20) {
    lo *= 0.5;
    fLo = evalFn(lo) - target;
    guard++;
  }
  guard = 0;
  while (fHi < 0 && hi < 1e7 && guard < 25) {
    hi *= 2;
    fHi = evalFn(hi) - target;
    guard++;
  }

  for (let iter = 0; iter < 64; iter++) {
    const mid = 0.5 * (lo + hi);
    const fMid = evalFn(mid) - target;
    if (Math.abs(fMid) < 1e-9 || Math.abs(hi - lo) < 1e-8) {
      return mid;
    }
    if ((fLo <= 0 && fMid <= 0) || (fLo >= 0 && fMid >= 0)) {
      lo = mid;
      fLo = fMid;
    } else {
      hi = mid;
      fHi = fMid;
    }
  }
  return 0.5 * (lo + hi);
}

/**
 * Genera una rama completa (mínimo ~230 puntos refinados cerca de los puntos notables) y extrae
 * los 6 puntos notables con su traza paso a paso completa.
 */
function computeSingleBranch(
  axis: BendingAxis,
  sense: 'positive' | 'negative',
  geometry: SectionGeometry,
  materials: MaterialProps,
  bars: PlacedBar[],
  catalog: RebarSpec[],
): { branch: InteractionPoint[]; notables: NotablePointInfo[] } {
  // Ángulo hacia fibra extrema comprimida:
  // Mx positivo -> compresión arriba (+Y -> +pi/2); Mx negativo -> compresión abajo (-Y -> -pi/2)
  // My positivo -> compresión derecha (+X -> 0); My negativo -> compresión izquierda (-X -> pi)
  const alphaRad =
    axis === 'X'
      ? sense === 'positive'
        ? Math.PI / 2
        : -Math.PI / 2
      : sense === 'positive'
        ? 0
        : Math.PI;

  const dims = getEffectiveDims(geometry);
  const H = geometry.shape === 'circular' ? dims.D : axis === 'X' ? dims.h : dims.b;
  const limits = computeSectionAxialLimits(geometry, materials, bars, catalog);
  const ey = materials.fy / materials.Es;
  const beta1 = computeBeta1(materials.fc);

  // Obtener dt exacto
  const ux = Math.cos(alphaRad);
  const uy = Math.sin(alphaRad);
  const wMax = H / 2;
  let dt = H * 0.85;
  if (bars.length > 0) {
    dt = Math.max(...bars.map((b) => wMax - (b.x * ux + b.y * uy)));
  }

  // Profundidades exactas de eje neutro de los puntos notables
  const cBal = (materials.ecu / (materials.ecu + ey)) * dt;
  const c005 = (materials.ecu / (materials.ecu + 0.005)) * dt;
  const cFullBlock = H / beta1;

  const cPureBending = solveNeutralAxisBisection(
    (cVal) =>
      evaluateNeutralAxisState(cVal, alphaRad, geometry, materials, bars, catalog, axis, sense).point
        .Pn,
    0,
    Math.max(0.5, 0.01 * H),
    2 * H,
  );

  const cPnMax = solveNeutralAxisBisection(
    (cVal) =>
      evaluateNeutralAxisState(cVal, alphaRad, geometry, materials, bars, catalog, axis, sense).point
        .phiPnRaw,
    limits.phiPnMax,
    0.2 * H,
    12 * H,
  );

  // Construir malla de barrido c con al menos 225 valores finitos + P0 + Pt (total ~235 puntos)
  const cSet: Array<{ c: number; key?: NotablePointKey }> = [
    { c: cPnMax, key: 'Pn_max' },
    { c: cBal, key: 'balanced' },
    { c: c005, key: 'tension_control' },
    { c: cPureBending, key: 'pure_bending' },
    { c: cFullBlock },
  ];

  // Barrido logarítmico global desde 0.012*H hasta 14*H (160 puntos)
  const cMin = Math.max(1.0, 0.012 * H);
  const cMax = 14 * H;
  const nGlobal = 160;
  for (let i = 0; i <= nGlobal; i++) {
    const t = i / nGlobal;
    const cVal = cMin * Math.pow(cMax / cMin, t);
    cSet.push({ c: cVal });
  }

  // Refinamiento local denso alrededor de cada punto notable (+/- 12%)
  const anchors = [cPureBending, c005, cBal, cFullBlock, cPnMax];
  for (const anchor of anchors) {
    if (!Number.isFinite(anchor) || anchor <= 0) continue;
    for (let k = -7; k <= 7; k++) {
      if (k === 0) continue;
      const delta = (k / 7) * 0.14 * anchor;
      const candidate = anchor + delta;
      if (candidate > 0.5) {
        cSet.push({ c: candidate });
      }
    }
  }

  // Ordenar de mayor c (compresión pura arriba) a menor c (tracción abajo) y eliminar casi-duplicados
  cSet.sort((a, b) => b.c - a.c);
  const filtered: Array<{ c: number; key?: NotablePointKey }> = [];
  for (const item of cSet) {
    const prev = filtered[filtered.length - 1];
    if (!prev) {
      filtered.push(item);
      continue;
    }
    if (Math.abs(prev.c - item.c) < 1e-4) {
      if (item.key && !prev.key) {
        prev.key = item.key;
        prev.c = item.c;
      }
    } else {
      filtered.push(item);
    }
  }

  const branch: InteractionPoint[] = [];
  const notableMap = new Map<NotablePointKey, { point: InteractionPoint; trace: StepByStepTrace }>();

  // 1. Punto superior: Compresión pura P0 (c = +Infinity)
  const p0Eval = evaluateNeutralAxisState(
    Infinity,
    alphaRad,
    geometry,
    materials,
    bars,
    catalog,
    axis,
    sense,
  );
  p0Eval.point.index = 0;
  branch.push(p0Eval.point);
  notableMap.set('P0', p0Eval);

  // 2. Todos los puntos finitos ordenados de mayor c a menor c
  for (const entry of filtered) {
    const ev = evaluateNeutralAxisState(
      entry.c,
      alphaRad,
      geometry,
      materials,
      bars,
      catalog,
      axis,
      sense,
    );
    if (entry.key) {
      ev.point.notableKey = entry.key;
      notableMap.set(entry.key, ev);
    }
    ev.point.index = branch.length;
    branch.push(ev.point);
  }

  // 3. Punto inferior: Tracción pura Pt (c = -Infinity)
  const ptEval = evaluateNeutralAxisState(
    -Infinity,
    alphaRad,
    geometry,
    materials,
    bars,
    catalog,
    axis,
    sense,
  );
  ptEval.point.index = branch.length;
  branch.push(ptEval.point);
  notableMap.set('pure_tension', ptEval);

  const notableSpecs: Array<{
    key: NotablePointKey;
    label: string;
    shortLabel: string;
    description: string;
    clause: string;
  }> = [
    {
      key: 'P0',
      label: 'Compresión axial pura (P₀)',
      shortLabel: 'P₀',
      description: 'Deformación uniforme ε = 0.003 en toda la sección sin excentricidad (c → ∞).',
      clause: 'NSR-10 C.10.3.6',
    },
    {
      key: 'Pn_max',
      label: 'Resistencia axial máxima de diseño (φPn,máx)',
      shortLabel: 'φPn,máx',
      description: `Límite superior por excentricidad mínima accidental (${geometry.transverseType === 'spiral' ? '0.85' : '0.80'}·φ·P₀).`,
      clause: geometry.transverseType === 'spiral' ? 'NSR-10 C.10.3.6.1' : 'NSR-10 C.10.3.6.2',
    },
    {
      key: 'balanced',
      label: 'Falla balanceada (εt = εy)',
      shortLabel: 'Balanceado',
      description:
        'Aplastamiento del concreto (εcu = 0.003) simultáneo con inicio de fluencia del acero extremo en tracción.',
      clause: 'NSR-10 C.10.3.2 / C.10.3.3',
    },
    {
      key: 'tension_control',
      label: 'Límite de control por tracción (εt = 0.005)',
      shortLabel: 'εt = 0.005',
      description: 'Inicio de secciones controladas por tracción donde el factor φ alcanza 0.90.',
      clause: 'NSR-10 C.10.3.4 / C.9.3.2.1',
    },
    {
      key: 'pure_bending',
      label: 'Flexión pura (Pn = 0)',
      shortLabel: 'Pn = 0',
      description: 'Equilibrio interno sin carga axial externa (comportamiento tipo viga).',
      clause: 'NSR-10 C.10.2',
    },
    {
      key: 'pure_tension',
      label: 'Tracción axial pura (Pt)',
      shortLabel: 'Pt',
      description: 'Fluencia en tracción de todas las barras longitudinales; concreto fisurado.',
      clause: 'NSR-10 C.9.3.2.1',
    },
  ];

  const notables: NotablePointInfo[] = [];
  for (const spec of notableSpecs) {
    const found = notableMap.get(spec.key);
    if (found) {
      notables.push({
        key: spec.key,
        label: spec.label,
        shortLabel: spec.shortLabel,
        description: spec.description,
        clause: spec.clause,
        point: found.point,
        stepTrace: found.trace,
      });
    }
  }

  return { branch, notables };
}

/**
 * Calcula el diagrama de interacción uniaxial completo (ramas +M y -M) alrededor del eje X o Y.
 */
export function computeUniaxialDiagram(
  axis: BendingAxis,
  geometry: SectionGeometry,
  materials: MaterialProps,
  bars: PlacedBar[],
  catalog: RebarSpec[] = DEFAULT_REBAR_CATALOG,
): UniaxialDiagramResult {
  const limits = computeSectionAxialLimits(geometry, materials, bars, catalog);
  const pos = computeSingleBranch(axis, 'positive', geometry, materials, bars, catalog);
  const neg = computeSingleBranch(axis, 'negative', geometry, materials, bars, catalog);

  return {
    axis,
    positiveBranch: pos.branch,
    negativeBranch: neg.branch,
    notablePositive: pos.notables,
    notableNegative: neg.notables,
    P0: limits.P0,
    Pt: limits.Pt,
    PnMax: limits.PnMax,
    phiPnMax: limits.phiPnMax,
    plasticCentroid: limits.plasticCentroid,
  };
}

/**
 * Construye el polígono cerrado de diseño (phi*Mn, phi*Pn) truncado en phi*Pn,max
 * para verificación radial exacta de combinaciones de carga.
 */
export function buildClosedDesignPolygon(diagram: UniaxialDiagramResult): Array<{ M: number; P: number }> {
  const poly: Array<{ M: number; P: number }> = [];

  // Rama positiva: sólo incluir el tramo desde la meseta (0, phiPnMax) bajando hasta Pt
  poly.push({ M: 0, P: diagram.phiPnMax });
  for (const pt of diagram.positiveBranch) {
    if (!pt.isCapped || pt.notableKey === 'Pn_max') {
      poly.push({ M: pt.phiMn, P: pt.phiPn });
    }
  }
  // Rama negativa invertida: desde Pt subiendo hasta la meseta (0, phiPnMax)
  for (let i = diagram.negativeBranch.length - 1; i >= 0; i--) {
    const pt = diagram.negativeBranch[i]!;
    if (!pt.isCapped || pt.notableKey === 'Pn_max') {
      poly.push({ M: pt.phiMn, P: pt.phiPn });
    }
  }
  poly.push({ M: 0, P: diagram.phiPnMax });
  return poly;
}

/**
 * Calcula la relación Demanda/Capacidad (D/C) por el método radial desde el origen (0,0)
 * hacia (Mu, Pu) sobre el polígono cerrado de diseño.
 */
export function computeRadialDCRatio2D(
  Mu: number,
  Pu: number,
  designPoly: Array<{ M: number; P: number }>,
): { dcRatio: number; capMu: number; capPu: number } {
  const demandNorm = Math.hypot(Mu, Pu);
  if (demandNorm < 1e-9) {
    return { dcRatio: 0, capMu: 0, capPu: 0 };
  }

  let bestT = 0;
  for (let i = 0; i < designPoly.length - 1; i++) {
    const A = designPoly[i]!;
    const B = designPoly[i + 1]!;
    const dM = B.M - A.M;
    const dP = B.P - A.P;

    // Intersección del rayo t*(Mu, Pu) con segmento A + u*(B - A), t > 0, u in [0, 1]
    // t*Mu - u*dM = A.M
    // t*Pu - u*dP = A.P
    const det = -Mu * dP + Pu * dM;
    if (Math.abs(det) < 1e-12) continue;

    const t = (-A.M * dP + A.P * dM) / det;
    const u = (Mu * A.P - Pu * A.M) / det;

    if (t > 0 && u >= -1e-7 && u <= 1 + 1e-7) {
      if (t > bestT) bestT = t;
    }
  }

  if (bestT <= 1e-9) {
    return { dcRatio: 9.99, capMu: 0, capPu: 0 };
  }

  return {
    dcRatio: 1 / bestT,
    capMu: bestT * Mu,
    capPu: bestT * Pu,
  };
}

/**
 * Obtiene la resistencia axial uniaxial de diseño phi*Pn0 a una excentricidad dada e = Mu / Pu,
 * o interpola el momento resistente phi*Mn0 a un nivel axial Pu dado (para el método de Bresler).
 */
function interpolateMomentAtAxial(
  Pu: number,
  sense: 'positive' | 'negative',
  diagram: UniaxialDiagramResult,
): number {
  const branch = sense === 'positive' ? diagram.positiveBranch : diagram.negativeBranch;
  // Filtrar/ordenar por phiPnRaw o phiPn
  if (Pu > diagram.phiPnMax) return 0;
  if (Pu <= diagram.Pt * 0.9) return 0;

  let maxAbsM = 0;
  for (let i = 0; i < branch.length - 1; i++) {
    const p1 = branch[i]!;
    const p2 = branch[i + 1]!;
    const y1 = p1.phiPn;
    const y2 = p2.phiPn;
    if ((Pu <= y1 + 1e-6 && Pu >= y2 - 1e-6) || (Pu >= y1 - 1e-6 && Pu <= y2 + 1e-6)) {
      const t = Math.abs(y1 - y2) < 1e-9 ? 0.5 : (Pu - y2) / (y1 - y2);
      const tClamped = Math.max(0, Math.min(1, t));
      const m = Math.abs(p2.phiMn + tClamped * (p1.phiMn - p2.phiMn));
      if (m > maxAbsM) maxAbsM = m;
    }
  }
  return maxAbsM;
}

/**
 * Genera la malla 3D completa de la superficie de interacción biaxial variando el ángulo
 * del eje neutro de 0° a 360° (36 meridianos × 42 paralelos).
 */
export function computeBiaxialSurface(
  geometry: SectionGeometry,
  materials: MaterialProps,
  bars: PlacedBar[],
  catalog: RebarSpec[] = DEFAULT_REBAR_CATALOG,
  numAngles = 36,
  numFiniteLevels = 40,
): BiaxialSurfaceMesh {
  const limits = computeSectionAxialLimits(geometry, materials, bars, catalog);
  const dims = getEffectiveDims(geometry);
  const Href = geometry.shape === 'circular' ? dims.D : Math.max(dims.b, dims.h);

  const cLevels: number[] = [Infinity];
  const cMin = Math.max(2, 0.025 * Href);
  const cMax = 6.5 * Href;
  for (let j = 0; j < numFiniteLevels; j++) {
    const t = j / (numFiniteLevels - 1);
    // De mayor c (arriba) a menor c (abajo)
    const cVal = cMax * Math.pow(cMin / cMax, t);
    cLevels.push(cVal);
  }
  cLevels.push(-Infinity);

  const nominalGrid: BiaxialSurfaceMesh['nominalGrid'] = [];
  const designGrid: BiaxialSurfaceMesh['designGrid'] = [];

  for (let i = 0; i < numAngles; i++) {
    const alpha = (2 * Math.PI * i) / numAngles;
    const nomRow: Array<{ Pn: number; Mnx: number; Mny: number; phi: number }> = [];
    const desRow: Array<{ phiPn: number; phiMnx: number; phiMny: number; zone: StrainZone }> = [];

    for (const cVal of cLevels) {
      const { point } = evaluateNeutralAxisState(cVal, alpha, geometry, materials, bars, catalog);
      nomRow.push({
        Pn: point.Pn,
        Mnx: point.Mnx,
        Mny: point.Mny,
        phi: point.phi,
      });
      desRow.push({
        phiPn: point.phiPn,
        phiMnx: point.phiMnx,
        phiMny: point.phiMny,
        zone: point.zone,
      });
    }
    nominalGrid.push(nomRow);
    designGrid.push(desRow);
  }

  return {
    numAngles,
    numLevels: cLevels.length,
    nominalGrid,
    designGrid,
    P0: limits.P0,
    Pt: limits.Pt,
    phiPnMax: limits.phiPnMax,
  };
}

/**
 * Evalúa la relación Demanda/Capacidad biaxial 3D exacta buscando el ángulo del eje neutro
 * cuyo plano de momento resistente coincide con atan2(Mux, Muy) e intersectando el rayo 3D (Muy, Mux, Pu).
 */
function computeExactBiaxialDCRatio(
  Pu: number,
  Mux: number,
  Muy: number,
  geometry: SectionGeometry,
  materials: MaterialProps,
  bars: PlacedBar[],
  catalog: RebarSpec[],
  phiPnMax: number,
  Pt: number,
): number {
  const mDemand = Math.hypot(Mux, Muy);
  const totalNorm = Math.hypot(Pu, mDemand);
  if (totalNorm < 1e-9) return 0;

  // Caso puramente axial sin momentos
  if (mDemand < 1e-6) {
    if (Pu >= 0) return Pu / Math.max(1e-6, phiPnMax);
    return Math.abs(Pu) / Math.max(1e-6, Math.abs(Pt * 0.9));
  }

  // En nuestra convención: Mnx > 0 corresponde a compresión en +Y (alpha = pi/2),
  // Mny > 0 corresponde a compresión en +X (alpha = 0).
  // Por tanto el vector momento (Mny, Mnx) está aproximadamente alineado con (cos(alpha), sin(alpha)).
  const targetAngle = Math.atan2(Mux, Muy);

  // Refinar alpha para alinear el plano de flexión resultante con (Muy, Mux)
  const dims = getEffectiveDims(geometry);
  const Href = geometry.shape === 'circular' ? dims.D : 0.5 * (dims.b + dims.h);
  let alpha = targetAngle;

  if (geometry.shape !== 'circular') {
    // 6 pasos de punto fijo para compensar la diferencia entre ángulo del eje neutro y ángulo del vector momento
    const cProbe = 0.55 * Href;
    for (let iter = 0; iter < 6; iter++) {
      const { point } = evaluateNeutralAxisState(cProbe, alpha, geometry, materials, bars, catalog);
      if (Math.hypot(point.Mnx, point.Mny) < 1e-6) break;
      const outAngle = Math.atan2(point.phiMnx, point.phiMny);
      let diff = targetAngle - outAngle;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      alpha += 0.65 * diff;
    }
  }

  // Construir curva 2D proyectada en el semiplano de carga (M_proj, phiPn)
  const dirY = Muy / mDemand;
  const dirX = Mux / mDemand;

  const poly: Array<{ M: number; P: number }> = [{ M: 0, P: phiPnMax }];
  const nSteps = 90;
  const cMin = Math.max(1.5, 0.015 * Href);
  const cMax = 10 * Href;

  for (let k = 0; k <= nSteps; k++) {
    const t = k / nSteps;
    const cVal = cMax * Math.pow(cMin / cMax, t);
    const { point } = evaluateNeutralAxisState(cVal, alpha, geometry, materials, bars, catalog);
    const mProj = Math.max(0, point.phiMny * dirY + point.phiMnx * dirX);
    poly.push({ M: mProj, P: point.phiPn });
  }
  poly.push({ M: 0, P: 0.9 * Pt });
  poly.push({ M: -1e-3, P: 0.9 * Pt });
  poly.push({ M: -1e-3, P: phiPnMax });
  poly.push({ M: 0, P: phiPnMax });

  const { dcRatio } = computeRadialDCRatio2D(mDemand, Pu, poly);
  return dcRatio;
}

/**
 * Verifica todas las combinaciones de carga mayoradas (Pu, Mux, Muy) tanto por superficie biaxial exacta
 * como por la ecuación de carga recíproca / contorno de Bresler (NSR-10 CR.10.3.6).
 */
export function evaluateLoadCombinations(
  loads: LoadCombination[],
  diagramX: UniaxialDiagramResult,
  diagramY: UniaxialDiagramResult,
  geometry: SectionGeometry,
  materials: MaterialProps,
  bars: PlacedBar[],
  catalog: RebarSpec[] = DEFAULT_REBAR_CATALOG,
): LoadCheckResult[] {
  const polyX = buildClosedDesignPolygon(diagramX);
  const polyY = buildClosedDesignPolygon(diagramY);
  const limits = computeSectionAxialLimits(geometry, materials, bars, catalog);
  const phiP0 = limits.phiComp * limits.P0;

  return loads.map((ld) => {
    const radX = computeRadialDCRatio2D(ld.Mux, ld.Pu, polyX);
    const radY = computeRadialDCRatio2D(ld.Muy, ld.Pu, polyY);
    const dcExact = computeExactBiaxialDCRatio(
      ld.Pu,
      ld.Mux,
      ld.Muy,
      geometry,
      materials,
      bars,
      catalog,
      limits.phiPnMax,
      limits.Pt,
    );

    // Método de Bresler (comparación normativa):
    // 1) Si Pu >= 0.10 * phi*P0 -> Carga recíproca: 1/(phi*Pni) = 1/(phi*Pnx0) + 1/(phi*Pny0) - 1/(phi*P0)
    //    donde phi*Pnx0 es la resistencia axial bajo la misma excentricidad ey = Mux/Pu (tomada del rayo uniaxial X)
    // 2) Si Pu < 0.10 * phi*P0 -> Contorno de momentos de Bresler: (|Mux|/phiMnx0)^alpha + (|Muy|/phiMny0)^alpha
    let dcRatioBresler = dcExact;
    let phiPnBresler = limits.phiPnMax;

    if (ld.Pu >= 0.10 * phiP0 && Math.abs(ld.Mux) > 1e-6 && Math.abs(ld.Muy) > 1e-6) {
      // Capacidad axial uniaxial sin truncar a la misma excentricidad e = M / P
      const phiPnx0 = radX.capPu > 1e-6 ? radX.capPu : limits.phiPnMax;
      const phiPny0 = radY.capPu > 1e-6 ? radY.capPu : limits.phiPnMax;
      const invPni = 1 / phiPnx0 + 1 / phiPny0 - 1 / phiP0;
      if (invPni > 1e-9) {
        phiPnBresler = Math.min(limits.phiPnMax, 1 / invPni);
        dcRatioBresler = ld.Pu / Math.max(1e-6, phiPnBresler);
      }
    } else if (Math.abs(ld.Mux) <= 1e-6) {
      dcRatioBresler = radY.dcRatio;
      phiPnBresler = radY.capPu;
    } else if (Math.abs(ld.Muy) <= 1e-6) {
      dcRatioBresler = radX.dcRatio;
      phiPnBresler = radX.capPu;
    } else {
      // Contorno de momentos a nivel axial constante Pu
      const phiMnx0 = interpolateMomentAtAxial(ld.Pu, ld.Mux >= 0 ? 'positive' : 'negative', diagramX);
      const phiMny0 = interpolateMomentAtAxial(ld.Pu, ld.Muy >= 0 ? 'positive' : 'negative', diagramY);
      const expB = geometry.shape === 'circular' ? 2.0 : 1.5;
      if (phiMnx0 > 1e-6 && phiMny0 > 1e-6) {
        const contour =
          Math.pow(Math.abs(ld.Mux) / phiMnx0, expB) + Math.pow(Math.abs(ld.Muy) / phiMny0, expB);
        dcRatioBresler = Math.pow(contour, 1 / expB);
      } else {
        dcRatioBresler = Math.max(radX.dcRatio, radY.dcRatio, dcExact);
      }
      phiPnBresler = ld.Pu;
    }

    return {
      loadId: ld.id,
      name: ld.name,
      Pu: ld.Pu,
      Mux: ld.Mux,
      Muy: ld.Muy,
      dcRatioX: radX.dcRatio,
      capPuX: radX.capPu,
      capMuX: radX.capMu,
      dcRatioY: radY.dcRatio,
      capPuY: radY.capPu,
      capMuY: radY.capMu,
      dcRatioBiaxialExact: dcExact,
      dcRatioBresler,
      phiPnBresler,
      passesUniaxialX: radX.dcRatio <= 1.0001,
      passesUniaxialY: radY.dcRatio <= 1.0001,
      passesBiaxial: dcExact <= 1.0001,
    };
  });
}

/**
 * Función principal desacoplada que ejecuta el análisis completo de la columna (para Web Worker y pruebas).
 */
export function runFullColumnAnalysis(
  geometry: SectionGeometry,
  materials: MaterialProps,
  bars: PlacedBar[],
  loads: LoadCombination[],
  catalog: RebarSpec[] = DEFAULT_REBAR_CATALOG,
): FullAnalysisOutput {
  const t0 = performance.now();
  const detailing = computeTransverseDetailing(geometry, bars, catalog);
  const validations = validateColumnNSR10(geometry, materials, bars, detailing, catalog);
  const diagramX = computeUniaxialDiagram('X', geometry, materials, bars, catalog);
  const diagramY = computeUniaxialDiagram('Y', geometry, materials, bars, catalog);
  const biaxialSurface = computeBiaxialSurface(geometry, materials, bars, catalog, 36, 38);
  const loadChecks = evaluateLoadCombinations(
    loads,
    diagramX,
    diagramY,
    geometry,
    materials,
    bars,
    catalog,
  );
  const computeTimeMs = performance.now() - t0;

  return {
    diagramX,
    diagramY,
    biaxialSurface,
    validations,
    detailing,
    loadChecks,
    rebarCatalog: catalog,
    computeTimeMs,
  };
}
