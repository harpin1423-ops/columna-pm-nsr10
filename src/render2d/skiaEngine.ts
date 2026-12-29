import CanvasKitInit, {
  type Canvas,
  type CanvasKit,
  type Font,
  type Paint,
  type Surface,
  type Typeface,
} from 'canvaskit-wasm';

export interface SkiaThemePalette {
  isDark: boolean;
  bgCanvas: [number, number, number, number];
  bgCard: [number, number, number, number];
  gridMinor: [number, number, number, number];
  gridMajor: [number, number, number, number];
  axisLine: [number, number, number, number];
  textPrimary: [number, number, number, number];
  textMuted: [number, number, number, number];
  concreteFill: [number, number, number, number];
  concreteStroke: [number, number, number, number];
  coreFill: [number, number, number, number];
  tieStroke: [number, number, number, number];
  rebarFill: [number, number, number, number];
  rebarStroke: [number, number, number, number];
  rebarSelected: [number, number, number, number];
  rebarInvalid: [number, number, number, number];
  whitneyFill: [number, number, number, number];
  whitneyStroke: [number, number, number, number];
  neutralAxis: [number, number, number, number];
  nominalCurve: [number, number, number, number];
  designCurve: [number, number, number, number];
  designFill: [number, number, number, number];
  transitionFill: [number, number, number, number];
  dimColor: [number, number, number, number];
  okColor: [number, number, number, number];
  errColor: [number, number, number, number];
  snapColor: [number, number, number, number];
}

export const DARK_SKIA_PALETTE: SkiaThemePalette = {
  isDark: true,
  bgCanvas: [13, 17, 23, 1.0],
  bgCard: [22, 27, 36, 0.94],
  gridMinor: [38, 46, 61, 0.45],
  gridMajor: [56, 68, 89, 0.72],
  axisLine: [110, 130, 160, 0.9],
  textPrimary: [234, 240, 248, 1.0],
  textMuted: [148, 163, 184, 1.0],
  concreteFill: [42, 50, 62, 1.0],
  concreteStroke: [148, 163, 184, 1.0],
  coreFill: [52, 62, 77, 0.65],
  tieStroke: [56, 189, 248, 0.95],
  rebarFill: [226, 232, 240, 1.0],
  rebarStroke: [15, 23, 42, 1.0],
  rebarSelected: [250, 204, 21, 1.0],
  rebarInvalid: [239, 68, 68, 1.0],
  whitneyFill: [249, 115, 22, 0.28],
  whitneyStroke: [251, 146, 60, 0.95],
  neutralAxis: [244, 63, 94, 0.98],
  nominalCurve: [245, 158, 11, 1.0],
  designCurve: [14, 165, 233, 1.0],
  designFill: [14, 165, 233, 0.12],
  transitionFill: [234, 179, 8, 0.14],
  dimColor: [148, 163, 184, 0.92],
  okColor: [34, 197, 94, 1.0],
  errColor: [239, 68, 68, 1.0],
  snapColor: [34, 211, 238, 0.95],
};

export const LIGHT_SKIA_PALETTE: SkiaThemePalette = {
  isDark: false,
  bgCanvas: [248, 250, 252, 1.0],
  bgCard: [255, 255, 255, 0.95],
  gridMinor: [226, 232, 240, 0.8],
  gridMajor: [203, 213, 225, 0.95],
  axisLine: [100, 116, 139, 0.95],
  textPrimary: [15, 23, 42, 1.0],
  textMuted: [71, 85, 105, 1.0],
  concreteFill: [218, 224, 232, 1.0],
  concreteStroke: [51, 65, 85, 1.0],
  coreFill: [203, 213, 225, 0.55],
  tieStroke: [2, 132, 199, 0.95],
  rebarFill: [30, 41, 59, 1.0],
  rebarStroke: [15, 23, 42, 1.0],
  rebarSelected: [217, 119, 6, 1.0],
  rebarInvalid: [220, 38, 38, 1.0],
  whitneyFill: [234, 88, 12, 0.22],
  whitneyStroke: [234, 88, 12, 0.95],
  neutralAxis: [225, 29, 72, 0.98],
  nominalCurve: [217, 119, 6, 1.0],
  designCurve: [2, 132, 199, 1.0],
  designFill: [2, 132, 199, 0.11],
  transitionFill: [202, 138, 4, 0.14],
  dimColor: [71, 85, 105, 0.95],
  okColor: [22, 163, 74, 1.0],
  errColor: [220, 38, 38, 1.0],
  snapColor: [8, 145, 178, 0.95],
};

