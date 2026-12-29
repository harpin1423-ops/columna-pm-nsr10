import { DEFAULT_REBAR_CATALOG, getBarById, type RebarSpec } from '../data/nsr10Bars';
import type {
  CrosstiePath,
  PlacedBar,
  RebarPresetConfig,
  SectionGeometry,
  TransverseDetailing,
} from './types';

export interface EffectiveDims {
  b: number;
  h: number;
  D: number;
  Ag: number;
  Ach: number;
}

export function getEffectiveDims(geometry: SectionGeometry): EffectiveDims {
  if (geometry.shape === 'circular') {
    const D = Math.max(100, geometry.D);
    const Ag = (Math.PI * D * D) / 4;
    const Dc = Math.max(0, D - 2 * geometry.cc);
    const Ach = (Math.PI * Dc * Dc) / 4;
    return { b: D, h: D, D, Ag, Ach };
  }
  const b = Math.max(100, geometry.b);
  const h = geometry.shape === 'square' ? b : Math.max(100, geometry.h);
  const Ag = b * h;
  const bc = Math.max(0, b - 2 * geometry.cc);
  const hc = Math.max(0, h - 2 * geometry.cc);
  const Ach = bc * hc;
  return { b, h, D: Math.hypot(b, h), Ag, Ach };
}

/**
 * Diámetro equivalente de una barra individual o paquete de 2, 3 o 4 barras (NSR-10 C.7.6.6.5).
 */
export function getEquivalentBarDiameter(db: number, bundleCount: 1 | 2 | 3 | 4 = 1): number {
  return bundleCount === 1 ? db : db * Math.sqrt(bundleCount);
}

/**
 * Genera configuraciones preestablecidas de refuerzo longitudinal (Modo A).
 * Posición del centroide de cada barra desde la cara exterior: cc + db_estribo + db_eq / 2.
 */
