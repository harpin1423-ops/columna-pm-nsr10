import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { getBarById, type RebarSpec } from '../data/nsr10Bars';
import { getEffectiveDims } from '../core/rebarLayout';
import type { ProjectSaveFile } from '../core/store';
import type {
  FullAnalysisOutput,
  MaterialProps,
  PlacedBar,
  ProjectMetadata,
  SectionGeometry,
  UnitSystem,
} from '../core/types';
import {
  formatArea,
  formatForce,
  formatLength,
  formatMoment,
  formatStress,
  getUnitLabels,
  toDisplayForce,
  toDisplayLength,
  toDisplayMoment,
} from '../core/units';
import { computeDefaultDiagramDomain, drawInteractionDiagramScene } from '../render2d/diagramScene';
import { computeDefaultSectionTransform, drawSectionScene } from '../render2d/sectionScene';
import { renderSkiaOffscreenPng } from '../render2d/skiaEngine';
import { render3DSnapshotsForReport } from '../render3d/scene3dBuilder';
import { buildStepDerivationsLatex, renderLatex } from './StepByStepPanel';

export interface SteelTakeoffSummary {
  rows: Array<{
    barId: string;
    designation: string;
    bundleCount: number;
    xMm: number;
    yMm: number;
    dbMm: number;
    areaMm2: number;
    massKgPerM: number;
    totalMassKg: number;
  }>;
  longitudinalKgPerM: number;
  longitudinalTotalKg: number;
  transverseCount: number;
  transverseUnitLengthM: number;
  transverseKgPerM: number;
  transverseTotalKg: number;
  grandTotalKg: number;
}

/**
 * Calcula el despiece y cantidades exactas de acero longitudinal y transversal (kg/m y kg totales en altura L).
 */
export function computeSteelTakeoff(
  geometry: SectionGeometry,
  bars: PlacedBar[],
  analysis: FullAnalysisOutput,
  catalog: RebarSpec[],
): SteelTakeoffSummary {
  const Lm = geometry.L / 1000;
  let longitudinalKgPerM = 0;

  const rows = bars.map((b) => {
    const spec = getBarById(b.barId, catalog);
    const areaMm2 = spec.area * b.bundleCount;
    const massKgPerM = spec.mass * b.bundleCount;
    const totalMassKg = massKgPerM * Lm;
    longitudinalKgPerM += massKgPerM;
    return {
      barId: b.id,
      designation: b.bundleCount > 1 ? `${b.bundleCount}×${spec.label}` : spec.label,
      bundleCount: b.bundleCount,
      xMm: b.x,
      yMm: b.y,
      dbMm: spec.db,
      areaMm2,
      massKgPerM,
      totalMassKg,
    };
  });

  const tieSpec = getBarById(geometry.tieBarId, catalog);
  const det = analysis.detailing;
  const hookExtraM = (2 * Math.max(75, 6 * det.dbTie)) / 1000;

  let transverseCount = 0;
  let transverseUnitLengthM = 0;
  let transverseTotalKg = 0;

  if (geometry.shape === 'circular' && geometry.transverseType === 'spiral') {
    const turns = geometry.L / Math.max(25, geometry.tieSpacing);
    const circumferenceM = (2 * Math.PI * det.outerRadius) / 1000;
    const pitchM = geometry.tieSpacing / 1000;
    const turnLen = Math.hypot(circumferenceM, pitchM);
    transverseCount = Math.ceil(turns);
    transverseUnitLengthM = turnLen;
    // +1.5 vueltas de anclaje en cada extremo según NSR-10 C.7.10.4.4
    const totalSpiralLenM = (turns + 3.0) * turnLen;
    transverseTotalKg = totalSpiralLenM * tieSpec.mass;
  } else {
    transverseCount = Math.floor(geometry.L / Math.max(30, geometry.tieSpacing)) + 1;
    const perimM =
      geometry.shape === 'circular'
        ? (2 * Math.PI * det.outerRadius) / 1000 + hookExtraM
        : (2 * (det.outerWidth + det.outerHeight)) / 1000 + hookExtraM;
    let crosstiesLenM = 0;
    for (const ct of det.crossties) {
      crosstiesLenM += Math.hypot(ct.x2 - ct.x1, ct.y2 - ct.y1) / 1000 + hookExtraM;
    }
    transverseUnitLengthM = perimM + crosstiesLenM;
    transverseTotalKg = transverseCount * transverseUnitLengthM * tieSpec.mass;
  }

  const longitudinalTotalKg = longitudinalKgPerM * Lm;
  const transverseKgPerM = Lm > 0 ? transverseTotalKg / Lm : 0;

  return {
    rows,
    longitudinalKgPerM,
    longitudinalTotalKg,
    transverseCount,
    transverseUnitLengthM,
    transverseKgPerM,
    transverseTotalKg,
    grandTotalKg: longitudinalTotalKg + transverseTotalKg,
  };
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Exporta todos los puntos de las curvas uniaxiales (+Mx, -Mx, +My, -My) en CSV compatible con Excel (UTF-8 con BOM).
 */
export function downloadDiagramCsvExcel(
  analysis: FullAnalysisOutput,
  unitSystem: UnitSystem,
  elementName: string,
) {
  const u = getUnitLabels(unitSystem);
  const header = [
    'Eje',
    'Rama',
    'Indice',
    `c (${u.length})`,
    `a (${u.length})`,
    `Cc (${u.force})`,
    `Pn (${u.force})`,
    `Mn (${u.moment})`,
    'epsilon_t',
    'Zona_NSR10',
    'phi',
    `phi_Pn_sin_tope (${u.force})`,
    `phi_Pn_diseno (${u.force})`,
    `phi_Mn_diseno (${u.moment})`,
    'Punto_Notable',
  ].join(',');

  const lines: string[] = [header];
  const pushBranch = (
    axisName: string,
    branchName: string,
    pts: FullAnalysisOutput['diagramX']['positiveBranch'],
  ) => {
    for (const p of pts) {
      const cStr =
        p.c === Infinity
          ? 'INF'
          : p.c === -Infinity
            ? '-INF'
            : toDisplayLength(p.c, unitSystem).toFixed(3);
      lines.push(
        [
          axisName,
          branchName,
          p.index,
          cStr,
          toDisplayLength(p.a, unitSystem).toFixed(3),
          toDisplayForce(p.Cc, unitSystem).toFixed(3),
          toDisplayForce(p.Pn, unitSystem).toFixed(3),
          toDisplayMoment(p.Mn, unitSystem).toFixed(3),
          Number.isFinite(p.et) ? p.et.toFixed(6) : 'INF',
          p.zone,
          p.phi.toFixed(4),
          toDisplayForce(p.phiPnRaw, unitSystem).toFixed(3),
          toDisplayForce(p.phiPn, unitSystem).toFixed(3),
          toDisplayMoment(p.phiMn, unitSystem).toFixed(3),
          p.notableKey ?? '',
        ].join(','),
      );
    }
  };

  pushBranch('Mx', '+Mx', analysis.diagramX.positiveBranch);
  pushBranch('Mx', '-Mx', analysis.diagramX.negativeBranch);
  pushBranch('My', '+My', analysis.diagramY.positiveBranch);
  pushBranch('My', '-My', analysis.diagramY.negativeBranch);

  // BOM UTF-8 para apertura directa en Microsoft Excel
  const csvContent = '\uFEFF' + lines.join('\r\n');
  const safeName = elementName.replace(/[^a-zA-Z0-9_-]+/g, '_');
  triggerBlobDownload(
    new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }),
    `Diagrama_Interaccion_${safeName}.csv`,
  );
}