export interface SkiaBundle {
  ck: CanvasKit;
  sansRegular: Typeface;
  sansBold: Typeface;
  monoRegular: Typeface;
  monoBold: Typeface;
}

let skiaPromise: Promise<SkiaBundle> | null = null;

async function fetchFontBuffer(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`No se pudo cargar fuente Skia: ${url}`);
  }
  return res.arrayBuffer();
}

/**
 * Inicializa el motor vectorial Skia CanvasKit (WASM + GPU WebGL2) y las tipografías TrueType con soporte Unicode completo.
 */
export function getSkiaBundle(): Promise<SkiaBundle> {
  if (skiaPromise) return skiaPromise;

  skiaPromise = (async () => {
    const initFn =
      typeof CanvasKitInit === 'function'
        ? CanvasKitInit
        : (CanvasKitInit as unknown as { default: typeof CanvasKitInit }).default;

    const [ck, sansBuf, sansBoldBuf, monoBuf, monoBoldBuf] = await Promise.all([
      initFn({
        locateFile: (file: string) => `${import.meta.env.BASE_URL}wasm/${file}`,
      }),
      fetchFontBuffer(`${import.meta.env.BASE_URL}fonts/DejaVuSans.ttf`),
      fetchFontBuffer(`${import.meta.env.BASE_URL}fonts/DejaVuSans-Bold.ttf`),
      fetchFontBuffer(`${import.meta.env.BASE_URL}fonts/DejaVuSansMono.ttf`),
      fetchFontBuffer(`${import.meta.env.BASE_URL}fonts/DejaVuSansMono-Bold.ttf`),
    ]);

    const sansRegular = ck.Typeface.MakeFreeTypeFaceFromData(sansBuf);
    const sansBold = ck.Typeface.MakeFreeTypeFaceFromData(sansBoldBuf);
    const monoRegular = ck.Typeface.MakeFreeTypeFaceFromData(monoBuf);
    const monoBold = ck.Typeface.MakeFreeTypeFaceFromData(monoBoldBuf);

    if (!sansRegular || !sansBold || !monoRegular || !monoBold) {
      throw new Error('Error creando Typefaces FreeType en Skia CanvasKit.');
    }

    return {
      ck,
      sansRegular,
      sansBold,
      monoRegular,
      monoBold,
    };
  })();

  return skiaPromise;
}

/**
 * Crea una superficie Skia acelerada por GPU (WebGL2/WebGL1) con respaldo automático a superficie raster WASM.
 */
export function createSkiaCanvasSurface(
  ck: CanvasKit,
  canvasEl: HTMLCanvasElement,
): { surface: Surface; backend: 'WebGL GPU' | 'Skia WASM SW' } {
  const glSurface = ck.MakeWebGLCanvasSurface(canvasEl, undefined, {
    antialias: 1,
    majorVersion: 2,
    preserveDrawingBuffer: 1,
  });
  if (glSurface) {
    return { surface: glSurface, backend: 'WebGL GPU' };
  }
  const swSurface = ck.MakeSWCanvasSurface(canvasEl);
  if (!swSurface) {
    throw new Error('No fue posible inicializar la superficie Skia en el elemento canvas.');
  }
  return { surface: swSurface, backend: 'Skia WASM SW' };
}

export function skiaColor(ck: CanvasKit, rgba: [number, number, number, number]) {
  return ck.Color(rgba[0], rgba[1], rgba[2], rgba[3]);
}

export function makeFont(ck: CanvasKit, typeface: Typeface, sizePx: number): Font {
  const font = new ck.Font(typeface, sizePx);
  font.setSubpixel(true);
  font.setLinearMetrics(true);
  return font;
}

/**
 * Mide el ancho exacto en píxeles de una cadena Unicode usando los avances de glifos reales de Skia.
 */
export function measureSkiaText(font: Font, text: string): number {
  if (!text) return 0;
  const codePointCount = Array.from(text).length;
  const glyphIds = font.getGlyphIDs(text, codePointCount);
  const widths = font.getGlyphWidths(glyphIds);
  let total = 0;
  for (let i = 0; i < widths.length; i++) {
    total += widths[i] ?? 0;
  }
  return total;
}