export function generatePresetBars(
  geometry: SectionGeometry,
  preset: RebarPresetConfig,
  catalog: RebarSpec[] = DEFAULT_REBAR_CATALOG,
): PlacedBar[] {
  const dims = getEffectiveDims(geometry);
  const tieSpec = getBarById(geometry.tieBarId, catalog);
  const dbTie = tieSpec.db;
  const bundle = preset.bundleCount ?? 1;
  const bars: PlacedBar[] = [];
  let seq = 1;

  const pushBar = (x: number, y: number, barId: string) => {
    bars.push({
      id: `B${seq++}`,
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      barId,
      bundleCount: bundle,
    });
  };

  if (geometry.shape === 'circular' || preset.kind === 'circular') {
    const mainSpec = getBarById(preset.cornerBarId, catalog);
    const dbEq = getEquivalentBarDiameter(mainSpec.db, bundle);
    const minCount = geometry.transverseType === 'spiral' ? 6 : 4;
    const count = Math.max(minCount, Math.round(preset.circularCount));
    const R = Math.max(10, dims.D / 2 - geometry.cc - dbTie - dbEq / 2);
    const startRad = (preset.startAngleDeg * Math.PI) / 180;
    for (let i = 0; i < count; i++) {
      const theta = startRad + (2 * Math.PI * i) / count;
      pushBar(R * Math.cos(theta), R * Math.sin(theta), mainSpec.id);
    }
    return bars;
  }

  const cornerSpec = getBarById(preset.cornerBarId, catalog);
  const faceSpec = getBarById(preset.faceBarId, catalog);
  const dbCornerEq = getEquivalentBarDiameter(cornerSpec.db, bundle);
  const dbFaceEq = getEquivalentBarDiameter(faceSpec.db, bundle);

  const xCorner = Math.max(10, dims.b / 2 - (geometry.cc + dbTie + dbCornerEq / 2));
  const yCorner = Math.max(10, dims.h / 2 - (geometry.cc + dbTie + dbCornerEq / 2));
  const xFace = Math.max(10, dims.b / 2 - (geometry.cc + dbTie + dbFaceEq / 2));
  const yFace = Math.max(10, dims.h / 2 - (geometry.cc + dbTie + dbFaceEq / 2));

  if (preset.kind === 'corners') {
    pushBar(-xCorner, yCorner, cornerSpec.id);
    pushBar(xCorner, yCorner, cornerSpec.id);
    pushBar(xCorner, -yCorner, cornerSpec.id);
    pushBar(-xCorner, -yCorner, cornerSpec.id);
    return bars;
  }

  if (preset.kind === 'two-faces-x') {
    const nx = Math.max(2, Math.round(preset.nx));
    for (let i = 0; i < nx; i++) {
      const t = nx === 1 ? 0 : i / (nx - 1);
      const isEnd = i === 0 || i === nx - 1;
      const x = -xCorner + t * (2 * xCorner);
      const y = isEnd ? yCorner : yFace;
      pushBar(x, y, isEnd ? cornerSpec.id : faceSpec.id);
    }
    for (let i = 0; i < nx; i++) {
      const t = nx === 1 ? 0 : i / (nx - 1);
      const isEnd = i === 0 || i === nx - 1;
      const x = -xCorner + t * (2 * xCorner);
      const y = isEnd ? -yCorner : -yFace;
      pushBar(x, y, isEnd ? cornerSpec.id : faceSpec.id);
    }
    return bars;
  }

  if (preset.kind === 'two-faces-y') {
    const ny = Math.max(2, Math.round(preset.ny));
    for (let j = 0; j < ny; j++) {
      const t = ny === 1 ? 0 : j / (ny - 1);
      const isEnd = j === 0 || j === ny - 1;
      const y = yCorner - t * (2 * yCorner);
      const x = isEnd ? -xCorner : -xFace;
      pushBar(x, y, isEnd ? cornerSpec.id : faceSpec.id);
    }
    for (let j = 0; j < ny; j++) {
      const t = ny === 1 ? 0 : j / (ny - 1);
      const isEnd = j === 0 || j === ny - 1;
      const y = yCorner - t * (2 * yCorner);
      const x = isEnd ? xCorner : xFace;
      pushBar(x, y, isEnd ? cornerSpec.id : faceSpec.id);
    }
    return bars;
  }

  if (preset.kind === 'asymmetric') {
    const topSpec = getBarById(preset.topBarId, catalog);
    const botSpec = getBarById(preset.bottomBarId, catalog);
    const sideSpec = getBarById(preset.sideBarId, catalog);

    const dbTop = getEquivalentBarDiameter(topSpec.db, bundle);
    const dbBot = getEquivalentBarDiameter(botSpec.db, bundle);
    const dbSide = getEquivalentBarDiameter(sideSpec.db, bundle);

    const xTop = Math.max(10, dims.b / 2 - (geometry.cc + dbTie + dbTop / 2));
    const yTop = Math.max(10, dims.h / 2 - (geometry.cc + dbTie + dbTop / 2));
    const xBot = Math.max(10, dims.b / 2 - (geometry.cc + dbTie + dbBot / 2));
    const yBot = Math.max(10, dims.h / 2 - (geometry.cc + dbTie + dbBot / 2));
    const xSide = Math.max(10, dims.b / 2 - (geometry.cc + dbTie + dbSide / 2));

    const nTop = Math.max(2, Math.round(preset.topCount));
    for (let i = 0; i < nTop; i++) {
      const x = -xTop + (i / (nTop - 1)) * (2 * xTop);
      pushBar(x, yTop, topSpec.id);
    }
    const nSide = Math.max(0, Math.round(preset.sideEachCount));
    for (let j = 1; j <= nSide; j++) {
      const y = yTop - (j / (nSide + 1)) * (yTop + yBot);
      pushBar(-xSide, y, sideSpec.id);
      pushBar(xSide, y, sideSpec.id);
    }
    const nBot = Math.max(2, Math.round(preset.bottomCount));
    for (let i = 0; i < nBot; i++) {
      const x = -xBot + (i / (nBot - 1)) * (2 * xBot);
      pushBar(x, -yBot, botSpec.id);
    }
    return bars;
  }

  // Default: 'perimeter'
  const nx = Math.max(2, Math.round(preset.nx));
  const ny = Math.max(2, Math.round(preset.ny));

  // Top face (left to right)
  for (let i = 0; i < nx; i++) {
    const isCorner = i === 0 || i === nx - 1;
    const x = -xCorner + (i / (nx - 1)) * (2 * xCorner);
    const y = isCorner ? yCorner : yFace;
    pushBar(x, y, isCorner ? cornerSpec.id : faceSpec.id);
  }
  // Intermediate vertical faces (top to bottom excluding corners)
  for (let j = 1; j < ny - 1; j++) {
    const y = yCorner - (j / (ny - 1)) * (2 * yCorner);
    pushBar(-xFace, y, faceSpec.id);
    pushBar(xFace, y, faceSpec.id);
  }
  // Bottom face (left to right)
  for (let i = 0; i < nx; i++) {
    const isCorner = i === 0 || i === nx - 1;
    const x = -xCorner + (i / (nx - 1)) * (2 * xCorner);
    const y = isCorner ? -yCorner : -yFace;
    pushBar(x, y, isCorner ? cornerSpec.id : faceSpec.id);
  }

  return bars;
}

