import type { Canvas } from 'canvaskit-wasm';
import { getBarById, type RebarSpec } from '../data/nsr10Bars';
import { getEffectiveDims, getEquivalentBarDiameter, type SnapGuide } from '../core/rebarLayout';
import type {
  BendingAxis,
  PlacedBar,
  SectionGeometry,
  StepByStepTrace,
  TransverseDetailing,
  UnitSystem,
  ValidationSummary,
} from '../core/types';
import { formatForce, formatLength, formatMoment, formatStress } from '../core/units';
import {
  DARK_SKIA_PALETTE,
  drawAlignedSkiaText,
  drawClippedHatch,
  drawSkiaArrow,
  drawSkiaDimension,
  LIGHT_SKIA_PALETTE,
  makeFont,
  skiaColor,
  type SkiaBundle,
} from './skiaEngine';

export interface SectionViewportTransform {
  /** Centro de la sección en píxeles de pantalla */
  cx: number;
  cy: number;
  /** Escala en píxeles por milímetro (zoom infinito) */
  scale: number;
}

export interface SectionSceneInput {
  geometry: SectionGeometry;
  bars: PlacedBar[];
  detailing: TransverseDetailing;
  validations: ValidationSummary;
  catalog: RebarSpec[];
  plasticCentroid: { x: number; y: number };
  trace: StepByStepTrace | null;
  activeAxis: BendingAxis;
  activeSense: 'positive' | 'negative';
  showNeutralAxisOverlay: boolean;
  showProfiles: boolean;
  selectedBarIds: string[];
  hoveredBarId: string | null;
  ghostBar: { x: number; y: number; barId: string; bundleCount: 1 | 2 | 3 | 4 } | null;
  snapGuides: SnapGuide[];
  unitSystem: UnitSystem;
  isDark: boolean;
}

export function computeDefaultSectionTransform(
  widthPx: number,
  heightPx: number,
  geometry: SectionGeometry,
  showProfiles: boolean,
): SectionViewportTransform {
  const dims = getEffectiveDims(geometry);
  const sectionZoneWidth = showProfiles ? widthPx * 0.50 : widthPx;
  const availW = Math.max(120, sectionZoneWidth - 150);
  const availH = Math.max(120, heightPx - 160);
  const scale = Math.min(availW / dims.b, availH / dims.h);
  return {
    cx: sectionZoneWidth * 0.52,
    cy: heightPx * 0.50,
    scale: Math.max(0.15, scale),
  };
}

export function screenToWorldSection(
  sx: number,
  sy: number,
  tf: SectionViewportTransform,
): { x: number; y: number } {
  return {
    x: (sx - tf.cx) / tf.scale,
    y: (tf.cy - sy) / tf.scale,
  };
}

export function worldToScreenSection(
  wx: number,
  wy: number,
  tf: SectionViewportTransform,
): { sx: number; sy: number } {
  return {
    sx: tf.cx + wx * tf.scale,
    sy: tf.cy - wy * tf.scale,
  };
}

/**
 * Renderiza en Skia (GPU/WASM, cero SVG) la sección transversal completa, armadura longitudinal,
 * estribos con ganchos sísmicos a 135°, ganchos suplementarios, cotas automáticas, bloque de Whitney
 * y los diagramas alineados de deformación unitaria, esfuerzos y fuerzas internas.
 */