/**
 * Descarga el archivo JSON completo del proyecto para respaldo y recarga posterior.
 */
export function downloadProjectJson(project: ProjectSaveFile) {
  const safeName = project.metadata.elementName.replace(/[^a-zA-Z0-9_-]+/g, '_');
  const jsonStr = JSON.stringify(project, null, 2);
  triggerBlobDownload(
    new Blob([jsonStr], { type: 'application/json;charset=utf-8;' }),
    `Proyecto_Columna_NSR10_${safeName}.json`,
  );
}

/**
 * Renderiza los gráficos vectoriales Skia en alta resolución (>= 300 DPI: 2400×1560 px)
 * y las capturas 3D para los reportes PDF e HTML imprimible.
 */
export async function generateHighResReportAssets(params: {
  geometry: SectionGeometry;
  materials: MaterialProps;
  bars: PlacedBar[];
  analysis: FullAnalysisOutput;
  catalog: RebarSpec[];
  unitSystem: UnitSystem;
}) {
  const { geometry, bars, analysis, catalog, unitSystem } = params;
  const balTrace =
    analysis.diagramX.notablePositive.find((n) => n.key === 'balanced')?.stepTrace ??
    analysis.diagramX.notablePositive[0]?.stepTrace ??
    null;

  // 1. Sección transversal + perfiles de deformación/esfuerzo a 2400×1400 px (>300 DPI en ancho carta)
  const secW = 1200;
  const secH = 700;
  const scaleDpi = 2; // 2400 × 1400 píxeles reales
  const sectionPngBytes = await renderSkiaOffscreenPng(
    secW * scaleDpi,
    secH * scaleDpi,
    (bundle, canvas) => {
      canvas.save();
      canvas.scale(scaleDpi, scaleDpi);
      const tf = computeDefaultSectionTransform(secW, secH, geometry, true);
      drawSectionScene(bundle, canvas, secW, secH, tf, {
        geometry,
        bars,
        detailing: analysis.detailing,
        validations: analysis.validations,
        catalog,
        plasticCentroid: analysis.diagramX.plasticCentroid,
        trace: balTrace,
        activeAxis: 'X',
        activeSense: 'positive',
        showNeutralAxisOverlay: true,
        showProfiles: true,
        selectedBarIds: [],
        hoveredBarId: null,
        ghostBar: null,
        snapGuides: [],
        unitSystem,
        isDark: false,
      });
      canvas.restore();
    },
  );

  // 2. Diagrama de interacción Mx a 2400×1560 px (>300 DPI)
  const diagW = 1200;
  const diagH = 780;
  const diagramXPngBytes = await renderSkiaOffscreenPng(
    diagW * scaleDpi,
    diagH * scaleDpi,
    (bundle, canvas) => {
      canvas.save();
      canvas.scale(scaleDpi, scaleDpi);
      const dom = computeDefaultDiagramDomain(
        analysis.diagramX,
        analysis.loadChecks,
        unitSystem,
        true,
      );
      drawInteractionDiagramScene(bundle, canvas, diagW, diagH, dom, {
        diagram: analysis.diagramX,
        loadChecks: analysis.loadChecks,
        showFullSymmetric: true,
        activeSense: 'positive',
        selectedPoint: balTrace
          ? (analysis.diagramX.notablePositive.find((n) => n.key === 'balanced')?.point ?? null)
          : null,
        hoveredScreenPos: null,
        hoveredCurvePoint: null,
        unitSystem,
        isDark: false,
      });
      canvas.restore();
    },
  );

  // 3. Diagrama de interacción My a 2400×1560 px (>300 DPI)
  const diagramYPngBytes = await renderSkiaOffscreenPng(
    diagW * scaleDpi,
    diagH * scaleDpi,
    (bundle, canvas) => {
      canvas.save();
      canvas.scale(scaleDpi, scaleDpi);
      const dom = computeDefaultDiagramDomain(
        analysis.diagramY,
        analysis.loadChecks,
        unitSystem,
        true,
      );
      drawInteractionDiagramScene(bundle, canvas, diagW, diagH, dom, {
        diagram: analysis.diagramY,
        loadChecks: analysis.loadChecks,
        showFullSymmetric: true,
        activeSense: 'positive',
        selectedPoint:
          analysis.diagramY.notablePositive.find((n) => n.key === 'balanced')?.point ?? null,
        hoveredScreenPos: null,
        hoveredCurvePoint: null,
        unitSystem,
        isDark: false,
      });
      canvas.restore();
    },
  );

  // 4. Capturas 3D (Columna Armada + Superficie Biaxial)
  const snaps3D = await render3DSnapshotsForReport({
    geometry,
    bars,
    detailing: analysis.detailing,
    validations: analysis.validations,
    catalog,
    biaxialSurface: analysis.biaxialSurface,
    loadChecks: analysis.loadChecks,
    unitSystem,
  });

  const toDataUrl = (bytes: Uint8Array) => {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return `data:image/png;base64,${btoa(binary)}`;
  };

  return {
    sectionPngBytes,
    diagramXPngBytes,
    diagramYPngBytes,
    column3DPngBytes: snaps3D.columnPngBytes,
    biaxial3DPngBytes: snaps3D.biaxialPngBytes,
    sectionDataUrl: toDataUrl(sectionPngBytes),
    diagramXDataUrl: toDataUrl(diagramXPngBytes),
    diagramYDataUrl: toDataUrl(diagramYPngBytes),
    column3DDataUrl: snaps3D.columnDataUrl,
    biaxial3DDataUrl: snaps3D.biaxialDataUrl,
  };
}