/**
 * Generación automática de estribo perimetral y ganchos suplementarios según NSR-10 C.7.10.5.3:
 * - Toda barra de esquina y barras alternadas soportadas lateralmente si la distancia libre
 *   entre una barra no arriostrada y la barra arriostrada vecina supera 150 mm.
 */
export function computeTransverseDetailing(
  geometry: SectionGeometry,
  bars: PlacedBar[],
  catalog: RebarSpec[] = DEFAULT_REBAR_CATALOG,
): TransverseDetailing {
  const dims = getEffectiveDims(geometry);
  const tieSpec = getBarById(geometry.tieBarId, catalog);
  const dbTie = tieSpec.db;
  const bendRadius = Math.max(2 * dbTie, 19);

  if (geometry.shape === 'circular') {
    const outerRadius = Math.max(20, dims.D / 2 - geometry.cc);
    return {
      outerWidth: 2 * outerRadius,
      outerHeight: 2 * outerRadius,
      outerRadius,
      bendRadius,
      dbTie,
      areaTie: tieSpec.area,
      crossties: [],
      bracedBarIds: bars.map((b) => b.id),
      legsX: 2,
      legsY: 2,
    };
  }

  const outerWidth = Math.max(40, dims.b - 2 * geometry.cc);
  const outerHeight = Math.max(40, dims.h - 2 * geometry.cc);
  const halfInnerW = outerWidth / 2 - dbTie;
  const halfInnerH = outerHeight / 2 - dbTie;

  const bracedSet = new Set<string>();
  const crossties: CrosstiePath[] = [];

  const getBarDbEq = (bar: PlacedBar) => {
    const spec = getBarById(bar.barId, catalog);
    return getEquivalentBarDiameter(spec.db, bar.bundleCount);
  };

  // Identificar barras cerca de las 4 esquinas del núcleo
  const cornerTargets = [
    { x: -halfInnerW, y: halfInnerH },
    { x: halfInnerW, y: halfInnerH },
    { x: halfInnerW, y: -halfInnerH },
    { x: -halfInnerW, y: -halfInnerH },
  ];

  for (const target of cornerTargets) {
    let bestBar: PlacedBar | null = null;
    let bestDist = Infinity;
    for (const bar of bars) {
      const dist = Math.hypot(bar.x - target.x, bar.y - target.y);
      const tol = getBarDbEq(bar) * 1.6 + 15;
      if (dist < tol && dist < bestDist) {
        bestDist = dist;
        bestBar = bar;
      }
    }
    if (bestBar) {
      bracedSet.add(bestBar.id);
    }
  }

  // Analizar caras superior e inferior para generar ramas verticales (dirección Y)
  const topBars = bars
    .filter((b) => Math.abs(b.y - (halfInnerH - getBarDbEq(b) / 2)) < getBarDbEq(b) + 16)
    .sort((a, b) => a.x - b.x);
  const botBars = bars
    .filter((b) => Math.abs(b.y + (halfInnerH - getBarDbEq(b) / 2)) < getBarDbEq(b) + 16)
    .sort((a, b) => a.x - b.x);

  const checkFaceAndAddCrossties = (
    faceBars: PlacedBar[],
    oppositeBars: PlacedBar[],
    direction: 'vertical' | 'horizontal',
    usedCoords: number[],
  ) => {
    if (faceBars.length <= 2) return;

    // Determinar cuáles índices requieren arriostramiento según C.7.10.5.3 (>150 mm libres)
    // o según C.21.6.4.2 (DES: hx <= 350 mm y barras alternadas cuando dist libre > 150 mm)
    let lastBracedIdx = 0;
    bracedSet.add(faceBars[0]!.id);
    bracedSet.add(faceBars[faceBars.length - 1]!.id);

    for (let i = 1; i < faceBars.length - 1; i++) {
      const curr = faceBars[i]!;
      const prevBraced = faceBars[lastBracedIdx]!;
      const coordCurr = direction === 'vertical' ? curr.x : curr.y;
      const coordPrev = direction === 'vertical' ? prevBraced.x : prevBraced.y;
      const clearDistPrev =
        Math.abs(coordCurr - coordPrev) - (getBarDbEq(curr) + getBarDbEq(prevBraced)) / 2;

      // Buscar la siguiente barra ya arriostrada hacia adelante
      let nextBraced = faceBars[faceBars.length - 1]!;
      for (let k = i + 1; k < faceBars.length; k++) {
        if (bracedSet.has(faceBars[k]!.id)) {
          nextBraced = faceBars[k]!;
          break;
        }
      }
      const coordNext = direction === 'vertical' ? nextBraced.x : nextBraced.y;
      const clearDistNext =
        Math.abs(coordNext - coordCurr) - (getBarDbEq(nextBraced) + getBarDbEq(curr)) / 2;

      // Si esta barra está a más de 150 mm libres de AMBOS lados arriostrados, o si la siguiente
      // barra quedaría a más de 150 mm libres si no arriostramos ésta:
      const nextBar = faceBars[i + 1]!;
      const coordNextAdj = direction === 'vertical' ? nextBar.x : nextBar.y;
      const clearIfSkip =
        Math.abs(coordNextAdj - coordPrev) - (getBarDbEq(nextBar) + getBarDbEq(prevBraced)) / 2;

      const needsBrace =
        (clearDistPrev > 150 && clearDistNext > 150) ||
        (i + 1 < faceBars.length - 1 && clearIfSkip > 150 && (i - lastBracedIdx >= 2 || clearDistPrev > 150));

      if (needsBrace) {
        bracedSet.add(curr.id);
        lastBracedIdx = i;

        const alreadyHasTie = usedCoords.some((c) => Math.abs(c - coordCurr) < 12);
        if (!alreadyHasTie) {
          usedCoords.push(coordCurr);
          // Buscar barra opuesta cercana para conectar el gancho suplementario
          let oppMatch: PlacedBar | null = null;
          let oppBest = 30;
          for (const ob of oppositeBars) {
            const cOpp = direction === 'vertical' ? ob.x : ob.y;
            if (Math.abs(cOpp - coordCurr) < oppBest) {
              oppBest = Math.abs(cOpp - coordCurr);
              oppMatch = ob;
            }
          }
          if (oppMatch) bracedSet.add(oppMatch.id);

          if (direction === 'vertical') {
            const x2 = oppMatch ? oppMatch.x : curr.x;
            crossties.push({
              x1: curr.x,
              y1: outerHeight / 2 - dbTie / 2,
              x2,
              y2: -(outerHeight / 2 - dbTie / 2),
              hook1Deg: 135,
              hook2Deg: geometry.seismicCategory === 'DES' ? 135 : 90,
            });
          } else {
            const y2 = oppMatch ? oppMatch.y : curr.y;
            crossties.push({
              x1: -(outerWidth / 2 - dbTie / 2),
              y1: curr.y,
              x2: outerWidth / 2 - dbTie / 2,
              y2,
              hook1Deg: 135,
              hook2Deg: geometry.seismicCategory === 'DES' ? 135 : 90,
            });
          }
        }
      }
    }
  };

  const usedX: number[] = [];
  checkFaceAndAddCrossties(topBars, botBars, 'vertical', usedX);
  checkFaceAndAddCrossties(botBars, topBars, 'vertical', usedX);

  const leftBars = bars
    .filter((b) => Math.abs(b.x + (halfInnerW - getBarDbEq(b) / 2)) < getBarDbEq(b) + 16)
    .sort((a, b) => a.y - b.y);
  const rightBars = bars
    .filter((b) => Math.abs(b.x - (halfInnerW - getBarDbEq(b) / 2)) < getBarDbEq(b) + 16)
    .sort((a, b) => a.y - b.y);

  const usedY: number[] = [];
  checkFaceAndAddCrossties(leftBars, rightBars, 'horizontal', usedY);
  checkFaceAndAddCrossties(rightBars, leftBars, 'horizontal', usedY);

  return {
    outerWidth,
    outerHeight,
    outerRadius: Math.hypot(outerWidth, outerHeight) / 2,
    bendRadius,
    dbTie,
    areaTie: tieSpec.area,
    crossties,
    bracedBarIds: Array.from(bracedSet),
    legsX: 2 + usedY.length,
    legsY: 2 + usedX.length,
  };
}