export function drawAlignedSkiaText(
  ck: CanvasKit,
  canvas: Canvas,
  text: string,
  x: number,
  y: number,
  font: Font,
  paint: Paint,
  alignH: 'left' | 'center' | 'right' = 'left',
  alignV: 'baseline' | 'middle' | 'top' = 'baseline',
  pillBg?: {
    fill: [number, number, number, number];
    stroke?: [number, number, number, number];
    padX?: number;
    padY?: number;
    radius?: number;
  },
): { left: number; top: number; width: number; height: number } {
  const w = measureSkiaText(font, text);
  const size = font.getSize();
  const drawX = alignH === 'center' ? x - w / 2 : alignH === 'right' ? x - w : x;
  const baselineY =
    alignV === 'middle' ? y + size * 0.35 : alignV === 'top' ? y + size * 0.85 : y;

  const boxTop = baselineY - size * 0.85;
  const boxHeight = size * 1.15;

  if (pillBg) {
    const px = pillBg.padX ?? 5;
    const py = pillBg.padY ?? 3;
    const r = pillBg.radius ?? 4;
    const rrect = ck.RRectXY(
      ck.LTRBRect(drawX - px, boxTop - py, drawX + w + px, boxTop + boxHeight + py),
      r,
      r,
    );
    const bgPaint = new ck.Paint();
    bgPaint.setAntiAlias(true);
    bgPaint.setStyle(ck.PaintStyle.Fill);
    bgPaint.setColor(skiaColor(ck, pillBg.fill));
    canvas.drawRRect(rrect, bgPaint);

    if (pillBg.stroke) {
      bgPaint.setStyle(ck.PaintStyle.Stroke);
      bgPaint.setStrokeWidth(1);
      bgPaint.setColor(skiaColor(ck, pillBg.stroke));
      canvas.drawRRect(rrect, bgPaint);
    }
    bgPaint.delete();
  }

  canvas.drawText(text, drawX, baselineY, paint, font);
  return { left: drawX, top: boxTop, width: w, height: boxHeight };
}

/**
 * Dibuja flecha vectorial con punta triangular rellena.
 */
export function drawSkiaArrow(
  ck: CanvasKit,
  canvas: Canvas,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rgba: [number, number, number, number],
  strokeWidth = 1.6,
  headLen = 8,
  headHalfWidth = 3.8,
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) return;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;

  const paint = new ck.Paint();
  paint.setAntiAlias(true);
  paint.setColor(skiaColor(ck, rgba));
  paint.setStyle(ck.PaintStyle.Stroke);
  paint.setStrokeWidth(strokeWidth);
  canvas.drawLine(x1, y1, x2 - ux * (headLen * 0.65), y2 - uy * (headLen * 0.65), paint);

  const headPath = new ck.Path();
  headPath.moveTo(x2, y2);
  headPath.lineTo(x2 - ux * headLen + px * headHalfWidth, y2 - uy * headLen + py * headHalfWidth);
  headPath.lineTo(x2 - ux * headLen - px * headHalfWidth, y2 - uy * headLen - py * headHalfWidth);
  headPath.close();

  paint.setStyle(ck.PaintStyle.Fill);
  canvas.drawPath(headPath, paint);

  headPath.delete();
  paint.delete();
}

/**
 * Dibuja cota de ingeniería (líneas de extensión + línea de cota con trazos arquitectónicos + etiqueta).
 */