/**
 * Genera y descarga la Memoria de Cálculo Estructural completa en PDF multipágina de alta resolución (>= 300 DPI)
 * usando pdf-lib + fontkit con fuentes TrueType Unicode (símbolos griegos φ, ε, β, ρ y tildes).
 */
export async function generateAndDownloadDetailedPdf(params: {
  metadata: ProjectMetadata;
  geometry: SectionGeometry;
  materials: MaterialProps;
  bars: PlacedBar[];
  analysis: FullAnalysisOutput;
  catalog: RebarSpec[];
  unitSystem: UnitSystem;
}) {
  const { metadata, geometry, materials, bars, analysis, catalog, unitSystem } = params;
  const u = getUnitLabels(unitSystem);
  const dims = getEffectiveDims(geometry);
  const takeoff = computeSteelTakeoff(geometry, bars, analysis, catalog);

  const [assets, regularFontBytes, boldFontBytes] = await Promise.all([
    generateHighResReportAssets(params),
    fetch(`${import.meta.env.BASE_URL}fonts/DejaVuSans.ttf`).then((r) => r.arrayBuffer()),
    fetch(`${import.meta.env.BASE_URL}fonts/DejaVuSans-Bold.ttf`).then((r) => r.arrayBuffer()),
  ]);

  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);
  pdfDoc.setTitle(`Memoria de Cálculo NSR-10 — ${metadata.elementName}`);
  pdfDoc.setAuthor(metadata.engineerName);
  pdfDoc.setSubject('Diagrama de Interacción P-M y Superficie Biaxial de Columna de Concreto Reforzado');

  const fontReg = await pdfDoc.embedFont(regularFontBytes);
  const fontBold = await pdfDoc.embedFont(boldFontBytes);

  const imgSection = await pdfDoc.embedPng(assets.sectionPngBytes);
  const imgDiagX = await pdfDoc.embedPng(assets.diagramXPngBytes);
  const imgDiagY = await pdfDoc.embedPng(assets.diagramYPngBytes);
  const imgCol3D = await pdfDoc.embedPng(assets.column3DPngBytes);
  const imgBiax3D = await pdfDoc.embedPng(assets.biaxial3DPngBytes);

  const PAGE_W = 612; // Carta 8.5 x 11 in (72 pt/in)
  const PAGE_H = 792;
  const MARGIN = 42;
  const CONTENT_W = PAGE_W - 2 * MARGIN;

  const cNavy = rgb(0.06, 0.14, 0.26);
  const cAccent = rgb(0.02, 0.45, 0.72);
  const cText = rgb(0.10, 0.14, 0.20);
  const cMuted = rgb(0.38, 0.44, 0.52);
  const cBorder = rgb(0.80, 0.84, 0.89);
  const cBgLight = rgb(0.95, 0.97, 0.99);
  const cOk = rgb(0.08, 0.55, 0.24);
  const cErr = rgb(0.80, 0.14, 0.14);

  const pages: PDFPage[] = [];
  let page = pdfDoc.addPage([PAGE_W, PAGE_H]);
  pages.push(page);
  let y = PAGE_H - MARGIN;

  const drawPageHeader = (p: PDFPage) => {
    p.drawRectangle({
      x: MARGIN,
      y: PAGE_H - 32,
      width: CONTENT_W,
      height: 18,
      color: cBgLight,
    });
    p.drawText(`${metadata.projectName}  |  ${metadata.elementName}`, {
      x: MARGIN + 6,
      y: PAGE_H - 26,
      size: 7.5,
      font: fontBold,
      color: cNavy,
    });
    p.drawText('MEMORIA DE CÁLCULO NSR-10 — TÍTULO C', {
      x: PAGE_W - MARGIN - 175,
      y: PAGE_H - 26,
      size: 7.5,
      font: fontReg,
      color: cMuted,
    });
    p.drawLine({
      start: { x: MARGIN, y: PAGE_H - 34 },
      end: { x: PAGE_W - MARGIN, y: PAGE_H - 34 },
      thickness: 0.7,
      color: cAccent,
    });
  };

  const newContentPage = () => {
    page = pdfDoc.addPage([PAGE_W, PAGE_H]);
    pages.push(page);
    drawPageHeader(page);
    y = PAGE_H - 52;
  };

  const ensureSpace = (neededPt: number) => {
    if (y - neededPt < MARGIN + 22) {
      newContentPage();
    }
  };

  const drawSectionHeading = (num: string, title: string) => {
    ensureSpace(34);
    y -= 8;
    page.drawRectangle({
      x: MARGIN,
      y: y - 18,
      width: CONTENT_W,
      height: 20,
      color: cNavy,
    });
    page.drawText(`${num}. ${title.toUpperCase()}`, {
      x: MARGIN + 8,
      y: y - 12,
      size: 9.5,
      font: fontBold,
      color: rgb(1, 1, 1),
    });
    y -= 28;
  };

  const drawParagraph = (text: string, size = 8.5, font: PDFFont = fontReg, color = cText) => {
    const words = text.split(' ');
    let line = '';
    const maxW = CONTENT_W - 4;
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(test, size) > maxW && line) {
        ensureSpace(size + 5);
        page.drawText(line, { x: MARGIN, y, size, font, color });
        y -= size + 4;
        line = w;
      } else {
        line = test;
      }
    }
    if (line) {
      ensureSpace(size + 6);
      page.drawText(line, { x: MARGIN, y, size, font, color });
      y -= size + 6;
    }
  };

  const drawTable = (headers: string[], colWidths: number[], rows: string[][], highlightLastColStatus = false) => {
    const rowH = 15;
    ensureSpace(rowH * 2 + 6);

    const drawHeaderRow = () => {
      page.drawRectangle({
        x: MARGIN,
        y: y - rowH + 3,
        width: CONTENT_W,
        height: rowH,
        color: rgb(0.14, 0.23, 0.36),
      });
      let cx = MARGIN + 4;
      headers.forEach((h, idx) => {
        page.drawText(h, {
          x: cx,
          y: y - 8,
          size: 7.3,
          font: fontBold,
          color: rgb(1, 1, 1),
        });
        cx += colWidths[idx]!;
      });
      y -= rowH;
    };

    drawHeaderRow();

    rows.forEach((r, rIdx) => {
      if (y - rowH < MARGIN + 22) {
        newContentPage();
        drawHeaderRow();
      }
      if (rIdx % 2 === 1) {
        page.drawRectangle({
          x: MARGIN,
          y: y - rowH + 3,
          width: CONTENT_W,
          height: rowH,
          color: cBgLight,
        });
      }
      page.drawLine({
        start: { x: MARGIN, y: y - rowH + 3 },
        end: { x: PAGE_W - MARGIN, y: y - rowH + 3 },
        thickness: 0.4,
        color: cBorder,
      });

      let cx = MARGIN + 4;
      r.forEach((cell, cIdx) => {
        let col = cText;
        let fnt = fontReg;
        if (highlightLastColStatus && cIdx === r.length - 1) {
          fnt = fontBold;
          col = cell.includes('NO') ? cErr : cOk;
        }
        const maxChars = Math.max(4, Math.floor((colWidths[cIdx]! - 4) / 4.1));
        const clipped = cell.length > maxChars ? `${cell.slice(0, maxChars - 1)}…` : cell;
        page.drawText(clipped, {
          x: cx,
          y: y - 8,
          size: 7.2,
          font: fnt,
          color: col,
        });
        cx += colWidths[cIdx]!;
      });
      y -= rowH;
    });
    y -= 8;
  };

  // ==================== PÁGINA 1: PORTADA E ÍNDICE ====================
  page.drawRectangle({
    x: MARGIN,
    y: PAGE_H - 150,
    width: CONTENT_W,
    height: 108,
    color: cNavy,
  });

  if (metadata.logoDataUrl && metadata.logoDataUrl.startsWith('data:image/png')) {
    try {
      const b64 = metadata.logoDataUrl.split(',')[1] ?? '';
      const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const logoImg = await pdfDoc.embedPng(raw);
      page.drawImage(logoImg, {
        x: PAGE_W - MARGIN - 86,
        y: PAGE_H - 136,
        width: 72,
        height: 72,
      });
    } catch {
      // Ignorar si el logo no es PNG válido
    }
  }

  page.drawText('MEMORIA DE CÁLCULO ESTRUCTURAL', {
    x: MARGIN + 16,
    y: PAGE_H - 76,
    size: 16,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  page.drawText('DIAGRAMA DE INTERACCIÓN P–M Y FLEXIÓN BIAXIAL DE COLUMNA (NSR-10)', {
    x: MARGIN + 16,
    y: PAGE_H - 98,
    size: 10,
    font: fontBold,
    color: rgb(0.55, 0.82, 0.98),
  });
  page.drawText(`Reglamento Colombiano de Construcción Sismo Resistente NSR-10 — Título C (${geometry.seismicCategory})`, {
    x: MARGIN + 16,
    y: PAGE_H - 118,
    size: 8.5,
    font: fontReg,
    color: rgb(0.85, 0.90, 0.95),
  });

  y = PAGE_H - 175;
  drawTable(
    ['Campo de Identificación del Proyecto', 'Detalle Registrado'],
    [185, CONTENT_W - 185],
    [
      ['Proyecto Estructural', metadata.projectName],
      ['Elemento Analizado', metadata.elementName],
      ['Ingeniero Calculista', metadata.engineerName],
      ['Firma / Consultora', metadata.companyName],
      ['Fecha de Emisión', metadata.date],
      ['Sistema de Unidades', unitSystem === 'SI' ? 'Sistema Internacional (kN, kN·m, MPa, mm)' : 'MKS Técnico (tf, tf·m, kgf/cm², cm)'],
    ],
  );

  // Vista previa en portada de la sección acotada + perfiles a 300+ DPI
  const coverImgH = 215;
  const coverImgW = (imgSection.width / imgSection.height) * coverImgH;
  page.drawImage(imgSection, {
    x: MARGIN + (CONTENT_W - Math.min(CONTENT_W, coverImgW)) / 2,
    y: y - coverImgH - 4,
    width: Math.min(CONTENT_W, coverImgW),
    height: coverImgH,
  });
  y -= coverImgH + 18;

  drawSectionHeading('0', 'Índice General del Reporte Técnico');
  const tocItems = [
    '1. Marco Normativo e Hipótesis Fundamentales (NSR-10 Título C)',
    '2. Propiedades de Materiales, Geometría y Plano Acotado de la Sección',
    '3. Despiece de Refuerzo Longitudinal, Estribos/Espiral y Cantidades de Acero (kg)',
    '4. Verificaciones Reglamentarias NSR-10 (Estado CUMPLE / NO CUMPLE)',
    '5. Diagramas de Interacción Uniaxiales Mx y My (Alta Resolución >= 300 DPI) y Puntos Notables',
    '6. Desarrollo Analítico Paso a Paso de los Puntos Notables',
    '7. Visualización Tridimensional de Armadura y Superficie Biaxial 3D (P–Mx–My)',
    '8. Verificación de Combinaciones de Carga (Método Radial Exacto vs. Método de Bresler)',
    '9. Tabla Completa de Puntos del Diagrama de Interacción y Conclusiones Técnicas',
  ];
  for (const item of tocItems) {
    drawParagraph(`•  ${item}`, 8.2, fontReg, cNavy);
  }

  // ==================== PÁGINA 2+: CONTENIDO TÉCNICO DETALLADO ====================
  newContentPage();
  drawSectionHeading('1', 'Marco Normativo e Hipótesis de Diseño (NSR-10 Título C)');
  drawParagraph(
    'El cálculo de resistencia nominal y de diseño a flexo-compresión se ejecuta en estricto cumplimiento del Reglamento Colombiano de Construcción Sismo Resistente NSR-10 (Título C, basado en ACI 318-08):',
  );
  drawParagraph(
    `• Compatibilidad de deformaciones (C.10.2.2): Las deformaciones unitarias en el refuerzo y en el concreto son directamente proporcionales a la distancia desde el eje neutro (hipótesis de Navier-Bernoulli).`,
  );
  drawParagraph(
    `• Deformación máxima del concreto (C.10.2.3): Se adopta εcu = ${materials.ecu.toFixed(4)} en la fibra extrema comprimida.`,
  );
  drawParagraph(
    `• Bloque rectangular equivalente de Whitney (C.10.2.7.1–C.10.2.7.3): Esfuerzo uniforme de 0.85·f'c sobre una zona de profundidad a = β1·c (con β1 = ${(analysis.diagramX.notablePositive[0]?.stepTrace.beta1 ?? 0.85).toFixed(3)} para f'c = ${materials.fc} MPa), descontando exactamente el área de concreto desplazada por las barras alojadas dentro de la zona comprimida.`,
  );
  drawParagraph(
    `• Relación constitutiva del acero (C.10.2.4): Elastoplástica perfecta con Es = ${formatStress(materials.Es, unitSystem, 0)} y fluencia fy = ${formatStress(materials.fy, unitSystem, 1)}. La resistencia a tracción del concreto se desprecia según C.10.2.5.`,
  );
  drawParagraph(
    `• Factores de reducción de resistencia φ (C.9.3.2): φ = ${geometry.transverseType === 'spiral' ? '0.75 (espiral)' : '0.65 (estribos)'} para secciones controladas por compresión (εt <= εy), φ = 0.90 para secciones controladas por tracción (εt >= 0.005) con interpolación lineal en transición, y corte horizontal en φPn,máx = ${geometry.transverseType === 'spiral' ? '0.85' : '0.80'}·φ·P0 según C.10.3.6.`,
  );

  drawSectionHeading('2', 'Propiedades de Materiales y Geometría de la Sección');
  drawTable(
    ['Parámetro Estructural', 'Valor Adoptado', 'Referencia NSR-10'],
    [220, 175, CONTENT_W - 395],
    [
      [
        'Tipo y dimensiones de sección',
        geometry.shape === 'circular'
          ? `Circular Ø D = ${formatLength(dims.D, unitSystem)}`
          : `${geometry.shape === 'square' ? 'Cuadrada' : 'Rectangular'} ${formatLength(dims.b, unitSystem)} × ${formatLength(dims.h, unitSystem)}`,
        'C.10.8 / C.21.6.1',
      ],
      ['Altura libre de columna (L)', formatLength(geometry.L, unitSystem), 'Vista 3D y despiece'],
      ['Área bruta de concreto (Ag)', formatArea(dims.Ag, unitSystem), 'C.2.2'],
      ['Área del núcleo confinado (Ach)', formatArea(dims.Ach, unitSystem), 'C.10.0 / C.21.6.4'],
      ['Recubrimiento libre al estribo/espiral (cc)', formatLength(geometry.cc, unitSystem), 'C.7.7.1(c)'],
      ["Resistencia del concreto (f'c)", formatStress(materials.fc, unitSystem), 'C.5.1'],
      ['Fluencia del acero longitudinal (fy)', formatStress(materials.fy, unitSystem), 'C.3.5.3'],
      ['Módulo de elasticidad del acero (Es)', formatStress(materials.Es, unitSystem, 0), 'C.8.5.2'],
      [
        'Centroide plástico (xpc, ypc)',
        `(${formatLength(analysis.diagramX.plasticCentroid.x, unitSystem)}, ${formatLength(analysis.diagramX.plasticCentroid.y, unitSystem)})`,
        'C.2.2',
      ],
    ],
  );

  drawSectionHeading('3', 'Despiece de Barras Longitudinales y Cantidades de Acero');
  drawTable(
    [
      'ID',
      'Barra',
      `x (${u.length})`,
      `y (${u.length})`,
      'Ø (mm)',
      `Área (${u.area})`,
      'Masa (kg/m)',
      'Total en L (kg)',
    ],
    [38, 62, 68, 68, 52, 76, 78, CONTENT_W - 442],
    takeoff.rows.map((r) => [
      r.barId,
      r.designation,
      toDisplayLength(r.xMm, unitSystem).toFixed(1),
      toDisplayLength(r.yMm, unitSystem).toFixed(1),
      r.dbMm.toFixed(1),
      formatArea(r.areaMm2, unitSystem).split(' ')[0]!,
      r.massKgPerM.toFixed(3),
      r.totalMassKg.toFixed(2),
    ]),
  );

  drawParagraph(
    `Resumen de Cantidades de Obra (L = ${(geometry.L / 1000).toFixed(2)} m): Acero longitudinal = ${takeoff.longitudinalKgPerM.toFixed(2)} kg/m (${takeoff.longitudinalTotalKg.toFixed(2)} kg) | Refuerzo transversal (${takeoff.transverseCount} und. de ${takeoff.transverseUnitLengthM.toFixed(2)} m) = ${takeoff.transverseKgPerM.toFixed(2)} kg/m (${takeoff.transverseTotalKg.toFixed(2)} kg) | MASA TOTAL DE ACERO = ${takeoff.grandTotalKg.toFixed(2)} kg.`,
    8.3,
    fontBold,
    cNavy,
  );

  drawSectionHeading('4', 'Verificaciones Reglamentarias NSR-10');
  drawTable(
    ['Numeral NSR-10', 'Requisito Evaluado', 'Valor Calculado', 'Límite Normativo', 'Estado'],
    [102, 148, 108, 104, CONTENT_W - 462],
    analysis.validations.items.map((v) => [
      v.clause.replace('NSR-10 ', ''),
      v.title,
      v.currentValue,
      v.limitValue,
      v.passed ? 'CUMPLE' : v.severity === 'warning' ? 'ADVERTENCIA' : 'NO CUMPLE',
    ]),
    true,
  );

  // ==================== DIAGRAMAS DE INTERACCIÓN ALTA RESOLUCIÓN ====================
  newContentPage();
  drawSectionHeading('5', 'Diagramas de Interacción Uniaxiales en Alta Resolución (300+ DPI)');
  const diagImgH = 275;
  const diagImgW = Math.min(CONTENT_W, (imgDiagX.width / imgDiagX.height) * diagImgH);
  page.drawImage(imgDiagX, {
    x: MARGIN + (CONTENT_W - diagImgW) / 2,
    y: y - diagImgH,
    width: diagImgW,
    height: diagImgH,
  });
  y -= diagImgH + 14;

  ensureSpace(diagImgH + 20);
  page.drawImage(imgDiagY, {
    x: MARGIN + (CONTENT_W - diagImgW) / 2,
    y: y - diagImgH,
    width: diagImgW,
    height: diagImgH,
  });
  y -= diagImgH + 14;

  // ==================== DESARROLLO PASO A PASO DE LOS PUNTOS NOTABLES ====================
  newContentPage();
  drawSectionHeading('6', 'Desarrollo Analítico Paso a Paso de los Puntos Notables (Eje X)');
  for (const nb of analysis.diagramX.notablePositive) {
    ensureSpace(95);
    const tr = nb.stepTrace;
    const cTxt =
      tr.c === Infinity
        ? '∞'
        : tr.c === -Infinity
          ? '-∞'
          : formatLength(tr.c, unitSystem);
    drawParagraph(`${nb.label} — [${nb.clause}]`, 9.2, fontBold, cAccent);
    drawParagraph(nb.description, 8.0, fontReg, cMuted);
    drawParagraph(
      `1) Eje neutro: c = ${cTxt}, Profundidad bloque Whitney: a = β1·c = ${formatLength(tr.a, unitSystem)} (β1 = ${tr.beta1.toFixed(3)}).`,
      8.1,
    );
    drawParagraph(
      `2) Concreto comprimido: Acomp = ${formatArea(tr.Acomp, unitSystem)}, Cc = 0.85·f'c·Acomp = ${formatForce(tr.Cc, unitSystem)}, Brazo = ${formatLength(tr.concreteLeverArm, unitSystem)}, Mc = ${formatMoment(tr.concreteMoment, unitSystem)}.`,
      8.1,
    );
    drawParagraph(
      `3) Acero longitudinal (${tr.bars.length} barras): ΣFsi = ${formatForce(tr.sumFsi, unitSystem)}, ΣMsi = ${formatMoment(tr.sumSteelMoment, unitSystem)}.`,
      8.1,
    );
    drawParagraph(
      `4) Equilibrio nominal y diseño: Pn = Cc + ΣFsi = ${formatForce(tr.Pn, unitSystem)}, Mn = ${formatMoment(tr.Mn, unitSystem)} | εt = ${Number.isFinite(tr.et) ? tr.et.toFixed(5) : '∞'} -> φ = ${tr.phi.toFixed(3)} | φPn = ${formatForce(tr.phiPn, unitSystem)}, φMn = ${formatMoment(tr.phiMn, unitSystem)}.`,
      8.2,
      fontBold,
      cNavy,
    );
    y -= 4;
  }

  // ==================== MODELO 3D Y SUPERFICIE BIAXIAL ====================
  newContentPage();
  drawSectionHeading('7', 'Modelo 3D de Armadura y Superficie de Interacción Biaxial 3D');
  const halfW = (CONTENT_W - 14) / 2;
  const snapH = (imgCol3D.height / imgCol3D.width) * halfW;
  ensureSpace(snapH + 25);
  page.drawImage(imgCol3D, {
    x: MARGIN,
    y: y - snapH,
    width: halfW,
    height: snapH,
  });
  page.drawImage(imgBiax3D, {
    x: MARGIN + halfW + 14,
    y: y - snapH,
    width: halfW,
    height: snapH,
  });
  y -= snapH + 18;

  // ==================== VERIFICACIÓN DE CARGAS ====================
  drawSectionHeading('8', 'Verificación de Combinaciones de Carga (Radial Exacto y Bresler)');
  if (analysis.loadChecks.length > 0) {
    drawTable(
      [
        'Comb.',
        `Pu (${u.force})`,
        `Mux (${u.moment})`,
        `Muy (${u.moment})`,
        'D/C Eje X',
        'D/C Eje Y',
        'D/C Biax. 3D',
        'D/C Bresler',
        'Estado',
      ],
      [54, 62, 62, 62, 54, 54, 62, 60, CONTENT_W - 470],
      analysis.loadChecks.map((lc) => [
        lc.loadId,
        toDisplayForce(lc.Pu, unitSystem).toFixed(1),
        toDisplayMoment(lc.Mux, unitSystem).toFixed(1),
        toDisplayMoment(lc.Muy, unitSystem).toFixed(1),
        lc.dcRatioX.toFixed(3),
        lc.dcRatioY.toFixed(3),
        lc.dcRatioBiaxialExact.toFixed(3),
        lc.dcRatioBresler.toFixed(3),
        lc.passesBiaxial ? 'CUMPLE' : 'NO CUMPLE',
      ]),
      true,
    );
  } else {
    drawParagraph('No se ingresaron combinaciones de carga mayoradas en el proyecto actual.');
  }

  // ==================== ANEXO: TABLA COMPLETA DE PUNTOS Y CONCLUSIONES ====================
  drawSectionHeading('9', 'Conclusiones Automáticas y Tabla de Puntos del Diagrama (+Mx)');
  const allLoadsPass = analysis.loadChecks.every((l) => l.passesBiaxial);
  const maxDc = analysis.loadChecks.reduce((m, l) => Math.max(m, l.dcRatioBiaxialExact), 0);
  drawParagraph(
    `CONCLUSIÓN DE DISEÑO: La sección ${metadata.elementName} con cuantía ρ = ${(analysis.validations.rho * 100).toFixed(2)} % ${analysis.validations.allPassed ? 'CUMPLE la totalidad de requisitos geométricos y de armado de la NSR-10' : 'PRESENTA OBSERVACIONES NORMATIVAS que deben corregirse'} y ${allLoadsPass ? `CUMPLE satisfactoriamente todas las combinaciones de carga evaluadas con relación D/C biaxial máxima de ${maxDc.toFixed(3)} <= 1.00.` : `NO CUMPLE para al menos una combinación de carga (D/C máx = ${maxDc.toFixed(3)} > 1.00).`}`,
    8.6,
    fontBold,
    analysis.validations.allPassed && allLoadsPass ? cOk : cErr,
  );
  if (metadata.notes) {
    drawParagraph(`Notas del Ingeniero: ${metadata.notes}`, 8.1, fontReg, cMuted);
  }

  // Muestreo representativo denso de la tabla de puntos (65 filas espaciadas + todos los notables) para anexo PDF
  const branchX = analysis.diagramX.positiveBranch;
  const sampled = branchX.filter(
    (pt, idx) => Boolean(pt.notableKey) || idx % 4 === 0 || idx === branchX.length - 1,
  );
  drawTable(
    [
      '#',
      `c (${u.length})`,
      `a (${u.length})`,
      `Pn (${u.force})`,
      `Mn (${u.moment})`,
      'εt',
      'φ',
      `φPn (${u.force})`,
      `φMn (${u.moment})`,
    ],
    [28, 62, 58, 66, 66, 56, 44, 72, CONTENT_W - 452],
    sampled.map((pt) => [
      String(pt.index),
      pt.c === Infinity ? '∞' : pt.c === -Infinity ? '-∞' : toDisplayLength(pt.c, unitSystem).toFixed(1),
      toDisplayLength(pt.a, unitSystem).toFixed(1),
      toDisplayForce(pt.Pn, unitSystem).toFixed(1),
      toDisplayMoment(pt.Mn, unitSystem).toFixed(1),
      Number.isFinite(pt.et) ? pt.et.toFixed(4) : '∞',
      pt.phi.toFixed(3),
      toDisplayForce(pt.phiPn, unitSystem).toFixed(1),
      toDisplayMoment(pt.phiMn, unitSystem).toFixed(1),
    ]),
  );

  // Numeración de páginas en el pie de todas las hojas
  pages.forEach((p, idx) => {
    p.drawLine({
      start: { x: MARGIN, y: 28 },
      end: { x: PAGE_W - MARGIN, y: 28 },
      thickness: 0.5,
      color: cBorder,
    });
    p.drawText(
      `Plataforma de Interacción de Columnas NSR-10  —  ${metadata.companyName}`,
      {
        x: MARGIN,
        y: 17,
        size: 7.2,
        font: fontReg,
        color: cMuted,
      },
    );
    p.drawText(`Página ${idx + 1} de ${pages.length}`, {
      x: PAGE_W - MARGIN - 64,
      y: 17,
      size: 7.2,
      font: fontBold,
      color: cNavy,
    });
  });

  const pdfBytes = await pdfDoc.save();
  const safeName = metadata.elementName.replace(/[^a-zA-Z0-9_-]+/g, '_');
  triggerBlobDownload(
    new Blob([pdfBytes], { type: 'application/pdf' }),
    `Memoria_NSR10_${safeName}.pdf`,
  );
}

/**
 * Genera y descarga/abre una Memoria Técnica HTML autocontenida e imprimible con KaTeX y gráficos de 300 DPI.
 */
export async function exportPrintableHtmlReport(params: {
  metadata: ProjectMetadata;
  geometry: SectionGeometry;
  materials: MaterialProps;
  bars: PlacedBar[];
  analysis: FullAnalysisOutput;
  catalog: RebarSpec[];
  unitSystem: UnitSystem;
}) {
  const { metadata, geometry, materials, bars, analysis, catalog, unitSystem } = params;
  const u = getUnitLabels(unitSystem);
  const takeoff = computeSteelTakeoff(geometry, bars, analysis, catalog);
  const assets = await generateHighResReportAssets(params);

  const notableBlocksHtml = analysis.diagramX.notablePositive
    .map((nb) => {
      const d = buildStepDerivationsLatex(
        nb.stepTrace,
        materials.fc,
        materials.fy,
        materials.Es,
        materials.ecu,
        geometry.shape,
        geometry.b,
        geometry.shape === 'square' ? geometry.b : geometry.h,
        geometry.D,
        geometry.transverseType,
        unitSystem,
      );
      return `
        <div class="card">
          <h4>${nb.label} <span class="badge">${nb.clause}</span></h4>
          <p class="muted">${nb.description}</p>
          <div class="eq">${renderLatex(d.step2.substituted + ' \\implies ' + d.step2.result)}</div>
          <div class="eq">${renderLatex(d.step5.general + ' \\implies ' + d.step5.result)}</div>
          <div class="eq">${renderLatex(d.step7.result)}</div>
        </div>
      `;
    })
    .join('\n');

  const fullTableRowsHtml = analysis.diagramX.positiveBranch
    .map(
      (pt) => `
      <tr>
        <td>${pt.index}</td>
        <td>${pt.c === Infinity ? '∞' : pt.c === -Infinity ? '-∞' : toDisplayLength(pt.c, unitSystem).toFixed(2)}</td>
        <td>${toDisplayLength(pt.a, unitSystem).toFixed(2)}</td>
        <td>${toDisplayForce(pt.Pn, unitSystem).toFixed(2)}</td>
        <td>${toDisplayMoment(pt.Mn, unitSystem).toFixed(2)}</td>
        <td>${Number.isFinite(pt.et) ? pt.et.toFixed(5) : '∞'}</td>
        <td>${pt.phi.toFixed(3)}</td>
        <td><strong>${toDisplayForce(pt.phiPn, unitSystem).toFixed(2)}</strong></td>
        <td><strong>${toDisplayMoment(pt.phiMn, unitSystem).toFixed(2)}</strong></td>
        <td>${pt.notableKey ?? ''}</td>
      </tr>`,
    )
    .join('');

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>Memoria de Cálculo NSR-10 — ${metadata.elementName}</title>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.21/dist/katex.min.css" />
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; max-width: 1020px; margin: 24px auto; padding: 0 20px; line-height: 1.5; }
    header { background: #0f2342; color: #fff; padding: 24px 28px; border-radius: 8px; display: flex; justify-content: space-between; align-items: center; }
    h1 { margin: 0 0 6px; font-size: 22px; }
    h2 { color: #0f2342; border-bottom: 2px solid #0284c7; padding-bottom: 6px; margin-top: 32px; font-size: 17px; }
    table { width: 100%; border-collapse: collapse; margin: 12px 0 20px; font-size: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
    th { background: #1e3a5f; color: #fff; }
    tr:nth-child(even) { background: #f8fafc; }
    .fig { width: 100%; border: 1px solid #cbd5e1; border-radius: 6px; margin: 10px 0; }
    .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
    .card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 12px 16px; margin-bottom: 12px; background: #f8fafc; page-break-inside: avoid; }
    .badge { background: #e0f2fe; color: #0369a1; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-family: monospace; }
    .ok { color: #15803d; font-weight: 700; }
    .err { color: #b91c1c; font-weight: 700; }
    .muted { color: #475569; font-size: 12px; margin: 4px 0; }
    @media print { .no-print { display: none; } body { margin: 0; } }
  </style>
</head>
<body>
  <div class="no-print" style="margin-bottom:14px; text-align:right;">
    <button onclick="window.print()" style="background:#0284c7;color:#fff;border:none;padding:8px 16px;border-radius:6px;cursor:pointer;font-weight:600;">Imprimir / Guardar como PDF</button>
  </div>
  <header>
    <div>
      <h1>MEMORIA DE CÁLCULO ESTRUCTURAL — NSR-10</h1>
      <div>${metadata.projectName} — <strong>${metadata.elementName}</strong></div>
      <div style="font-size:12px;opacity:0.85;margin-top:4px;">${metadata.engineerName} | ${metadata.companyName} | Fecha: ${metadata.date}</div>
    </div>
    ${metadata.logoDataUrl ? `<img src="${metadata.logoDataUrl}" alt="Logo" style="max-height:72px;border-radius:4px;background:#fff;padding:4px;" />` : ''}
  </header>

  <h2>1. Sección Transversal Acotada y Perfiles de Compatibilidad (300 DPI)</h2>
  <img class="fig" src="${assets.sectionDataUrl}" alt="Sección Transversal y Perfiles" />

  <h2>2. Despiece de Barras Longitudinales y Cantidades de Acero</h2>
  <table>
    <thead><tr><th>ID</th><th>Barra</th><th>x (${u.length})</th><th>y (${u.length})</th><th>Ø (mm)</th><th>Área (${u.area})</th><th>Masa (kg/m)</th><th>Masa en L (kg)</th></tr></thead>
    <tbody>
      ${takeoff.rows
        .map(
          (r) =>
            `<tr><td>${r.barId}</td><td>${r.designation}</td><td>${toDisplayLength(r.xMm, unitSystem).toFixed(1)}</td><td>${toDisplayLength(r.yMm, unitSystem).toFixed(1)}</td><td>${r.dbMm.toFixed(1)}</td><td>${formatArea(r.areaMm2, unitSystem)}</td><td>${r.massKgPerM.toFixed(3)}</td><td>${r.totalMassKg.toFixed(2)}</td></tr>`,
        )
        .join('')}
    </tbody>
  </table>
  <p><strong>Masa total longitudinal:</strong> ${takeoff.longitudinalTotalKg.toFixed(2)} kg (${takeoff.longitudinalKgPerM.toFixed(2)} kg/m) | <strong>Masa transversal:</strong> ${takeoff.transverseTotalKg.toFixed(2)} kg | <strong>Total Columna:</strong> ${takeoff.grandTotalKg.toFixed(2)} kg.</p>

  <h2>3. Verificaciones Reglamentarias NSR-10</h2>
  <table>
    <thead><tr><th>Numeral</th><th>Verificación</th><th>Calculado</th><th>Límite</th><th>Estado</th></tr></thead>
    <tbody>
      ${analysis.validations.items
        .map(
          (v) =>
            `<tr><td>${v.clause}</td><td>${v.title}</td><td>${v.currentValue}</td><td>${v.limitValue}</td><td class="${v.passed ? 'ok' : 'err'}">${v.passed ? 'CUMPLE' : 'NO CUMPLE'}</td></tr>`,
        )
        .join('')}
    </tbody>
  </table>

  <h2>4. Diagramas de Interacción Uniaxiales Mx y My</h2>
  <img class="fig" src="${assets.diagramXDataUrl}" alt="Diagrama Mx" />
  <img class="fig" src="${assets.diagramYDataUrl}" alt="Diagrama My" />

  <h2>5. Desarrollo Paso a Paso de los Puntos Notables (+Mx)</h2>
  ${notableBlocksHtml}

  <h2>6. Modelo 3D de Armadura y Superficie de Interacción Biaxial 3D</h2>
  <div class="grid2">
    <img class="fig" src="${assets.column3DDataUrl}" alt="Columna 3D" />
    <img class="fig" src="${assets.biaxial3DDataUrl}" alt="Superficie Biaxial 3D" />
  </div>

  <h2>7. Verificación de Combinaciones de Carga Mayoradas</h2>
  <table>
    <thead><tr><th>ID</th><th>Combinación</th><th>Pu (${u.force})</th><th>Mux (${u.moment})</th><th>Muy (${u.moment})</th><th>D/C Radial 3D</th><th>D/C Bresler</th><th>Estado</th></tr></thead>
    <tbody>
      ${analysis.loadChecks
        .map(
          (lc) =>
            `<tr><td>${lc.loadId}</td><td>${lc.name}</td><td>${toDisplayForce(lc.Pu, unitSystem).toFixed(1)}</td><td>${toDisplayMoment(lc.Mux, unitSystem).toFixed(1)}</td><td>${toDisplayMoment(lc.Muy, unitSystem).toFixed(1)}</td><td>${lc.dcRatioBiaxialExact.toFixed(3)}</td><td>${lc.dcRatioBresler.toFixed(3)}</td><td class="${lc.passesBiaxial ? 'ok' : 'err'}">${lc.passesBiaxial ? 'CUMPLE' : 'NO CUMPLE'}</td></tr>`,
        )
        .join('')}
    </tbody>
  </table>

  <h2>8. Anexo — Tabla Completa de Puntos del Diagrama (+Mx, ${analysis.diagramX.positiveBranch.length} puntos)</h2>
  <table>
    <thead><tr><th>#</th><th>c (${u.length})</th><th>a (${u.length})</th><th>Pn (${u.force})</th><th>Mn (${u.moment})</th><th>εt</th><th>φ</th><th>φPn (${u.force})</th><th>φMn (${u.moment})</th><th>Notable</th></tr></thead>
    <tbody>${fullTableRowsHtml}</tbody>
  </table>
</body>
</html>`;

  const safeName = metadata.elementName.replace(/[^a-zA-Z0-9_-]+/g, '_');
  triggerBlobDownload(
    new Blob([html], { type: 'text/html;charset=utf-8;' }),
    `Memoria_Imprimible_NSR10_${safeName}.html`,
  );
}