/**
 * Restringe las coordenadas (x, y) de una barra para que quede estrictamente dentro del núcleo confinado.
 */
export function clampBarToCore(
  x: number,
  y: number,
  barId: string,
  bundleCount: 1 | 2 | 3 | 4,
  geometry: SectionGeometry,
  catalog: RebarSpec[] = DEFAULT_REBAR_CATALOG,
): { x: number; y: number } {
  const dims = getEffectiveDims(geometry);
  const tieSpec = getBarById(geometry.tieBarId, catalog);
  const barSpec = getBarById(barId, catalog);
  const dbEq = getEquivalentBarDiameter(barSpec.db, bundleCount);
  const margin = geometry.cc + tieSpec.db + dbEq / 2;

  if (geometry.shape === 'circular') {
    const maxR = Math.max(5, dims.D / 2 - margin);
    const r = Math.hypot(x, y);
    if (r > maxR && r > 0) {
      const scale = maxR / r;
      return { x: Number((x * scale).toFixed(2)), y: Number((y * scale).toFixed(2)) };
    }
    return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
  }

  const maxX = Math.max(5, dims.b / 2 - margin);
  const maxY = Math.max(5, dims.h / 2 - margin);
  return {
    x: Number(Math.max(-maxX, Math.min(maxX, x)).toFixed(2)),
    y: Number(Math.max(-maxY, Math.min(maxY, y)).toFixed(2)),
  };
}