export function drawSectionScene(
  bundle: SkiaBundle,
  canvas: Canvas,
  widthPx: number,
  heightPx: number,
  tf: SectionViewportTransform,
  input: SectionSceneInput,
) {
  const { ck } = bundle;
  const palette = input.isDark ? DARK_SKIA_PALETTE : LIGHT_SKIA_PALETTE;
  const dims = getEffectiveDims(input.geometry);

  const fontTitle = makeFont(ck, bundle.sansBold, 12.5);
  const fontSmall = makeFont(ck, bundle.sansRegular, 10.5);
  const fontSmallBold = makeFont(ck, bundle.sansBold, 10.5);
  const fontMono = makeFont(ck, bundle.monoRegular, 10.5);
  const fontMonoBold = makeFont(ck, bundle.monoBold, 10.5);

  const paint = new ck.Paint();
  paint.setAntiAlias(true);

  // 1. Fondo general
  canvas.clear(skiaColor(ck, palette.bgCanvas));

  const sectionSplitX = input.showProfiles ? Math.round(widthPx * 0.50) : widthPx;

  // 2. Cuadrícula adaptativa en la zona de la sección
  canvas.save();
  canvas.clipRect(ck.LTRBRect(0, 0, sectionSplitX, heightPx), ck.ClipOp.Intersect, false);

  const rawStepMm = 50 / tf.scale;
  const gridSteps = [10, 25, 50, 100, 200, 500];
  const minorMm = gridSteps.find((s) => s >= rawStepMm * 0.45) ?? 100;
  const majorMm = minorMm * 5;

  const worldLeft = (0 - tf.cx) / tf.scale;
  const worldRight = (sectionSplitX - tf.cx) / tf.scale;
  const worldTop = (tf.cy - 0) / tf.scale;
  const worldBottom = (tf.cy - heightPx) / tf.scale;

  paint.setStyle(ck.PaintStyle.Stroke);
  paint.setStrokeWidth(1);

  const startX = Math.floor(worldLeft / minorMm) * minorMm;
  for (let gx = startX; gx <= worldRight; gx += minorMm) {
    const sx = tf.cx + gx * tf.scale;
    const isMajor = Math.abs(gx % majorMm) < 1e-3;
    paint.setColor(skiaColor(ck, isMajor ? palette.gridMajor : palette.gridMinor));
    canvas.drawLine(sx, 0, sx, heightPx, paint);
  }

  const startY = Math.floor(worldBottom / minorMm) * minorMm;
  for (let gy = startY; gy <= worldTop; gy += minorMm) {
    const sy = tf.cy - gy * tf.scale;
    const isMajor = Math.abs(gy % majorMm) < 1e-3;
    paint.setColor(skiaColor(ck, isMajor ? palette.gridMajor : palette.gridMinor));
    canvas.drawLine(0, sy, sectionSplitX, sy, paint);
  }

  // 3. Contorno y sombreado de la sección de concreto
  const concretePath = new ck.Path();
  let secBounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

  if (input.geometry.shape === 'circular') {
    const rPx = (dims.D / 2) * tf.scale;
    concretePath.addOval(ck.LTRBRect(tf.cx - rPx, tf.cy - rPx, tf.cx + rPx, tf.cy + rPx));
    secBounds = { minX: tf.cx - rPx, minY: tf.cy - rPx, maxX: tf.cx + rPx, maxY: tf.cy + rPx };
  } else {
    const hwPx = (dims.b / 2) * tf.scale;
    const hhPx = (dims.h / 2) * tf.scale;
    concretePath.addRect(ck.LTRBRect(tf.cx - hwPx, tf.cy - hhPx, tf.cx + hwPx, tf.cy + hhPx));
    secBounds = {
      minX: tf.cx - hwPx,
      minY: tf.cy - hhPx,
      maxX: tf.cx + hwPx,
      maxY: tf.cy + hhPx,
    };
  }

  paint.setStyle(ck.PaintStyle.Fill);
  paint.setColor(skiaColor(ck, palette.concreteFill));
  canvas.drawPath(concretePath, paint);

  // Hatch sutil del concreto
  drawClippedHatch(
    ck,
    canvas,
    concretePath,
    secBounds,
    18,
    45,
    input.isDark ? [148, 163, 184, 0.09] : [71, 85, 105, 0.10],
    1.0,
  );

  // 4. Núcleo confinado
  const ccPx = input.geometry.cc * tf.scale;
  paint.setStyle(ck.PaintStyle.Fill);
  paint.setColor(skiaColor(ck, palette.coreFill));
  if (input.geometry.shape === 'circular') {
    const rCore = Math.max(4, (dims.D / 2) * tf.scale - ccPx);
    canvas.drawCircle(tf.cx, tf.cy, rCore, paint);
  } else {
    const coreL = secBounds.minX + ccPx;
    const coreT = secBounds.minY + ccPx;
    const coreR = secBounds.maxX - ccPx;
    const coreB = secBounds.maxY - ccPx;
    if (coreR > coreL && coreB > coreT) {
      canvas.drawRect(ck.LTRBRect(coreL, coreT, coreR, coreB), paint);
    }
  }

  // 5. Bloque equivalente de compresión de Whitney (a = beta1*c) y Eje Neutro sobre la sección
  if (input.showNeutralAxisOverlay && input.trace && input.trace.a > 0) {
    const tr = input.trace;
    const aPx = tr.a * tf.scale;
    const cPx = Number.isFinite(tr.c) && tr.c > 0 ? tr.c * tf.scale : null;

    let whitneyRect = ck.LTRBRect(secBounds.minX, secBounds.minY, secBounds.maxX, secBounds.maxY);
    if (input.activeAxis === 'X') {
      if (input.activeSense === 'positive') {
        // Compresión arriba (+Y)
        whitneyRect = ck.LTRBRect(
          secBounds.minX,
          secBounds.minY,
          secBounds.maxX,
          Math.min(secBounds.maxY, secBounds.minY + aPx),
        );
      } else {
        // Compresión abajo (-Y)
        whitneyRect = ck.LTRBRect(
          secBounds.minX,
          Math.max(secBounds.minY, secBounds.maxY - aPx),
          secBounds.maxX,
          secBounds.maxY,
        );
      }
    } else {
      if (input.activeSense === 'positive') {
        // Compresión derecha (+X)
        whitneyRect = ck.LTRBRect(
          Math.max(secBounds.minX, secBounds.maxX - aPx),
          secBounds.minY,
          secBounds.maxX,
          secBounds.maxY,
        );
      } else {
        // Compresión izquierda (-X)
        whitneyRect = ck.LTRBRect(
          secBounds.minX,
          secBounds.minY,
          Math.min(secBounds.maxX, secBounds.minX + aPx),
          secBounds.maxY,
        );
      }
    }

    canvas.save();
    canvas.clipPath(concretePath, ck.ClipOp.Intersect, true);
    paint.setStyle(ck.PaintStyle.Fill);
    paint.setColor(skiaColor(ck, palette.whitneyFill));
    canvas.drawRect(whitneyRect, paint);

    const wPath = new ck.Path();
    wPath.addRect(whitneyRect);
    drawClippedHatch(ck, canvas, wPath, secBounds, 9, -45, palette.whitneyStroke, 1.1);
    wPath.delete();

    paint.setStyle(ck.PaintStyle.Stroke);
    paint.setStrokeWidth(1.5);
    paint.setColor(skiaColor(ck, palette.whitneyStroke));
    canvas.drawRect(whitneyRect, paint);
    canvas.restore();

    // Dibujar línea del Eje Neutro (E.N.)
    if (cPx !== null && cPx < dims.D * tf.scale * 2.4) {
      const dashEffect = ck.PathEffect.MakeDash([7, 4], 0);
      paint.setStyle(ck.PaintStyle.Stroke);
      paint.setStrokeWidth(1.8);
      paint.setColor(skiaColor(ck, palette.neutralAxis));
      paint.setPathEffect(dashEffect);

      const textPaint = new ck.Paint();
      textPaint.setAntiAlias(true);
      textPaint.setColor(skiaColor(ck, palette.neutralAxis));

      if (input.activeAxis === 'X') {
        const naY =
          input.activeSense === 'positive' ? secBounds.minY + cPx : secBounds.maxY - cPx;
        if (naY >= 12 && naY <= heightPx - 12) {
          canvas.drawLine(secBounds.minX - 24, naY, secBounds.maxX + 24, naY, paint);
          drawAlignedSkiaText(
            ck,
            canvas,
            `E.N. c = ${formatLength(tr.c, input.unitSystem)}`,
            secBounds.minX - 6,
            naY - 8,
            fontMonoBold,
            textPaint,
            'left',
            'middle',
            { fill: palette.bgCard, stroke: palette.neutralAxis, padX: 5, padY: 2 },
          );
        }
      } else {
        const naX =
          input.activeSense === 'positive' ? secBounds.maxX - cPx : secBounds.minX + cPx;
        if (naX >= 12 && naX <= sectionSplitX - 12) {
          canvas.drawLine(naX, secBounds.minY - 24, naX, secBounds.maxY + 24, paint);
          drawAlignedSkiaText(
            ck,
            canvas,
            `E.N. c = ${formatLength(tr.c, input.unitSystem)}`,
            naX,
            secBounds.minY - 30,
            fontMonoBold,
            textPaint,
            'center',
            'middle',
            { fill: palette.bgCard, stroke: palette.neutralAxis, padX: 5, padY: 2 },
          );
        }
      }

      textPaint.delete();
      paint.setPathEffect(null);
      dashEffect.delete();
    }
  }

  // Borde exterior de la sección de concreto
  paint.setStyle(ck.PaintStyle.Stroke);
  paint.setStrokeWidth(2.2);
  paint.setColor(skiaColor(ck, palette.concreteStroke));
  canvas.drawPath(concretePath, paint);

  // 6. Estribos con ganchos a 135° / Espiral y Ganchos Suplementarios (NSR-10 C.7.10.5.3)
  const dbTiePx = Math.max(2, input.detailing.dbTie * tf.scale);
  paint.setStyle(ck.PaintStyle.Stroke);
  paint.setStrokeWidth(dbTiePx);
  paint.setColor(skiaColor(ck, palette.tieStroke));

  if (input.geometry.shape === 'circular') {
    const rTie = Math.max(6, (input.detailing.outerRadius - input.detailing.dbTie / 2) * tf.scale);
    canvas.drawCircle(tf.cx, tf.cy, rTie, paint);
    if (input.geometry.transverseType === 'spiral') {
      // Segundo trazo punteado interno simbolizando la continuidad helicoidal de la espiral
      const dashSp = ck.PathEffect.MakeDash([5, 4], 0);
      paint.setStrokeWidth(Math.max(1.2, dbTiePx * 0.6));
      paint.setPathEffect(dashSp);
      canvas.drawCircle(tf.cx, tf.cy, Math.max(4, rTie - dbTiePx * 0.9), paint);
      paint.setPathEffect(null);
      dashSp.delete();
    } else {
      // Gancho sísmico a 135° hacia el interior para estribo circular cerrado
      const hx = tf.cx + rTie * Math.cos(Math.PI / 4);
      const hy = tf.cy - rTie * Math.sin(Math.PI / 4);
      const hookLen = Math.max(14, 6 * dbTiePx);
      canvas.drawLine(hx, hy, hx - hookLen * 0.85, hy + hookLen * 0.45, paint);
    }
  } else {
    const halfTieW = ((input.detailing.outerWidth - input.detailing.dbTie) / 2) * tf.scale;
    const halfTieH = ((input.detailing.outerHeight - input.detailing.dbTie) / 2) * tf.scale;
    const radTie = Math.min(halfTieW * 0.3, input.detailing.bendRadius * tf.scale);
    const tieRRect = ck.RRectXY(
      ck.LTRBRect(tf.cx - halfTieW, tf.cy - halfTieH, tf.cx + halfTieW, tf.cy + halfTieH),
      radTie,
      radTie,
    );
    canvas.drawRRect(tieRRect, paint);

    // Ganchos sísmicos a 135° en la esquina superior derecha proyectándose hacia el núcleo
    const cornerX = tf.cx + halfTieW - radTie * 0.35;
    const cornerY = tf.cy - halfTieH + radTie * 0.35;
    const hookLen = Math.min(halfTieW * 0.45, Math.max(14, 6 * input.detailing.dbTie * tf.scale));
    canvas.drawLine(
      cornerX,
      cornerY - dbTiePx * 0.3,
      cornerX - hookLen * 0.72,
      cornerY + hookLen * 0.68,
      paint,
    );
    canvas.drawLine(
      cornerX + dbTiePx * 0.3,
      cornerY,
      cornerX - hookLen * 0.68,
      cornerY + hookLen * 0.72,
      paint,
    );

    // Ganchos suplementarios generados automáticamente (NSR-10 C.7.10.5.3)
    for (const ct of input.detailing.crossties) {
      const p1 = worldToScreenSection(ct.x1, ct.y1, tf);
      const p2 = worldToScreenSection(ct.x2, ct.y2, tf);
      canvas.drawLine(p1.sx, p1.sy, p2.sx, p2.sy, paint);

      const dx = p2.sx - p1.sx;
      const dy = p2.sy - p1.sy;
      const L = Math.hypot(dx, dy) || 1;
      const ux = dx / L;
      const uy = dy / L;
      const nx = -uy;
      const ny = ux;
      const hL = Math.max(10, 4.5 * dbTiePx);

      // Gancho 135° en extremo 1
      canvas.drawLine(p1.sx, p1.sy, p1.sx + ux * hL * 0.7 + nx * hL * 0.7, p1.sy + uy * hL * 0.7 + ny * hL * 0.7, paint);
      // Gancho en extremo 2 (135° o 90°)
      const f2 = ct.hook2Deg === 135 ? -0.7 : 0;
      canvas.drawLine(p2.sx, p2.sy, p2.sx + ux * hL * f2 - nx * hL * 0.75, p2.sy + uy * hL * f2 - ny * hL * 0.75, paint);
    }
  }

  // 7. Ejes principales X, Y y Centroide Plástico (CP)
  const axisDash = ck.PathEffect.MakeDash([10, 4, 2, 4], 0);
  paint.setStyle(ck.PaintStyle.Stroke);
  paint.setStrokeWidth(1.0);
  paint.setColor(skiaColor(ck, palette.axisLine));
  paint.setPathEffect(axisDash);
  canvas.drawLine(secBounds.minX - 28, tf.cy, secBounds.maxX + 28, tf.cy, paint);
  canvas.drawLine(tf.cx, secBounds.minY - 28, tf.cx, secBounds.maxY + 28, paint);
  paint.setPathEffect(null);
  axisDash.delete();

  const textMutedPaint = new ck.Paint();
  textMutedPaint.setAntiAlias(true);
  textMutedPaint.setColor(skiaColor(ck, palette.textMuted));
  drawAlignedSkiaText(ck, canvas, 'X', secBounds.maxX + 34, tf.cy, fontSmallBold, textMutedPaint, 'left', 'middle');
  drawAlignedSkiaText(ck, canvas, 'Y', tf.cx, secBounds.minY - 35, fontSmallBold, textMutedPaint, 'center', 'middle');

  // Marcador del Centroide Plástico (CP)
  const cpScreen = worldToScreenSection(input.plasticCentroid.x, input.plasticCentroid.y, tf);
  paint.setStyle(ck.PaintStyle.Stroke);
  paint.setStrokeWidth(1.5);
  paint.setColor(skiaColor(ck, palette.nominalCurve));
  canvas.drawCircle(cpScreen.sx, cpScreen.sy, 5.5, paint);
  canvas.drawLine(cpScreen.sx - 8, cpScreen.sy, cpScreen.sx + 8, cpScreen.sy, paint);
  canvas.drawLine(cpScreen.sx, cpScreen.sy - 8, cpScreen.sx, cpScreen.sy + 8, paint);

  const cpPaint = new ck.Paint();
  cpPaint.setAntiAlias(true);
  cpPaint.setColor(skiaColor(ck, palette.nominalCurve));
  drawAlignedSkiaText(ck, canvas, 'CP', cpScreen.sx + 9, cpScreen.sy - 9, fontSmallBold, cpPaint, 'left', 'middle');
  cpPaint.delete();

  // 8. Guías magnéticas de Snapping en Modo B
  if (input.snapGuides.length > 0) {
    const snapDash = ck.PathEffect.MakeDash([4, 4], 0);
    paint.setStyle(ck.PaintStyle.Stroke);
    paint.setStrokeWidth(1.4);
    paint.setColor(skiaColor(ck, palette.snapColor));
    paint.setPathEffect(snapDash);

    for (const g of input.snapGuides) {
      if (g.kind === 'vertical') {
        const sx = tf.cx + g.value * tf.scale;
        canvas.drawLine(sx, secBounds.minY - 20, sx, secBounds.maxY + 20, paint);
      } else if (g.kind === 'horizontal') {
        const sy = tf.cy - g.value * tf.scale;
        canvas.drawLine(secBounds.minX - 20, sy, secBounds.maxX + 20, sy, paint);
      } else if (g.kind === 'circle') {
        canvas.drawCircle(tf.cx, tf.cy, g.value * tf.scale, paint);
      }
    }
    paint.setPathEffect(null);
    snapDash.delete();
  }

  // 9. Barras longitudinales a escala real + paquetes + vectores de fuerza + etiquetas ancladas
  const barForceMap = new Map<string, { Fsi: number; fsi: number; esi: number }>();
  let maxAbsBarF = 1;
  if (input.trace) {
    for (const bd of input.trace.bars) {
      barForceMap.set(bd.barId, { Fsi: bd.Fsi, fsi: bd.fsi, esi: bd.esi });
      maxAbsBarF = Math.max(maxAbsBarF, Math.abs(bd.Fsi));
    }
  }

  const textPrimaryPaint = new ck.Paint();
  textPrimaryPaint.setAntiAlias(true);
  textPrimaryPaint.setColor(skiaColor(ck, palette.textPrimary));

  for (const bar of input.bars) {
    const spec = getBarById(bar.barId, input.catalog);
    const rSinglePx = Math.max(3.5, (spec.db / 2) * tf.scale);
    const rEqPx = Math.max(3.5, (getEquivalentBarDiameter(spec.db, bar.bundleCount) / 2) * tf.scale);
    const pos = worldToScreenSection(bar.x, bar.y, tf);
    const hasError = Boolean(input.validations.barErrors[bar.id]?.length);
    const isSelected = input.selectedBarIds.includes(bar.id);
    const isHovered = input.hoveredBarId === bar.id;

    // Halo de error normativo (en rojo), selección o hover
    if (hasError) {
      paint.setStyle(ck.PaintStyle.Fill);
      paint.setColor(skiaColor(ck, [239, 68, 68, 0.25]));
      canvas.drawCircle(pos.sx, pos.sy, rEqPx + 6, paint);
      paint.setStyle(ck.PaintStyle.Stroke);
      paint.setStrokeWidth(2.0);
      paint.setColor(skiaColor(ck, palette.rebarInvalid));
      canvas.drawCircle(pos.sx, pos.sy, rEqPx + 4.5, paint);
    } else if (isSelected || isHovered) {
      paint.setStyle(ck.PaintStyle.Stroke);
      paint.setStrokeWidth(isSelected ? 2.4 : 1.6);
      paint.setColor(skiaColor(ck, palette.rebarSelected));
      canvas.drawCircle(pos.sx, pos.sy, rEqPx + 4.5, paint);
    }

    // Dibujar barra individual o paquete de 2, 3 o 4 barras en contacto
    const offsets: Array<[number, number]> =
      bar.bundleCount === 1
        ? [[0, 0]]
        : bar.bundleCount === 2
          ? [
              [-rSinglePx * 0.75, 0],
              [rSinglePx * 0.75, 0],
            ]
          : bar.bundleCount === 3
            ? [
                [0, -rSinglePx * 0.85],
                [-rSinglePx * 0.82, rSinglePx * 0.65],
                [rSinglePx * 0.82, rSinglePx * 0.65],
              ]
            : [
                [-rSinglePx * 0.75, -rSinglePx * 0.75],
                [rSinglePx * 0.75, -rSinglePx * 0.75],
                [-rSinglePx * 0.75, rSinglePx * 0.75],
                [rSinglePx * 0.75, rSinglePx * 0.75],
              ];

    for (const [ox, oy] of offsets) {
      paint.setStyle(ck.PaintStyle.Fill);
      paint.setColor(skiaColor(ck, hasError ? palette.rebarInvalid : palette.rebarFill));
      canvas.drawCircle(pos.sx + ox, pos.sy + oy, rSinglePx, paint);

      paint.setStyle(ck.PaintStyle.Stroke);
      paint.setStrokeWidth(1.2);
      paint.setColor(skiaColor(ck, palette.rebarStroke));
      canvas.drawCircle(pos.sx + ox, pos.sy + oy, rSinglePx, paint);
    }

    // Vector / indicador de fuerza interna en cada barra para el estado seleccionado
    const forceState = barForceMap.get(bar.id);
    if (input.showNeutralAxisOverlay && forceState && Math.abs(forceState.Fsi) > 0.5) {
      const isComp = forceState.Fsi > 0;
      const vecColor: [number, number, number, number] = isComp
        ? [251, 146, 60, 0.95]
        : [34, 197, 94, 0.95];
      const vecLen = 10 + 18 * (Math.abs(forceState.Fsi) / maxAbsBarF);
      if (input.activeAxis === 'X') {
        const dirX = isComp ? 1 : -1;
        drawSkiaArrow(
          ck,
          canvas,
          pos.sx,
          pos.sy,
          pos.sx + dirX * vecLen,
          pos.sy,
          vecColor,
          1.6,
          6,
          3,
        );
      } else {
        const dirY = isComp ? -1 : 1;
        drawSkiaArrow(
          ck,
          canvas,
          pos.sx,
          pos.sy,
          pos.sx,
          pos.sy + dirY * vecLen,
          vecColor,
          1.6,
          6,
          3,
        );
      }
    }

    // Etiqueta anclada dinámicamente hacia el interior o lateral de la barra
    if (tf.scale > 0.32 || isSelected || isHovered || hasError) {
      const shortBar = spec.label.replace('No. ', '#');
      const tag = bar.bundleCount > 1 ? `${bar.id}(${bar.bundleCount}${shortBar})` : `${bar.id}·${shortBar}`;
      // Vector desde el centro hacia la barra para posicionar etiqueta sin solapar el borde
      const vx = bar.x === 0 ? 0 : bar.x > 0 ? -1 : 1;
      const vy = bar.y === 0 ? -1 : bar.y > 0 ? 1 : -1;
      const lx = pos.sx + vx * (rEqPx + 8);
      const ly = pos.sy + vy * (rEqPx + 7);
      drawAlignedSkiaText(
        ck,
        canvas,
        tag,
        lx,
        ly,
        fontMono,
        textPrimaryPaint,
        vx < 0 ? 'right' : vx > 0 ? 'left' : 'center',
        'middle',
        {
          fill: hasError ? [127, 29, 29, 0.92] : palette.bgCard,
          stroke: hasError ? palette.rebarInvalid : undefined,
          padX: 3,
          padY: 1,
          radius: 3,
        },
      );
    }
  }

  // Vista fantasma al colocar barra nueva en Modo B
  if (input.ghostBar) {
    const spec = getBarById(input.ghostBar.barId, input.catalog);
    const rPx = Math.max(4, (getEquivalentBarDiameter(spec.db, input.ghostBar.bundleCount) / 2) * tf.scale);
    const pos = worldToScreenSection(input.ghostBar.x, input.ghostBar.y, tf);
    paint.setStyle(ck.PaintStyle.Fill);
    paint.setColor(skiaColor(ck, [34, 211, 238, 0.38]));
    canvas.drawCircle(pos.sx, pos.sy, rPx, paint);
    paint.setStyle(ck.PaintStyle.Stroke);
    paint.setStrokeWidth(1.6);
    paint.setColor(skiaColor(ck, palette.snapColor));
    canvas.drawCircle(pos.sx, pos.sy, rPx, paint);
  }

  // 10. Cotas automáticas (b, h / D, recubrimiento cc y separación)
  if (input.geometry.shape === 'circular') {
    drawSkiaDimension(
      ck,
      canvas,
      secBounds.minX,
      secBounds.maxY,
      secBounds.maxX,
      secBounds.maxY,
      34,
      `D = ${formatLength(dims.D, input.unitSystem, 0)}`,
      fontMonoBold,
      palette,
    );
  } else {
    // Cota ancho b inferior
    drawSkiaDimension(
      ck,
      canvas,
      secBounds.minX,
      secBounds.maxY,
      secBounds.maxX,
      secBounds.maxY,
      34,
      `b = ${formatLength(dims.b, input.unitSystem, 0)}`,
      fontMonoBold,
      palette,
    );
    // Cota altura h izquierda
    drawSkiaDimension(
      ck,
      canvas,
      secBounds.minX,
      secBounds.minY,
      secBounds.minX,
      secBounds.maxY,
      -38,
      `h = ${formatLength(dims.h, input.unitSystem, 0)}`,
      fontMonoBold,
      palette,
    );
    // Cota recubrimiento cc en esquina superior izquierda
    if (ccPx >= 12) {
      drawSkiaDimension(
        ck,
        canvas,
        secBounds.minX,
        secBounds.minY,
        secBounds.minX + ccPx,
        secBounds.minY,
        -20,
        `cc=${formatLength(input.geometry.cc, input.unitSystem, 0)}`,
        fontMono,
        palette,
      );
    }
  }

  // Tooltip flotante sobre barra en hover (especialmente útil cuando incumple NSR-10)
  if (input.hoveredBarId) {
    const hBar = input.bars.find((b) => b.id === input.hoveredBarId);
    if (hBar) {
      const spec = getBarById(hBar.barId, input.catalog);
      const pos = worldToScreenSection(hBar.x, hBar.y, tf);
      const errs = input.validations.barErrors[hBar.id] ?? [];
      const fInfo = barForceMap.get(hBar.id);
      const lines = [
        `${hBar.id} — ${hBar.bundleCount > 1 ? `${hBar.bundleCount}×` : ''}${spec.label} (Ø=${spec.db} mm, As=${(spec.area * hBar.bundleCount).toFixed(0)} mm²)`,
        `Posición: x = ${formatLength(hBar.x, input.unitSystem)}, y = ${formatLength(hBar.y, input.unitSystem)}`,
      ];
      if (fInfo) {
        lines.push(
          `εs = ${fInfo.esi.toFixed(5)} | fs = ${formatStress(fInfo.fsi, input.unitSystem)} | Fs = ${formatForce(fInfo.Fsi, input.unitSystem)}`,
        );
      }
      for (const e of errs) {
        lines.push(`⚠ ${e}`);
      }

      const boxW = 335;
      const lineH = 16;
      const boxH = lines.length * lineH + 14;
      const bx = Math.min(sectionSplitX - boxW - 10, Math.max(10, pos.sx + 14));
      const by = Math.max(12, pos.sy - boxH - 10);

      const rr = ck.RRectXY(ck.LTRBRect(bx, by, bx + boxW, by + boxH), 6, 6);
      paint.setStyle(ck.PaintStyle.Fill);
      paint.setColor(skiaColor(ck, palette.bgCard));
      canvas.drawRRect(rr, paint);
      paint.setStyle(ck.PaintStyle.Stroke);
      paint.setStrokeWidth(1.4);
      paint.setColor(skiaColor(ck, errs.length > 0 ? palette.rebarInvalid : palette.designCurve));
      canvas.drawRRect(rr, paint);

      const errPaint = new ck.Paint();
      errPaint.setAntiAlias(true);
      errPaint.setColor(skiaColor(ck, palette.rebarInvalid));

      lines.forEach((ln, idx) => {
        const isErr = ln.startsWith('⚠');
        drawAlignedSkiaText(
          ck,
          canvas,
          ln,
          bx + 9,
          by + 10 + idx * lineH,
          idx === 0 ? fontSmallBold : fontMono,
          isErr ? errPaint : textPrimaryPaint,
          'left',
          'top',
        );
      });
      errPaint.delete();
    }
  }

  // Encabezado de la zona de sección (adaptativo al ancho disponible)
  const isCompactSec = widthPx < 560;
  const secHeaderLabel = isCompactSec
    ? `Sección · ρ=${(input.validations.rho * 100).toFixed(2)}%`
    : `SECCIÓN TRANSVERSAL (${input.geometry.shape === 'circular' ? 'CIRCULAR' : input.geometry.shape === 'square' ? 'CUADRADA' : 'RECTANGULAR'}) — ρ = ${(input.validations.rho * 100).toFixed(2)} %`;
  drawAlignedSkiaText(
    ck,
    canvas,
    secHeaderLabel,
    10,
    12,
    isCompactSec ? fontSmallBold : fontTitle,
    textPrimaryPaint,
    'left',
    'top',
    { fill: palette.bgCard, stroke: palette.gridMajor, padX: isCompactSec ? 5 : 8, padY: 4, radius: 5 },
  );

  canvas.restore();

  // =========================================================================
  // 11. PERFILES ALINEADOS DE DEFORMACIÓN (ε), ESFUERZO (f) Y FUERZAS (Cc, Fs)
  // =========================================================================
  if (input.showProfiles && input.trace) {
    const tr = input.trace;
    // Separador vertical
    paint.setStyle(ck.PaintStyle.Stroke);
    paint.setStrokeWidth(1.2);
    paint.setColor(skiaColor(ck, palette.gridMajor));
    canvas.drawLine(sectionSplitX, 0, sectionSplitX, heightPx, paint);

    const profWidth = widthPx - sectionSplitX;
    const colW = profWidth / 3;

    // Coordenadas verticales Y en pantalla para la profundidad di in [0, H]:
    // Si eje activo es X y sentido positivo (+Mx, compresión arriba): d=0 -> secBounds.minY, d=H -> secBounds.maxY
    // Si eje activo es X y sentido negativo (-Mx, compresión abajo): d=0 -> secBounds.maxY, d=H -> secBounds.minY
    // Si eje activo es Y: proyectamos d in [0, H] en el rango vertical centrado de altura H*scale para mantener la escala 1:1
    const profHalfH = (tr.sectionDepth / 2) * tf.scale;
    const topFiberY =
      input.activeAxis === 'X' && input.activeSense === 'negative'
        ? tf.cy + profHalfH
        : tf.cy - profHalfH;
    const botFiberY =
      input.activeAxis === 'X' && input.activeSense === 'negative'
        ? tf.cy - profHalfH
        : tf.cy + profHalfH;

    const depthToScreenY = (dMm: number): number => {
      const ratio = tr.sectionDepth > 0 ? dMm / tr.sectionDepth : 0;
      return topFiberY + ratio * (botFiberY - topFiberY);
    };

    const yTopScreen = Math.min(topFiberY, botFiberY);
    const yBotScreen = Math.max(topFiberY, botFiberY);
    const yNeutral = Number.isFinite(tr.c) && tr.c > 0 ? depthToScreenY(tr.c) : null;
    const yWhitneyEnd = depthToScreenY(tr.a);

    // Líneas guía horizontales proyectadas desde la sección hacia los 3 perfiles
    const projDash = ck.PathEffect.MakeDash([4, 5], 0);
    paint.setStrokeWidth(1.0);
    paint.setColor(skiaColor(ck, palette.gridMajor));
    paint.setPathEffect(projDash);
    canvas.drawLine(secBounds.maxX, yTopScreen, widthPx - 14, yTopScreen, paint);
    canvas.drawLine(secBounds.maxX, yBotScreen, widthPx - 14, yBotScreen, paint);
    if (yNeutral !== null && yNeutral >= 20 && yNeutral <= heightPx - 20) {
      paint.setColor(skiaColor(ck, [244, 63, 94, 0.55]));
      canvas.drawLine(sectionSplitX, yNeutral, widthPx - 14, yNeutral, paint);
    }
    paint.setPathEffect(null);
    projDash.delete();

    // --- COLUMNA A: PERFIL DE DEFORMACIONES UNITARIAS (ε) ---
    const xStrainZero = sectionSplitX + colW * 0.52;
    const strainHalfSpan = colW * 0.36;
    const maxStrainScale = Math.max(0.006, Math.abs(Number.isFinite(tr.et) ? tr.et : 0.005), 0.0035);
    const strainToX = (eps: number) =>
      xStrainZero + ( Math.max(-maxStrainScale, Math.min(maxStrainScale, eps)) / maxStrainScale ) * strainHalfSpan;
    const compactProf = colW < 95;

    drawAlignedSkiaText(
      ck,
      canvas,
      compactProf ? 'ε' : '1. Deformaciones (ε)',
      sectionSplitX + colW * 0.5,
      14,
      fontSmallBold,
      textPrimaryPaint,
      'center',
      'top',
      { fill: palette.bgCard, stroke: palette.gridMajor, padX: compactProf ? 4 : 6, padY: 3 },
    );

    // Línea vertical base ε = 0
    paint.setStyle(ck.PaintStyle.Stroke);
    paint.setStrokeWidth(1.3);
    paint.setColor(skiaColor(ck, palette.axisLine));
    canvas.drawLine(xStrainZero, yTopScreen - 12, xStrainZero, yBotScreen + 12, paint);

    const epsTop = tr.c === -Infinity ? -tr.ey : 0.003;
    const epsBot =
      tr.c === Infinity
        ? 0.003
        : tr.c === -Infinity
          ? -tr.ey
          : 0.003 * ((tr.c - tr.sectionDepth) / tr.c);

    const xEpsTop = strainToX(epsTop);
    const xEpsBot = strainToX(epsBot);

    const strainPoly = new ck.Path();
    strainPoly.moveTo(xStrainZero, depthToScreenY(0));
    strainPoly.lineTo(xEpsTop, depthToScreenY(0));
    strainPoly.lineTo(xEpsBot, depthToScreenY(tr.sectionDepth));
    strainPoly.lineTo(xStrainZero, depthToScreenY(tr.sectionDepth));
    strainPoly.close();

    paint.setStyle(ck.PaintStyle.Fill);
    paint.setColor(skiaColor(ck, [56, 189, 248, 0.16]));
    canvas.drawPath(strainPoly, paint);
    paint.setStyle(ck.PaintStyle.Stroke);
    paint.setStrokeWidth(2.0);
    paint.setColor(skiaColor(ck, palette.designCurve));
    canvas.drawLine(xEpsTop, depthToScreenY(0), xEpsBot, depthToScreenY(tr.sectionDepth), paint);
    strainPoly.delete();

    // Etiquetas εcu y εt
    drawAlignedSkiaText(
      ck,
      canvas,
      compactProf ? `${epsTop.toFixed(3)}` : `εcu=${epsTop.toFixed(4)}`,
      xEpsTop,
      depthToScreenY(0) - 10,
      fontMono,
      textPrimaryPaint,
      'center',
      'middle',
    );
    if (Number.isFinite(tr.et)) {
      const yDt = depthToScreenY(tr.dt);
      const xEt = strainToX(-tr.et);
      paint.setStyle(ck.PaintStyle.Fill);
      paint.setColor(skiaColor(ck, tr.et >= 0.005 ? palette.okColor : palette.nominalCurve));
      canvas.drawCircle(xEt, yDt, 3.8, paint);
      drawAlignedSkiaText(
        ck,
        canvas,
        compactProf ? `${tr.et.toFixed(3)}` : `εt=${tr.et.toFixed(4)}`,
        xEt,
        yDt + 12,
        fontMonoBold,
        textPrimaryPaint,
        'center',
        'middle',
      );
    }

    // --- COLUMNA B: PERFIL DE ESFUERZOS (0.85 f'c y fsi) ---
    const xStressZero = sectionSplitX + colW * 1.46;
    const stressHalfSpan = colW * 0.36;

    drawAlignedSkiaText(
      ck,
      canvas,
      compactProf ? 'f' : '2. Esfuerzos (f)',
      sectionSplitX + colW * 1.5,
      14,
      fontSmallBold,
      textPrimaryPaint,
      'center',
      'top',
      { fill: palette.bgCard, stroke: palette.gridMajor, padX: compactProf ? 4 : 6, padY: 3 },
    );

    paint.setStyle(ck.PaintStyle.Stroke);
    paint.setStrokeWidth(1.3);
    paint.setColor(skiaColor(ck, palette.axisLine));
    canvas.drawLine(xStressZero, yTopScreen - 12, xStressZero, yBotScreen + 12, paint);

    // Bloque rectangular de Whitney 0.85 f'c
    if (tr.a > 0) {
      const blockW = stressHalfSpan * 0.55;
      const y0 = depthToScreenY(0);
      const ya = yWhitneyEnd;
      const rTop = Math.min(y0, ya);
      const rBot = Math.max(y0, ya);
      const wRect = ck.LTRBRect(xStressZero, rTop, xStressZero + blockW, rBot);

      paint.setStyle(ck.PaintStyle.Fill);
      paint.setColor(skiaColor(ck, palette.whitneyFill));
      canvas.drawRect(wRect, paint);
      paint.setStyle(ck.PaintStyle.Stroke);
      paint.setStrokeWidth(1.6);
      paint.setColor(skiaColor(ck, palette.whitneyStroke));
      canvas.drawRect(wRect, paint);

      if (!compactProf) {
        drawAlignedSkiaText(
          ck,
          canvas,
          "0.85f'c",
          xStressZero + blockW * 0.5,
          rTop - 9,
          fontMono,
          textPrimaryPaint,
          'center',
          'middle',
        );
      }
    }

    // Esfuerzos fsi en las capas de acero
    const maxFy = Math.max(420, ...tr.bars.map((b) => Math.abs(b.fsi)));
    for (const b of tr.bars) {
      const yb = depthToScreenY(b.di);
      const xEnd = xStressZero + (b.fsi / maxFy) * stressHalfSpan;
      const col: [number, number, number, number] =
        b.fsi >= 0 ? [251, 146, 60, 0.95] : [34, 197, 94, 0.95];
      drawSkiaArrow(ck, canvas, xStressZero, yb, xEnd, yb, col, 1.8, 6, 3);
    }

    // --- COLUMNA C: FUERZAS INTERNAS RESULTANTES (Cc y Fsi) ---
    const xForceZero = sectionSplitX + colW * 2.48;
    const forceHalfSpan = colW * 0.34;

    drawAlignedSkiaText(
      ck,
      canvas,
      compactProf ? 'F' : '3. Fuerzas (Cc, Fs)',
      sectionSplitX + colW * 2.5,
      14,
      fontSmallBold,
      textPrimaryPaint,
      'center',
      'top',
      { fill: palette.bgCard, stroke: palette.gridMajor, padX: compactProf ? 4 : 6, padY: 3 },
    );

    paint.setStyle(ck.PaintStyle.Stroke);
    paint.setStrokeWidth(1.3);
    paint.setColor(skiaColor(ck, palette.axisLine));
    canvas.drawLine(xForceZero, yTopScreen - 12, xForceZero, yBotScreen + 12, paint);

    // Agrupar barras por profundidad di similar (capas) para no superponer textos
    const layers: Array<{ di: number; Fsi: number }> = [];
    for (const b of tr.bars) {
      const existing = layers.find((l) => Math.abs(l.di - b.di) < 3);
      if (existing) existing.Fsi += b.Fsi;
      else layers.push({ di: b.di, Fsi: b.Fsi });
    }

    const maxForceScale = Math.max(10, tr.Cc, ...layers.map((l) => Math.abs(l.Fsi)));

    if (tr.Cc > 0.5) {
      const yCc = depthToScreenY(tr.concreteCentroidDepth);
      const lenCc = Math.max(16, (tr.Cc / maxForceScale) * forceHalfSpan);
      drawSkiaArrow(
        ck,
        canvas,
        xForceZero,
        yCc,
        xForceZero + lenCc,
        yCc,
        palette.whitneyStroke,
        2.5,
        8,
        4,
      );
      drawAlignedSkiaText(
        ck,
        canvas,
        `Cc=${formatForce(tr.Cc, input.unitSystem, 0)}`,
        xForceZero + lenCc * 0.5,
        yCc - 10,
        fontMonoBold,
        textPrimaryPaint,
        'center',
        'middle',
      );
    }

    for (const lay of layers) {
      if (Math.abs(lay.Fsi) < 0.2) continue;
      const yL = depthToScreenY(lay.di);
      const dir = lay.Fsi >= 0 ? 1 : -1;
      const lenF = Math.max(14, (Math.abs(lay.Fsi) / maxForceScale) * forceHalfSpan);
      const col: [number, number, number, number] =
        lay.Fsi >= 0 ? [245, 158, 11, 0.95] : [34, 197, 94, 0.95];
      drawSkiaArrow(ck, canvas, xForceZero, yL, xForceZero + dir * lenF, yL, col, 2.0, 7, 3.4);
      drawAlignedSkiaText(
        ck,
        canvas,
        formatForce(lay.Fsi, input.unitSystem, 0),
        xForceZero + dir * (lenF + 4),
        yL,
        fontMono,
        textPrimaryPaint,
        dir > 0 ? 'left' : 'right',
        'middle',
      );
    }

    // Resumen inferior de equilibrio en el panel de perfiles
    const summaryStr = `φ = ${tr.phi.toFixed(3)}  |  φPn = ${formatForce(tr.phiPn, input.unitSystem)}  |  φMn = ${formatMoment(tr.phiMn, input.unitSystem)}`;
    drawAlignedSkiaText(
      ck,
      canvas,
      summaryStr,
      sectionSplitX + profWidth * 0.5,
      heightPx - 16,
      fontMonoBold,
      textPrimaryPaint,
      'center',
      'middle',
      { fill: palette.bgCard, stroke: palette.designCurve, padX: 9, padY: 5, radius: 5 },
    );
  }

  textPrimaryPaint.delete();
  textMutedPaint.delete();
  paint.delete();
  concretePath.delete();
  fontTitle.delete();
  fontSmall.delete();
  fontSmallBold.delete();
  fontMono.delete();
  fontMonoBold.delete();
}