export function drawSkiaDimension(
  ck: CanvasKit,
  canvas: Canvas,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  offsetPx: number,
  label: string,
  font: Font,
  palette: SkiaThemePalette,
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 4) return;

  const ux = dx / len;
  const uy = dy / len;
  // Normal unitaria hacia afuera
  const nx = -uy;
  const ny = ux;

  const d1x = x1 + nx * offsetPx;
  const d1y = y1 + ny * offsetPx;
  const d2x = x2 + nx * offsetPx;
  const d2y = y2 + ny * offsetPx;

  const signOff = offsetPx >= 0 ? 1 : -1;
  const extGap = 4 * signOff;
  const extOver = 5 * signOff;

  const paint = new ck.Paint();
  paint.setAntiAlias(true);
  paint.setStyle(ck.PaintStyle.Stroke);
  paint.setStrokeWidth(1.1);
  paint.setColor(skiaColor(ck, palette.dimColor));

  // Líneas de extensión
  canvas.drawLine(x1 + nx * extGap, y1 + ny * extGap, d1x + nx * extOver, d1y + ny * extOver, paint);
  canvas.drawLine(x2 + nx * extGap, y2 + ny * extGap, d2x + nx * extOver, d2y + ny * extOver, paint);

  // Línea principal de cota
  canvas.drawLine(d1x, d1y, d2x, d2y, paint);

  // Ticks arquitectónicos a 45° en ambos extremos
  const tickLen = 4.5;
  const tx = (ux + nx) * tickLen * 0.707;
  const ty = (uy + ny) * tickLen * 0.707;
  paint.setStrokeWidth(1.5);
  canvas.drawLine(d1x - tx, d1y - ty, d1x + tx, d1y + ty, paint);
  canvas.drawLine(d2x - tx, d2y - ty, d2x + tx, d2y + ty, paint);

  // Texto anclado en el punto medio
  const mx = 0.5 * (d1x + d2x);
  const my = 0.5 * (d1y + d2y);
  const textPaint = new ck.Paint();
  textPaint.setAntiAlias(true);
  textPaint.setColor(skiaColor(ck, palette.textPrimary));

  drawAlignedSkiaText(ck, canvas, label, mx, my, font, textPaint, 'center', 'middle', {
    fill: palette.bgCanvas,
    stroke: palette.gridMajor,
    padX: 5,
    padY: 2,
    radius: 3,
  });

  textPaint.delete();
  paint.delete();
}

/**
 * Dibuja sombreado diagonal (hatch vectorial) recortado dentro de un Path de Skia.
 */
export function drawClippedHatch(
  ck: CanvasKit,
  canvas: Canvas,
  clipPath: InstanceType<CanvasKit['Path']>,
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  spacingPx: number,
  angleDeg: number,
  rgba: [number, number, number, number],
  strokeWidth = 1.0,
) {
  canvas.save();
  canvas.clipPath(clipPath, ck.ClipOp.Intersect, true);

  const cx = 0.5 * (bounds.minX + bounds.maxX);
  const cy = 0.5 * (bounds.minY + bounds.maxY);
  const diag = Math.hypot(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) * 0.75;

  const rad = (angleDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const nx = -sinA;
  const ny = cosA;

  const paint = new ck.Paint();
  paint.setAntiAlias(true);
  paint.setStyle(ck.PaintStyle.Stroke);
  paint.setStrokeWidth(strokeWidth);
  paint.setColor(skiaColor(ck, rgba));

  const step = Math.max(4, spacingPx);
  for (let d = -diag; d <= diag; d += step) {
    const px = cx + nx * d;
    const py = cy + ny * d;
    canvas.drawLine(
      px - cosA * diag,
      py - sinA * diag,
      px + cosA * diag,
      py + sinA * diag,
      paint,
    );
  }

  paint.delete();
  canvas.restore();
}

/**
 * Renderiza cualquier escena vectorial Skia en una superficie fuera de pantalla de alta resolución (>= 300 DPI)
 * y devuelve los bytes PNG listos para incrustar en pdf-lib o descargar.
 */
export async function renderSkiaOffscreenPng(
  widthPx: number,
  heightPx: number,
  drawCallback: (bundle: SkiaBundle, canvas: Canvas, w: number, h: number) => void,
): Promise<Uint8Array> {
  const bundle = await getSkiaBundle();
  const surface = bundle.ck.MakeSurface(widthPx, heightPx);
  if (!surface) {
    throw new Error('No se pudo crear superficie offscreen Skia para exportación de alta resolución.');
  }
  try {
    const canvas = surface.getCanvas();
    drawCallback(bundle, canvas, widthPx, heightPx);
    surface.flush();
    const img = surface.makeImageSnapshot();
    const bytes = img.encodeToBytes(bundle.ck.ImageFormat.PNG, 100);
    img.delete();
    if (!bytes) {
      throw new Error('Fallo al codificar PNG desde superficie Skia.');
    }
    return bytes;
  } finally {
    surface.delete();
  }
}