export interface SnapGuide {
  kind: 'vertical' | 'horizontal' | 'circle';
  value: number; // x para vertical, y para horizontal, radio para circle
}

export interface SnapOptions {
  snapToCore: boolean;
  snapToBars: boolean;
  snapToGrid: boolean;
  gridStepMm: number;
  thresholdMm: number;
}

/**
 * Aplica snapping magnético al núcleo confinado, barras existentes, ejes principales y cuadrícula,
 * garantizando que la posición final permanezca dentro del núcleo confinado.
 */
export function snapBarPosition(
  rawX: number,
  rawY: number,
  barId: string,
  bundleCount: 1 | 2 | 3 | 4,
  geometry: SectionGeometry,
  existingBars: PlacedBar[],
  excludeBarId: string | null,
  options: SnapOptions,
  catalog: RebarSpec[] = DEFAULT_REBAR_CATALOG,
): { x: number; y: number; guides: SnapGuide[] } {
  const dims = getEffectiveDims(geometry);
  const tieSpec = getBarById(geometry.tieBarId, catalog);
  const barSpec = getBarById(barId, catalog);
  const dbEq = getEquivalentBarDiameter(barSpec.db, bundleCount);
  const margin = geometry.cc + tieSpec.db + dbEq / 2;
  const guides: SnapGuide[] = [];

  let x = rawX;
  let y = rawY;
  const tol = options.thresholdMm;

  if (geometry.shape === 'circular') {
    const coreR = Math.max(5, dims.D / 2 - margin);
    const r = Math.hypot(x, y);
    if (options.snapToCore && Math.abs(r - coreR) <= tol && r > 1e-3) {
      const angle = Math.atan2(y, x);
      // También hacer snap angular cada 15° si está muy cerca
      const deg = (angle * 180) / Math.PI;
      const snappedDeg = Math.round(deg / 15) * 15;
      const finalAngle = Math.abs(deg - snappedDeg) < 3 ? (snappedDeg * Math.PI) / 180 : angle;
      x = coreR * Math.cos(finalAngle);
      y = coreR * Math.sin(finalAngle);
      guides.push({ kind: 'circle', value: coreR });
    } else if (options.snapToGrid && options.gridStepMm > 0) {
      x = Math.round(x / options.gridStepMm) * options.gridStepMm;
      y = Math.round(y / options.gridStepMm) * options.gridStepMm;
    }
    const clamped = clampBarToCore(x, y, barId, bundleCount, geometry, catalog);
    return { ...clamped, guides };
  }

  const maxX = Math.max(5, dims.b / 2 - margin);
  const maxY = Math.max(5, dims.h / 2 - margin);

  let snappedX = false;
  let snappedY = false;

  if (options.snapToCore) {
    if (Math.abs(x - maxX) <= tol) {
      x = maxX;
      snappedX = true;
      guides.push({ kind: 'vertical', value: maxX });
    } else if (Math.abs(x + maxX) <= tol) {
      x = -maxX;
      snappedX = true;
      guides.push({ kind: 'vertical', value: -maxX });
    } else if (Math.abs(x) <= tol * 0.75) {
      x = 0;
      snappedX = true;
      guides.push({ kind: 'vertical', value: 0 });
    }

    if (Math.abs(y - maxY) <= tol) {
      y = maxY;
      snappedY = true;
      guides.push({ kind: 'horizontal', value: maxY });
    } else if (Math.abs(y + maxY) <= tol) {
      y = -maxY;
      snappedY = true;
      guides.push({ kind: 'horizontal', value: -maxY });
    } else if (Math.abs(y) <= tol * 0.75) {
      y = 0;
      snappedY = true;
      guides.push({ kind: 'horizontal', value: 0 });
    }
  }

  if (options.snapToBars) {
    for (const other of existingBars) {
      if (other.id === excludeBarId) continue;
      if (!snappedX && Math.abs(x - other.x) <= tol * 0.8) {
        x = other.x;
        snappedX = true;
        guides.push({ kind: 'vertical', value: other.x });
      }
      if (!snappedY && Math.abs(y - other.y) <= tol * 0.8) {
        y = other.y;
        snappedY = true;
        guides.push({ kind: 'horizontal', value: other.y });
      }
    }
  }

  if (options.snapToGrid && options.gridStepMm > 0) {
    if (!snappedX) x = Math.round(x / options.gridStepMm) * options.gridStepMm;
    if (!snappedY) y = Math.round(y / options.gridStepMm) * options.gridStepMm;
  }

  const clamped = clampBarToCore(x, y, barId, bundleCount, geometry, catalog);
  return { ...clamped, guides };
}

/**
 * Espeja las barras seleccionadas respecto al eje X (invierte Y) o respecto al eje Y (invierte X),
 * evitando duplicar barras que ya existan a menos de 5 mm de la posición espejada.
 */
export function mirrorSelectedBars(
  allBars: PlacedBar[],
  selectedIds: string[],
  axis: 'X' | 'Y',
): PlacedBar[] {
  const next = [...allBars];
  let maxNum = next.reduce((acc, b) => {
    const m = /^B(\d+)$/.exec(b.id);
    return m ? Math.max(acc, Number(m[1])) : acc;
  }, next.length);

  for (const bar of allBars) {
    if (!selectedIds.includes(bar.id)) continue;
    const mx = axis === 'Y' ? Number((-bar.x).toFixed(2)) : bar.x;
    const my = axis === 'X' ? Number((-bar.y).toFixed(2)) : bar.y;
    const exists = next.some((other) => Math.hypot(other.x - mx, other.y - my) < 5);
    if (!exists) {
      maxNum += 1;
      next.push({
        id: `B${maxNum}`,
        x: mx,
        y: my,
        barId: bar.barId,
        bundleCount: bar.bundleCount,
      });
    }
  }
  return next;
}
