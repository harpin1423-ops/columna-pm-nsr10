import type { Canvas } from 'canvaskit-wasm';
import type {
  InteractionPoint,
  LoadCheckResult,
  NotablePointInfo,
  UniaxialDiagramResult,
  UnitSystem,
} from '../core/types';
import {
  formatForce,
  formatLength,
  formatMoment,
  getUnitLabels,
  toDisplayForce,
  toDisplayMoment,
} from '../core/units';
import {
  DARK_SKIA_PALETTE,
  drawAlignedSkiaText,
  drawClippedHatch,
  LIGHT_SKIA_PALETTE,
  makeFont,
  skiaColor,
  type SkiaBundle,
} from './skiaEngine';

export interface DiagramViewDomain {
  minM: number; // en unidades de display (kN·m o tf·m)
  maxM: number;
  minP: number; // en unidades de display (kN o tf)
  maxP: number;
}

export interface DiagramPlotArea {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface DiagramSceneInput {
  diagram: UniaxialDiagramResult;
  loadChecks: LoadCheckResult[];
  showFullSymmetric: boolean;
  activeSense: 'positive' | 'negative';
  selectedPoint: InteractionPoint | null;
  hoveredScreenPos: { x: number; y: number } | null;
  hoveredCurvePoint: { point: InteractionPoint; sense: 'positive' | 'negative' } | null;
  unitSystem: UnitSystem;
  isDark: boolean;
}

export function getDiagramPlotArea(widthPx: number, heightPx: number): DiagramPlotArea {
  const left = 78;
  const right = Math.max(left + 120, widthPx - 28);
  const top = 48;
  const bottom = Math.max(top + 120, heightPx - 52);
  return {
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
  };
}

export function computeDefaultDiagramDomain(
  diagram: UniaxialDiagramResult,
  loadChecks: LoadCheckResult[],
  unitSystem: UnitSystem,
  showFullSymmetric: boolean,
): DiagramViewDomain {
  let maxPosM = 10;
  let maxNegM = 10;

  for (const pt of diagram.positiveBranch) {
    maxPosM = Math.max(maxPosM, Math.abs(toDisplayMoment(pt.Mn, unitSystem)));
  }
  for (const pt of diagram.negativeBranch) {
    maxNegM = Math.max(maxNegM, Math.abs(toDisplayMoment(pt.Mn, unitSystem)));
  }

  let maxP = toDisplayForce(diagram.P0, unitSystem);
  let minP = toDisplayForce(diagram.Pt, unitSystem);

  for (const lc of loadChecks) {
    const mVal = toDisplayMoment(diagram.axis === 'X' ? lc.Mux : lc.Muy, unitSystem);
    const pVal = toDisplayForce(lc.Pu, unitSystem);
    if (mVal >= 0) maxPosM = Math.max(maxPosM, mVal);
    else maxNegM = Math.max(maxNegM, Math.abs(mVal));
    maxP = Math.max(maxP, pVal);
    minP = Math.min(minP, pVal);
  }

  const spanP = Math.max(20, maxP - minP);
  const padM = Math.max(maxPosM, maxNegM) * 0.16;

  return {
    minM: showFullSymmetric ? -(maxNegM + padM) : -padM * 0.28,
    maxM: maxPosM + padM,
    minP: minP - spanP * 0.10,
    maxP: maxP + spanP * 0.12,
  };
}

export function domainToScreenDiagram(
  mDisp: number,
  pDisp: number,
  domain: DiagramViewDomain,
  plot: DiagramPlotArea,
): { sx: number; sy: number } {
  const spanM = Math.max(1e-6, domain.maxM - domain.minM);
  const spanP = Math.max(1e-6, domain.maxP - domain.minP);
  return {
    sx: plot.left + ((mDisp - domain.minM) / spanM) * plot.width,
    sy: plot.bottom - ((pDisp - domain.minP) / spanP) * plot.height,
  };
}

export function screenToDomainDiagram(
  sx: number,
  sy: number,
  domain: DiagramViewDomain,
  plot: DiagramPlotArea,
): { mDisp: number; pDisp: number } {
  const spanM = Math.max(1e-6, domain.maxM - domain.minM);
  const spanP = Math.max(1e-6, domain.maxP - domain.minP);
  return {
    mDisp: domain.minM + ((sx - plot.left) / plot.width) * spanM,
    pDisp: domain.minP + ((plot.bottom - sy) / plot.height) * spanP,
  };
}

function chooseNiceStep(span: number, targetTicks = 7): number {
  const raw = span / Math.max(2, targetTicks);
  const mag = Math.pow(10, Math.floor(Math.log10(Math.max(1e-9, raw))));
  const norm = raw / mag;
  const mult = norm <= 1.5 ? 1 : norm <= 3 ? 2 : norm <= 7 ? 5 : 10;
  return mult * mag;
}

/**
 * Renderiza el Diagrama de Interacción P–M en Skia CanvasKit (GPU/WASM, cero SVG).
 */
export function drawInteractionDiagramScene(
  bundle: SkiaBundle,
  canvas: Canvas,
  widthPx: number,
  heightPx: number,
  domain: DiagramViewDomain,
  input: DiagramSceneInput,
) {
  const { ck } = bundle;
  const palette = input.isDark ? DARK_SKIA_PALETTE : LIGHT_SKIA_PALETTE;
  const units = getUnitLabels(input.unitSystem);
  const plot = getDiagramPlotArea(widthPx, heightPx);

  const fontTitle = makeFont(ck, bundle.sansBold, 13);
  const fontAxis = makeFont(ck, bundle.sansBold, 11.5);
  const fontSmall = makeFont(ck, bundle.sansRegular, 10.5);
  const fontMono = makeFont(ck, bundle.monoRegular, 10.5);
  const fontMonoBold = makeFont(ck, bundle.monoBold, 10.5);

  const paint = new ck.Paint();
  paint.setAntiAlias(true);
  const textPrimary = new ck.Paint();
  textPrimary.setAntiAlias(true);
  textPrimary.setColor(skiaColor(ck, palette.textPrimary));
  const textMuted = new ck.Paint();
  textMuted.setAntiAlias(true);
  textMuted.setColor(skiaColor(ck, palette.textMuted));

  canvas.clear(skiaColor(ck, palette.bgCanvas));

  // 1. Cuadrícula adaptativa y marcas de escala
  const stepM = chooseNiceStep(domain.maxM - domain.minM, 8);
  const stepP = chooseNiceStep(domain.maxP - domain.minP, 8);

  canvas.save();
  canvas.clipRect(
    ck.LTRBRect(plot.left, plot.top, plot.right, plot.bottom),
    ck.ClipOp.Intersect,
    false,
  );

  paint.setStyle(ck.PaintStyle.Stroke);
  paint.setStrokeWidth(1);

  const firstM = Math.ceil(domain.minM / stepM) * stepM;
  for (let m = firstM; m <= domain.maxM + 1e-9; m += stepM) {
    const { sx } = domainToScreenDiagram(m, 0, domain, plot);
    paint.setColor(skiaColor(ck, Math.abs(m) < 1e-7 ? palette.axisLine : palette.gridMinor));
    paint.setStrokeWidth(Math.abs(m) < 1e-7 ? 1.6 : 1.0);
    canvas.drawLine(sx, plot.top, sx, plot.bottom, paint);
  }

  const firstP = Math.ceil(domain.minP / stepP) * stepP;
  for (let p = firstP; p <= domain.maxP + 1e-9; p += stepP) {
    const { sy } = domainToScreenDiagram(0, p, domain, plot);
    paint.setColor(skiaColor(ck, Math.abs(p) < 1e-7 ? palette.axisLine : palette.gridMinor));
    paint.setStrokeWidth(Math.abs(p) < 1e-7 ? 1.6 : 1.0);
    canvas.drawLine(plot.left, sy, plot.right, sy, paint);
  }

  // 2. Zona de transición sombreada (εy < εt < 0.005) en la curva de diseño
  const drawBranchTransitionZone = (
    branch: InteractionPoint[],
    notables: NotablePointInfo[],
  ) => {
    const bal = notables.find((n) => n.key === 'balanced');
    const tc = notables.find((n) => n.key === 'tension_control');
    if (!bal || !tc) return;

    const origin = domainToScreenDiagram(0, 0, domain, plot);
    const transPts = branch.filter(
      (pt) => pt.index >= bal.point.index && pt.index <= tc.point.index,
    );
    if (transPts.length < 2) return;

    const zPath = new ck.Path();
    zPath.moveTo(origin.sx, origin.sy);
    for (const pt of transPts) {
      const s = domainToScreenDiagram(
        toDisplayMoment(pt.phiMn, input.unitSystem),
        toDisplayForce(pt.phiPn, input.unitSystem),
        domain,
        plot,
      );
      zPath.lineTo(s.sx, s.sy);
    }
    zPath.close();

    paint.setStyle(ck.PaintStyle.Fill);
    paint.setColor(skiaColor(ck, palette.transitionFill));
    canvas.drawPath(zPath, paint);

    drawClippedHatch(
      ck,
      canvas,
      zPath,
      { minX: plot.left, minY: plot.top, maxX: plot.right, maxY: plot.bottom },
      11,
      35,
      [234, 179, 8, 0.24],
      1.0,
    );

    // Rayos límite εt = εy y εt = 0.005 desde el origen
    const dashRay = ck.PathEffect.MakeDash([5, 4], 0);
    paint.setStyle(ck.PaintStyle.Stroke);
    paint.setStrokeWidth(1.1);
    paint.setColor(skiaColor(ck, [234, 179, 8, 0.7]));
    paint.setPathEffect(dashRay);

    const pBalS = domainToScreenDiagram(
      toDisplayMoment(bal.point.Mn, input.unitSystem),
      toDisplayForce(bal.point.Pn, input.unitSystem),
      domain,
      plot,
    );
    const pTcS = domainToScreenDiagram(
      toDisplayMoment(tc.point.Mn, input.unitSystem),
      toDisplayForce(tc.point.Pn, input.unitSystem),
      domain,
      plot,
    );
    canvas.drawLine(origin.sx, origin.sy, pBalS.sx, pBalS.sy, paint);
    canvas.drawLine(origin.sx, origin.sy, pTcS.sx, pTcS.sy, paint);

    paint.setPathEffect(null);
    dashRay.delete();
    zPath.delete();
  };

  drawBranchTransitionZone(input.diagram.positiveBranch, input.diagram.notablePositive);
  if (input.showFullSymmetric) {
    drawBranchTransitionZone(input.diagram.negativeBranch, input.diagram.notableNegative);
  }

  // 3. Relleno translúcido del dominio seguro de diseño (φPn–φMn truncado en φPn,máx)
  const safePath = new ck.Path();
  const topCapPos = domainToScreenDiagram(
    0,
    toDisplayForce(input.diagram.phiPnMax, input.unitSystem),
    domain,
    plot,
  );
  safePath.moveTo(topCapPos.sx, topCapPos.sy);

  for (const pt of input.diagram.positiveBranch) {
    if (!pt.isCapped || pt.notableKey === 'Pn_max') {
      const s = domainToScreenDiagram(
        toDisplayMoment(pt.phiMn, input.unitSystem),
        toDisplayForce(pt.phiPn, input.unitSystem),
        domain,
        plot,
      );
      safePath.lineTo(s.sx, s.sy);
    }
  }

  if (input.showFullSymmetric) {
    for (let i = input.diagram.negativeBranch.length - 1; i >= 0; i--) {
      const pt = input.diagram.negativeBranch[i]!;
      if (!pt.isCapped || pt.notableKey === 'Pn_max') {
        const s = domainToScreenDiagram(
          toDisplayMoment(pt.phiMn, input.unitSystem),
          toDisplayForce(pt.phiPn, input.unitSystem),
          domain,
          plot,
        );
        safePath.lineTo(s.sx, s.sy);
      }
    }
  } else {
    const botPt = domainToScreenDiagram(
      0,
      toDisplayForce(0.9 * input.diagram.Pt, input.unitSystem),
      domain,
      plot,
    );
    safePath.lineTo(botPt.sx, botPt.sy);
  }
  safePath.close();

  paint.setStyle(ck.PaintStyle.Fill);
  paint.setColor(skiaColor(ck, palette.designFill));
  canvas.drawPath(safePath, paint);
  safePath.delete();

  // 4. Función para trazar una rama completa (Nominal, Diseño sin truncar punteada y Diseño truncada)
  const drawBranchCurves = (branch: InteractionPoint[]) => {
    if (branch.length < 2) return;

    // 4a. Curva Nominal (Pn - Mn)
    const nomPath = new ck.Path();
    branch.forEach((pt, idx) => {
      const s = domainToScreenDiagram(
        toDisplayMoment(pt.Mn, input.unitSystem),
        toDisplayForce(pt.Pn, input.unitSystem),
        domain,
        plot,
      );
      if (idx === 0) nomPath.moveTo(s.sx, s.sy);
      else nomPath.lineTo(s.sx, s.sy);
    });
    const nomDash = ck.PathEffect.MakeDash([8, 5], 0);
    paint.setStyle(ck.PaintStyle.Stroke);
    paint.setStrokeWidth(2.2);
    paint.setColor(skiaColor(ck, palette.nominalCurve));
    paint.setPathEffect(nomDash);
    canvas.drawPath(nomPath, paint);
    paint.setPathEffect(null);
    nomDash.delete();
    nomPath.delete();

    // 4b. Porción teórica de φPn_raw por encima de φPn,máx (punteada tenue)
    const rawCapPath = new ck.Path();
    let startedRaw = false;
    for (const pt of branch) {
      if (pt.isCapped || pt.notableKey === 'Pn_max') {
        const s = domainToScreenDiagram(
          toDisplayMoment(pt.phiMn, input.unitSystem),
          toDisplayForce(pt.phiPnRaw, input.unitSystem),
          domain,
          plot,
        );
        if (!startedRaw) {
          rawCapPath.moveTo(s.sx, s.sy);
          startedRaw = true;
        } else {
          rawCapPath.lineTo(s.sx, s.sy);
        }
      }
    }
    if (startedRaw) {
      const dotEf = ck.PathEffect.MakeDash([3, 4], 0);
      paint.setStrokeWidth(1.4);
      paint.setColor(skiaColor(ck, [14, 165, 233, 0.45]));
      paint.setPathEffect(dotEf);
      canvas.drawPath(rawCapPath, paint);
      paint.setPathEffect(null);
      dotEf.delete();
    }
    rawCapPath.delete();

    // 4c. Curva de Diseño reglamentaria NSR-10 (φPn - φMn truncada en φPn,máx)
    const desPath = new ck.Path();
    desPath.moveTo(topCapPos.sx, topCapPos.sy);
    for (const pt of branch) {
      if (!pt.isCapped || pt.notableKey === 'Pn_max') {
        const s = domainToScreenDiagram(
          toDisplayMoment(pt.phiMn, input.unitSystem),
          toDisplayForce(pt.phiPn, input.unitSystem),
          domain,
          plot,
        );
        desPath.lineTo(s.sx, s.sy);
      }
    }
    paint.setStyle(ck.PaintStyle.Stroke);
    paint.setStrokeWidth(2.8);
    paint.setColor(skiaColor(ck, palette.designCurve));
    canvas.drawPath(desPath, paint);
    desPath.delete();
  };

  drawBranchCurves(input.diagram.positiveBranch);
  if (input.showFullSymmetric) {
    drawBranchCurves(input.diagram.negativeBranch);
  }

  // Línea horizontal de referencia Pn,máx nominal
  const yPnMaxS = domainToScreenDiagram(
    0,
    toDisplayForce(input.diagram.PnMax, input.unitSystem),
    domain,
    plot,
  );
  const pnMaxDash = ck.PathEffect.MakeDash([4, 4], 0);
  paint.setStyle(ck.PaintStyle.Stroke);
  paint.setStrokeWidth(1.0);
  paint.setColor(skiaColor(ck, [245, 158, 11, 0.5]));
  paint.setPathEffect(pnMaxDash);
  canvas.drawLine(plot.left, yPnMaxS.sy, plot.right, yPnMaxS.sy, paint);
  paint.setPathEffect(null);
  pnMaxDash.delete();

  // 5. Puntos Notables etiquetados en la rama activa
  const activeNotables =
    input.activeSense === 'negative' && input.showFullSymmetric
      ? input.diagram.notableNegative
      : input.diagram.notablePositive;

  for (const nb of activeNotables) {
    const useNominal = nb.key === 'P0';
    const mVal = toDisplayMoment(useNominal ? nb.point.Mn : nb.point.phiMn, input.unitSystem);
    const pVal = toDisplayForce(useNominal ? nb.point.Pn : nb.point.phiPn, input.unitSystem);
    const s = domainToScreenDiagram(mVal, pVal, domain, plot);

    paint.setStyle(ck.PaintStyle.Fill);
    paint.setColor(skiaColor(ck, useNominal ? palette.nominalCurve : palette.designCurve));
    canvas.drawCircle(s.sx, s.sy, 4.6, paint);
    paint.setStyle(ck.PaintStyle.Stroke);
    paint.setStrokeWidth(1.5);
    paint.setColor(skiaColor(ck, palette.bgCanvas));
    canvas.drawCircle(s.sx, s.sy, 4.6, paint);

    const dirX = mVal >= 0 ? 1 : -1;
    const offY = nb.key === 'Pn_max' ? -13 : nb.key === 'pure_tension' ? 14 : -10;
    drawAlignedSkiaText(
      ck,
      canvas,
      `${nb.shortLabel} (${pVal.toFixed(0)}, ${mVal.toFixed(0)})`,
      s.sx + dirX * 9,
      s.sy + offY,
      fontMono,
      textPrimary,
      dirX > 0 ? 'left' : 'right',
      'middle',
      { fill: palette.bgCard, stroke: palette.gridMajor, padX: 4, padY: 2, radius: 3 },
    );
  }

  // 6. Combinaciones de carga mayoradas (Pu, Mu) y rayo Demanda/Capacidad radial
  const originS = domainToScreenDiagram(0, 0, domain, plot);
  for (const lc of input.loadChecks) {
    const mu = input.diagram.axis === 'X' ? lc.Mux : lc.Muy;
    const passes = input.diagram.axis === 'X' ? lc.passesUniaxialX : lc.passesUniaxialY;
    const dc = input.diagram.axis === 'X' ? lc.dcRatioX : lc.dcRatioY;
    const capMu = input.diagram.axis === 'X' ? lc.capMuX : lc.capMuY;
    const capPu = input.diagram.axis === 'X' ? lc.capPuX : lc.capPuY;

    const mDisp = toDisplayMoment(!input.showFullSymmetric ? Math.abs(mu) : mu, input.unitSystem);
    const pDisp = toDisplayForce(lc.Pu, input.unitSystem);
    const ptS = domainToScreenDiagram(mDisp, pDisp, domain, plot);

    const capMDisp = toDisplayMoment(
      !input.showFullSymmetric ? Math.abs(capMu) : capMu,
      input.unitSystem,
    );
    const capPDisp = toDisplayForce(capPu, input.unitSystem);
    const capS = domainToScreenDiagram(capMDisp, capPDisp, domain, plot);

    // Rayo radial desde el origen hasta la capacidad
    const rayDash = ck.PathEffect.MakeDash([3, 3], 0);
    paint.setStyle(ck.PaintStyle.Stroke);
    paint.setStrokeWidth(1.1);
    paint.setColor(skiaColor(ck, passes ? [34, 197, 94, 0.45] : [239, 68, 68, 0.65]));
    paint.setPathEffect(rayDash);
    canvas.drawLine(originS.sx, originS.sy, capS.sx, capS.sy, paint);
    paint.setPathEffect(null);
    rayDash.delete();

    // Rombo de la combinación de carga
    const dPath = new ck.Path();
    const r = 5.8;
    dPath.moveTo(ptS.sx, ptS.sy - r);
    dPath.lineTo(ptS.sx + r, ptS.sy);
    dPath.lineTo(ptS.sx, ptS.sy + r);
    dPath.lineTo(ptS.sx - r, ptS.sy);
    dPath.close();

    paint.setStyle(ck.PaintStyle.Fill);
    paint.setColor(skiaColor(ck, passes ? palette.okColor : palette.errColor));
    canvas.drawPath(dPath, paint);
    paint.setStyle(ck.PaintStyle.Stroke);
    paint.setStrokeWidth(1.3);
    paint.setColor(skiaColor(ck, palette.bgCanvas));
    canvas.drawPath(dPath, paint);
    dPath.delete();

    drawAlignedSkiaText(
      ck,
      canvas,
      `${lc.loadId} (D/C=${dc.toFixed(2)})`,
      ptS.sx + 8,
      ptS.sy + 2,
      fontMono,
      textPrimary,
      'left',
      'middle',
      {
        fill: palette.bgCard,
        stroke: passes ? palette.okColor : palette.errColor,
        padX: 4,
        padY: 1,
      },
    );
  }

  // 7. Punto actualmente seleccionado (sincronizado con sección y paso a paso)
  if (input.selectedPoint) {
    const sp = input.selectedPoint;
    const sDes = domainToScreenDiagram(
      toDisplayMoment(sp.phiMn, input.unitSystem),
      toDisplayForce(sp.phiPn, input.unitSystem),
      domain,
      plot,
    );
    const sNom = domainToScreenDiagram(
      toDisplayMoment(sp.Mn, input.unitSystem),
      toDisplayForce(sp.Pn, input.unitSystem),
      domain,
      plot,
    );

    paint.setStyle(ck.PaintStyle.Stroke);
    paint.setStrokeWidth(1.4);
    paint.setColor(skiaColor(ck, palette.rebarSelected));
    canvas.drawLine(sDes.sx, sDes.sy, sNom.sx, sNom.sy, paint);
    canvas.drawCircle(sDes.sx, sDes.sy, 8.0, paint);

    paint.setStyle(ck.PaintStyle.Fill);
    canvas.drawCircle(sDes.sx, sDes.sy, 4.2, paint);
    canvas.drawCircle(sNom.sx, sNom.sy, 3.6, paint);
  }

  // 8. Crosshair interactivo con lectura instantánea de coordenadas
  if (
    input.hoveredScreenPos &&
    input.hoveredScreenPos.x >= plot.left &&
    input.hoveredScreenPos.x <= plot.right &&
    input.hoveredScreenPos.y >= plot.top &&
    input.hoveredScreenPos.y <= plot.bottom
  ) {
    const hx = input.hoveredScreenPos.x;
    const hy = input.hoveredScreenPos.y;
    const crossDash = ck.PathEffect.MakeDash([4, 4], 0);
    paint.setStyle(ck.PaintStyle.Stroke);
    paint.setStrokeWidth(1.0);
    paint.setColor(skiaColor(ck, palette.textMuted));
    paint.setPathEffect(crossDash);
    canvas.drawLine(hx, plot.top, hx, plot.bottom, paint);
    canvas.drawLine(plot.left, hy, plot.right, hy, paint);
    paint.setPathEffect(null);
    crossDash.delete();

    if (input.hoveredCurvePoint) {
      const hp = input.hoveredCurvePoint.point;
      const hs = domainToScreenDiagram(
        toDisplayMoment(hp.phiMn, input.unitSystem),
        toDisplayForce(hp.phiPn, input.unitSystem),
        domain,
        plot,
      );
      paint.setStyle(ck.PaintStyle.Fill);
      paint.setColor(skiaColor(ck, palette.snapColor));
      canvas.drawCircle(hs.sx, hs.sy, 5.2, paint);
    }
  }

  canvas.restore();

  // 9. Marco exterior del área graficada y etiquetas numéricas de ejes
  paint.setStyle(ck.PaintStyle.Stroke);
  paint.setStrokeWidth(1.4);
  paint.setColor(skiaColor(ck, palette.gridMajor));
  canvas.drawRect(ck.LTRBRect(plot.left, plot.top, plot.right, plot.bottom), paint);

  for (let m = firstM; m <= domain.maxM + 1e-9; m += stepM) {
    const { sx } = domainToScreenDiagram(m, 0, domain, plot);
    if (sx < plot.left - 2 || sx > plot.right + 2) continue;
    drawAlignedSkiaText(
      ck,
      canvas,
      Math.abs(m) < 1e-7 ? '0' : m.toFixed(stepM < 1 ? 1 : 0),
      sx,
      plot.bottom + 14,
      fontMono,
      textMuted,
      'center',
      'middle',
    );
  }

  for (let p = firstP; p <= domain.maxP + 1e-9; p += stepP) {
    const { sy } = domainToScreenDiagram(0, p, domain, plot);
    if (sy < plot.top - 2 || sy > plot.bottom + 2) continue;
    drawAlignedSkiaText(
      ck,
      canvas,
      Math.abs(p) < 1e-7 ? '0' : p.toFixed(stepP < 1 ? 1 : 0),
      plot.left - 8,
      sy,
      fontMono,
      textMuted,
      'right',
      'middle',
    );
  }

  // Títulos de ejes y encabezado (adaptativos para vista dividida)
  const isCompactDiag = plot.width < 380;
  drawAlignedSkiaText(
    ck,
    canvas,
    isCompactDiag
      ? `DIAGRAMA P–M NSR-10 (EJE M${input.diagram.axis.toLowerCase()})`
      : `DIAGRAMA DE INTERACCIÓN FLEXO-COMPRESIÓN NSR-10 — EJE ${input.diagram.axis} (${input.diagram.axis === 'X' ? 'Mx' : 'My'})`,
    plot.left,
    14,
    fontTitle,
    textPrimary,
    'left',
    'top',
  );

  drawAlignedSkiaText(
    ck,
    canvas,
    `Momento Resistente M${input.diagram.axis.toLowerCase()} (${units.moment})`,
    0.5 * (plot.left + plot.right),
    heightPx - 14,
    fontAxis,
    textPrimary,
    'center',
    'middle',
  );

  // Etiqueta vertical eje P rotada -90°
  canvas.save();
  canvas.translate(18, 0.5 * (plot.top + plot.bottom));
  canvas.rotate(-90, 0, 0);
  drawAlignedSkiaText(
    ck,
    canvas,
    `Carga Axial P (${units.force})`,
    0,
    0,
    fontAxis,
    textPrimary,
    'center',
    'middle',
  );
  canvas.restore();

  // 10. Leyenda vectorial anclada en esquina superior derecha
  const legW = isCompactDiag ? 128 : 246;
  const legH = isCompactDiag ? 74 : 88;
  const legX = plot.right - legW - 8;
  const legY = plot.top + 8;
  const legRect = ck.RRectXY(ck.LTRBRect(legX, legY, legX + legW, legY + legH), 6, 6);
  paint.setStyle(ck.PaintStyle.Fill);
  paint.setColor(skiaColor(ck, palette.bgCard));
  canvas.drawRRect(legRect, paint);
  paint.setStyle(ck.PaintStyle.Stroke);
  paint.setStrokeWidth(1.1);
  paint.setColor(skiaColor(ck, palette.gridMajor));
  canvas.drawRRect(legRect, paint);

  const legLineEnd = isCompactDiag ? 26 : 36;
  const legTextX = isCompactDiag ? 32 : 44;
  const rY1 = isCompactDiag ? 15 : 18;
  const rY2 = isCompactDiag ? 31 : 38;
  const rY3 = isCompactDiag ? 47 : 57;
  const rY4 = isCompactDiag ? 62 : 75;

  // Ítem 1: Diseño φPn - φMn
  paint.setStrokeWidth(2.8);
  paint.setColor(skiaColor(ck, palette.designCurve));
  canvas.drawLine(legX + 10, legY + rY1, legX + legLineEnd, legY + rY1, paint);
  drawAlignedSkiaText(
    ck,
    canvas,
    isCompactDiag ? 'Diseño (φ)' : 'Curva de diseño (φPn, φMn)',
    legX + legTextX,
    legY + rY1,
    fontSmall,
    textPrimary,
    'left',
    'middle',
  );

  // Ítem 2: Nominal Pn - Mn
  const legDash = ck.PathEffect.MakeDash([6, 4], 0);
  paint.setStrokeWidth(2.2);
  paint.setColor(skiaColor(ck, palette.nominalCurve));
  paint.setPathEffect(legDash);
  canvas.drawLine(legX + 10, legY + rY2, legX + legLineEnd, legY + rY2, paint);
  paint.setPathEffect(null);
  legDash.delete();
  drawAlignedSkiaText(
    ck,
    canvas,
    isCompactDiag ? 'Nominal' : 'Curva nominal (Pn, Mn)',
    legX + legTextX,
    legY + rY2,
    fontSmall,
    textPrimary,
    'left',
    'middle',
  );

  // Ítem 3: Zona de transición
  paint.setStyle(ck.PaintStyle.Fill);
  paint.setColor(skiaColor(ck, [234, 179, 8, 0.35]));
  canvas.drawRect(ck.LTRBRect(legX + 10, legY + rY3 - 4, legX + legLineEnd, legY + rY3 + 4), paint);
  drawAlignedSkiaText(
    ck,
    canvas,
    isCompactDiag ? 'Transición' : 'Zona transición (εy < εt < 0.005)',
    legX + legTextX,
    legY + rY3,
    fontSmall,
    textPrimary,
    'left',
    'middle',
  );

  // Ítem 4: Cargas mayoradas
  paint.setColor(skiaColor(ck, palette.okColor));
  canvas.drawCircle(legX + 14, legY + rY4, 3.5, paint);
  paint.setColor(skiaColor(ck, palette.errColor));
  canvas.drawCircle(legX + 23, legY + rY4, 3.5, paint);
  drawAlignedSkiaText(
    ck,
    canvas,
    isCompactDiag ? 'Cargas' : 'Combinaciones (Pu, Mu)',
    legX + legTextX,
    legY + rY4,
    fontSmall,
    textPrimary,
    'left',
    'middle',
  );

  // 11. Tooltip flotante del punto de la curva bajo el cursor
  if (input.hoveredScreenPos && input.hoveredCurvePoint) {
    const hp = input.hoveredCurvePoint.point;
    const cLabel =
      hp.c === Infinity
        ? '∞ (Comp. pura)'
        : hp.c === -Infinity
          ? '-∞ (Trac. pura)'
          : formatLength(hp.c, input.unitSystem);
    const etLabel = !Number.isFinite(hp.et) ? '∞' : hp.et.toFixed(5);

    const lines = [
      `c = ${cLabel}  |  a = ${formatLength(hp.a, input.unitSystem)}`,
      `Nominal: Pn = ${formatForce(hp.Pn, input.unitSystem)} | Mn = ${formatMoment(hp.Mn, input.unitSystem)}`,
      `Diseño:  φPn = ${formatForce(hp.phiPn, input.unitSystem)} | φMn = ${formatMoment(hp.phiMn, input.unitSystem)}`,
      `εt = ${etLabel}  |  φ = ${hp.phi.toFixed(3)} (${hp.zone === 'compression' ? 'Compresión' : hp.zone === 'tension' ? 'Tracción' : 'Transición'})`,
    ];

    const boxW = 360;
    const lineH = 16;
    const boxH = lines.length * lineH + 14;
    const bx = Math.min(plot.right - boxW - 10, Math.max(plot.left + 10, input.hoveredScreenPos.x + 14));
    const by = Math.max(plot.top + 10, input.hoveredScreenPos.y - boxH - 12);

    const rr = ck.RRectXY(ck.LTRBRect(bx, by, bx + boxW, by + boxH), 6, 6);
    paint.setStyle(ck.PaintStyle.Fill);
    paint.setColor(skiaColor(ck, palette.bgCard));
    canvas.drawRRect(rr, paint);
    paint.setStyle(ck.PaintStyle.Stroke);
    paint.setStrokeWidth(1.3);
    paint.setColor(skiaColor(ck, palette.designCurve));
    canvas.drawRRect(rr, paint);

    lines.forEach((ln, idx) => {
      drawAlignedSkiaText(
        ck,
        canvas,
        ln,
        bx + 10,
        by + 9 + idx * lineH,
        idx === 2 ? fontMonoBold : fontMono,
        textPrimary,
        'left',
        'top',
      );
    });
  } else if (
    input.hoveredScreenPos &&
    input.hoveredScreenPos.x >= plot.left &&
    input.hoveredScreenPos.x <= plot.right &&
    input.hoveredScreenPos.y >= plot.top &&
    input.hoveredScreenPos.y <= plot.bottom
  ) {
    const cur = screenToDomainDiagram(
      input.hoveredScreenPos.x,
      input.hoveredScreenPos.y,
      domain,
      plot,
    );
    drawAlignedSkiaText(
      ck,
      canvas,
      `Cursor: M = ${cur.mDisp.toFixed(1)} ${units.moment}, P = ${cur.pDisp.toFixed(1)} ${units.force}`,
      plot.left + 10,
      plot.bottom - 14,
      fontMono,
      textMuted,
      'left',
      'middle',
      { fill: palette.bgCard, padX: 6, padY: 3 },
    );
  }

  textPrimary.delete();
  textMuted.delete();
  paint.delete();
  fontTitle.delete();
  fontAxis.delete();
  fontSmall.delete();
  fontMono.delete();
  fontMonoBold.delete();
}
