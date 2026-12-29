import { DEFAULT_REBAR_CATALOG, getBarById, type RebarSpec } from '../data/nsr10Bars';
import { getEffectiveDims, getEquivalentBarDiameter } from './rebarLayout';
import type {
  MaterialProps,
  PlacedBar,
  SectionGeometry,
  TransverseDetailing,
  ValidationItem,
  ValidationSummary,
} from './types';

/**
 * Ejecuta todas las verificaciones normativas en tiempo real según la NSR-10 (Título C y Capítulo C.21).
 */
export function validateColumnNSR10(
  geometry: SectionGeometry,
  materials: MaterialProps,
  bars: PlacedBar[],
  detailing: TransverseDetailing,
  catalog: RebarSpec[] = DEFAULT_REBAR_CATALOG,
): ValidationSummary {
  const dims = getEffectiveDims(geometry);
  const tieSpec = getBarById(geometry.tieBarId, catalog);
  const items: ValidationItem[] = [];
  const barErrors: Record<string, string[]> = {};

  const addBarError = (barId: string, msg: string) => {
    if (!barErrors[barId]) barErrors[barId] = [];
    if (!barErrors[barId]!.includes(msg)) {
      barErrors[barId]!.push(msg);
    }
  };

  // Calcular Ast y diámetros
  let Ast = 0;
  let maxLongDb = 0;
  let minLongDb = Infinity;
  let hasBundles = false;

  for (const b of bars) {
    const spec = getBarById(b.barId, catalog);
    Ast += spec.area * b.bundleCount;
    maxLongDb = Math.max(maxLongDb, spec.db);
    minLongDb = Math.min(minLongDb, spec.db);
    if (b.bundleCount > 1) hasBundles = true;
  }
  if (!Number.isFinite(minLongDb)) minLongDb = 0;

  const rho = dims.Ag > 0 ? Ast / dims.Ag : 0;

  // 1. Recubrimiento libre mínimo (NSR-10 C.7.7.1)
  const ccPassed = geometry.cc >= 40;
  items.push({
    id: 'cover',
    clause: 'NSR-10 C.7.7.1(c)',
    title: 'Recubrimiento libre mínimo',
    severity: ccPassed ? 'ok' : 'warning',
    passed: ccPassed,
    currentValue: `${geometry.cc.toFixed(1)} mm`,
    limitValue: '≥ 40.0 mm',
    message: ccPassed
      ? 'El recubrimiento libre al estribo/espiral cumple el mínimo de 40 mm.'
      : `Advertencia: recubrimiento cc = ${geometry.cc.toFixed(1)} mm es menor a 40 mm exigido para columnas no expuestas al suelo.`,
  });

  // 2. Cuantía longitudinal (NSR-10 C.10.9.1 y C.21.6.3.1 para DES)
  const rhoMin = 0.01;
  const rhoMax =
    geometry.seismicCategory === 'DES' ? 0.04 : geometry.seismicCategory === 'DMO' ? 0.06 : 0.08;
  const rhoClause =
    geometry.seismicCategory === 'DES'
      ? 'NSR-10 C.10.9.1 / C.21.6.3.1 (DES)'
      : geometry.seismicCategory === 'DMO'
        ? 'NSR-10 C.10.9.1 / C.21.3.5.2 (DMO)'
        : 'NSR-10 C.10.9.1 (DMI)';
  const rhoPassed = rho >= rhoMin - 1e-6 && rho <= rhoMax + 1e-6;
  items.push({
    id: 'rho',
    clause: rhoClause,
    title: 'Cuantía de refuerzo longitudinal (ρ)',
    severity: rhoPassed ? 'ok' : 'error',
    passed: rhoPassed,
    currentValue: `${(rho * 100).toFixed(2)} % (${rho.toFixed(4)})`,
    limitValue: `${(rhoMin * 100).toFixed(1)} % ≤ ρ ≤ ${(rhoMax * 100).toFixed(1)} %`,
    message: rhoPassed
      ? `Cuantía longitudinal dentro del rango permitido para ${geometry.seismicCategory}.`
      : rho < rhoMin
        ? `Cuantía insuficiente (${(rho * 100).toFixed(2)} % < 1.0 %). Aumente el número o diámetro de barras.`
        : `Cuantía excesiva (${(rho * 100).toFixed(2)} % > ${(rhoMax * 100).toFixed(1)} %). Congestión de acero en empalmes.`,
  });

  // 3. Número mínimo de barras longitudinales (NSR-10 C.10.9.2)
  const minBars = geometry.transverseType === 'spiral' ? 6 : 4;
  const countPassed = bars.length >= minBars;
  items.push({
    id: 'min_bars',
    clause: 'NSR-10 C.10.9.2',
    title: 'Número mínimo de barras longitudinales',
    severity: countPassed ? 'ok' : 'error',
    passed: countPassed,
    currentValue: `${bars.length} posiciones`,
    limitValue: `≥ ${minBars} barras (${geometry.transverseType === 'spiral' ? 'espiral' : 'estribos'})`,
    message: countPassed
      ? `Cantidad de barras cumple el mínimo de ${minBars} para elementos con ${geometry.transverseType === 'spiral' ? 'espiral' : 'estribos'}.`
      : `Se requieren al menos ${minBars} barras longitudinales cuando se usa ${geometry.transverseType === 'spiral' ? 'espiral' : 'estribos'}.`,
  });

  // 4. Separación libre entre barras longitudinales (NSR-10 C.7.6.3 / C.3.3.2)
  let minClearSpacing = Infinity;
  let governingRequiredSpacing = Math.max(40, 1.33 * geometry.maxAggregateSize, 1.5 * maxLongDb);
  const spacingViolatingIds = new Set<string>();

  for (let i = 0; i < bars.length; i++) {
    const b1 = bars[i]!;
    const s1 = getBarById(b1.barId, catalog);
    const dbEq1 = getEquivalentBarDiameter(s1.db, b1.bundleCount);
    for (let j = i + 1; j < bars.length; j++) {
      const b2 = bars[j]!;
      const s2 = getBarById(b2.barId, catalog);
      const dbEq2 = getEquivalentBarDiameter(s2.db, b2.bundleCount);
      const centerDist = Math.hypot(b1.x - b2.x, b1.y - b2.y);
      const clearDist = centerDist - (dbEq1 + dbEq2) / 2;
      const reqPair = Math.max(1.5 * Math.max(dbEq1, dbEq2), 40, 1.33 * geometry.maxAggregateSize);

      if (clearDist < minClearSpacing) {
        minClearSpacing = clearDist;
        governingRequiredSpacing = reqPair;
      }

      if (clearDist < reqPair - 0.1) {
        spacingViolatingIds.add(b1.id);
        spacingViolatingIds.add(b2.id);
        addBarError(
          b1.id,
          `Separación libre con ${b2.id}: ${clearDist.toFixed(1)} mm < mín. ${reqPair.toFixed(1)} mm (NSR-10 C.7.6.3)`,
        );
        addBarError(
          b2.id,
          `Separación libre con ${b1.id}: ${clearDist.toFixed(1)} mm < mín. ${reqPair.toFixed(1)} mm (NSR-10 C.7.6.3)`,
        );
      }
    }
  }

  if (!Number.isFinite(minClearSpacing)) minClearSpacing = 0;
  const spacingPassed = spacingViolatingIds.size === 0 && bars.length >= 2;

  items.push({
    id: 'clear_spacing',
    clause: 'NSR-10 C.7.6.3 / C.3.3.2',
    title: 'Separación libre entre barras',
    severity: spacingPassed ? 'ok' : 'error',
    passed: spacingPassed,
    currentValue: bars.length >= 2 ? `${minClearSpacing.toFixed(1)} mm` : 'N/A',
    limitValue: `≥ ${governingRequiredSpacing.toFixed(1)} mm`,
    message: spacingPassed
      ? 'Todas las barras cumplen separación libre ≥ máx(1.5·db, 40 mm, 1.33·tmáx).'
      : `Incumplimiento de separación libre en ${spacingViolatingIds.size} barra(s): riesgo de hormigueo en el vaciado.`,
    affectedBarIds: Array.from(spacingViolatingIds),
  });

  // 5. Ubicación dentro del núcleo confinado
  const coreViolatingIds: string[] = [];
  for (const b of bars) {
    const spec = getBarById(b.barId, catalog);
    const dbEq = getEquivalentBarDiameter(spec.db, b.bundleCount);
    const margin = geometry.cc + tieSpec.db + dbEq / 2;
    if (geometry.shape === 'circular') {
      const maxR = dims.D / 2 - margin;
      const r = Math.hypot(b.x, b.y);
      if (r > maxR + 0.5) {
        coreViolatingIds.push(b.id);
        addBarError(
          b.id,
          `Fuera del núcleo confinado: r = ${r.toFixed(1)} mm > máx. ${maxR.toFixed(1)} mm (NSR-10 C.7.7.1)`,
        );
      }
    } else {
      const maxX = dims.b / 2 - margin;
      const maxY = dims.h / 2 - margin;
      if (Math.abs(b.x) > maxX + 0.5 || Math.abs(b.y) > maxY + 0.5) {
        coreViolatingIds.push(b.id);
        addBarError(
          b.id,
          `Invade el recubrimiento o estribo: (|x|,|y|)=(${Math.abs(b.x).toFixed(1)}, ${Math.abs(b.y).toFixed(1)}) > (${maxX.toFixed(1)}, ${maxY.toFixed(1)}) mm`,
        );
      }
    }
  }

  const corePassed = coreViolatingIds.length === 0;
  items.push({
    id: 'core_bounds',
    clause: 'NSR-10 C.7.7.1 / C.7.10',
    title: 'Posición dentro del núcleo confinado',
    severity: corePassed ? 'ok' : 'error',
    passed: corePassed,
    currentValue: corePassed ? '100 % dentro del núcleo' : `${coreViolatingIds.length} barra(s) fuera`,
    limitValue: 'Dentro de estribo/espiral',
    message: corePassed
      ? 'Todas las barras longitudinales se encuentran alojadas dentro del refuerzo transversal.'
      : `Las barras ${coreViolatingIds.join(', ')} invaden el estribo o recubrimiento libre.`,
    affectedBarIds: coreViolatingIds,
  });

  // 6. Diámetro mínimo de barra transversal (NSR-10 C.7.10.5.1 / C.7.10.4.2)
  const requiresNo4Tie = maxLongDb > 32.5 || hasBundles;
  const minTieDb = geometry.transverseType === 'spiral' ? 9.5 : requiresNo4Tie ? 12.0 : 9.5;
  const tieDbPassed = tieSpec.db >= minTieDb - 0.05;
  items.push({
    id: 'tie_diameter',
    clause: geometry.transverseType === 'spiral' ? 'NSR-10 C.7.10.4.2' : 'NSR-10 C.7.10.5.1',
    title: `Diámetro mínimo de ${geometry.transverseType === 'spiral' ? 'espiral' : 'estribo'}`,
    severity: tieDbPassed ? 'ok' : 'error',
    passed: tieDbPassed,
    currentValue: `${tieSpec.label} (${tieSpec.db.toFixed(1)} mm)`,
    limitValue: requiresNo4Tie && geometry.transverseType === 'ties' ? '≥ No. 4 / 12M' : '≥ No. 3 / 10M',
    message: tieDbPassed
      ? `Barra transversal ${tieSpec.label} cumple el diámetro mínimo reglamentario.`
      : `Se exige barra transversal ≥ No. 4 (12M) para barras longitudinales mayores a No. 10 o paquetes.`,
  });

  // 7. Separación vertical de estribos o paso/cuantía de espiral
  if (geometry.transverseType === 'ties') {
    const minDim = geometry.shape === 'circular' ? dims.D : Math.min(dims.b, dims.h);
    const sMax = Math.min(16 * (minLongDb || 16), 48 * tieSpec.db, minDim);
    const sPassed = geometry.tieSpacing <= sMax + 0.1 && geometry.tieSpacing >= 40;
    items.push({
      id: 'tie_spacing',
      clause: 'NSR-10 C.7.10.5.2',
      title: 'Espaciamiento vertical de estribos (s)',
      severity: sPassed ? 'ok' : 'warning',
      passed: sPassed,
      currentValue: `${geometry.tieSpacing.toFixed(0)} mm`,
      limitValue: `≤ ${sMax.toFixed(0)} mm`,
      message: sPassed
        ? `Separación s = ${geometry.tieSpacing.toFixed(0)} mm ≤ mín(16·db, 48·de, menor dimensión).`
        : `Separación s = ${geometry.tieSpacing.toFixed(0)} mm excede el máximo ${sMax.toFixed(0)} mm de C.7.10.5.2.`,
    });
  } else {
    const clearPitch = geometry.tieSpacing - tieSpec.db;
    const pitchPassed = clearPitch >= 25 - 0.1 && clearPitch <= 75 + 0.1;
    const Dch = Math.max(40, dims.D - 2 * geometry.cc);
    const rhoSActual =
      geometry.tieSpacing > 0
        ? (4 * tieSpec.area * (Dch - tieSpec.db)) / (geometry.tieSpacing * Dch * Dch)
        : 0;
    const rhoSReq = Math.max(0, 0.45 * (dims.Ag / Math.max(1, dims.Ach) - 1) * (materials.fc / materials.fyt));
    const spiralOk = pitchPassed && rhoSActual >= rhoSReq - 1e-4;
    items.push({
      id: 'spiral_check',
      clause: 'NSR-10 C.7.10.4.3 / C.10.9.3',
      title: 'Paso libre y cuantía volumétrica de espiral (ρs)',
      severity: spiralOk ? 'ok' : 'warning',
      passed: spiralOk,
      currentValue: `paso libre ${clearPitch.toFixed(1)} mm | ρs = ${(rhoSActual * 100).toFixed(2)} %`,
      limitValue: `25–75 mm | ρs ≥ ${(rhoSReq * 100).toFixed(2)} %`,
      message: spiralOk
        ? 'Paso libre (25–75 mm) y cuantía volumétrica ρs cumplen C.7.10.4.3 y C.10.9.3.'
        : !pitchPassed
          ? `El espaciamiento libre entre espiras (${clearPitch.toFixed(1)} mm) debe estar entre 25 mm y 75 mm.`
          : `Cuantía volumétrica ρs = ${(rhoSActual * 100).toFixed(2)} % < requerida ${(rhoSReq * 100).toFixed(2)} %. Reduzca el paso s.`,
    });
  }

  // 8. Soporte lateral de barras (NSR-10 C.7.10.5.3)
  if (geometry.shape !== 'circular' && geometry.transverseType === 'ties') {
    items.push({
      id: 'crossties_info',
      clause: 'NSR-10 C.7.10.5.3',
      title: 'Arriostramiento lateral y ganchos suplementarios',
      severity: 'ok',
      passed: true,
      currentValue: `${detailing.crossties.length} gancho(s) supl. (${detailing.legsX}×${detailing.legsY} ramas)`,
      limitValue: 'Dist. libre ≤ 150 mm a barra arriostrada',
      message:
        detailing.crossties.length > 0
          ? `Se generaron automáticamente ${detailing.crossties.length} gancho(s) suplementario(s) con doblez a 135° para cumplir C.7.10.5.3.`
          : 'El estribo perimetral cerrado arriostra todas las barras dentro del límite de 150 mm libres.',
    });
  }

  const allPassed = items.every((i) => i.severity !== 'error');
  const hasWarnings = items.some((i) => i.severity === 'warning');

  return {
    allPassed,
    hasWarnings,
    items,
    barErrors,
    rho,
    Ag: dims.Ag,
    Ast,
    Ach: dims.Ach,
    minClearSpacing,
    requiredClearSpacing: governingRequiredSpacing,
  };
}
