import * as THREE from 'three';
import { Text as TroikaText } from 'troika-three-text';
import { getBarById, type RebarSpec } from '../data/nsr10Bars';
import { getEffectiveDims } from '../core/rebarLayout';
import type {
  BiaxialSurfaceMesh,
  LoadCheckResult,
  PlacedBar,
  SectionGeometry,
  TransverseDetailing,
  UnitSystem,
  ValidationSummary,
} from '../core/types';
import { formatForce, formatLength, getUnitLabels, toDisplayForce, toDisplayMoment } from '../core/units';

export type RenderStyle3D = 'xray' | 'solid' | 'wireframe';

export interface BuildColumn3DOptions {
  geometry: SectionGeometry;
  bars: PlacedBar[];
  detailing: TransverseDetailing;
  validations: ValidationSummary;
  catalog: RebarSpec[];
  selectedBarIds: string[];
  style: RenderStyle3D;
  useSdfText: boolean;
  unitSystem: UnitSystem;
  isDark: boolean;
  clipPlane?: THREE.Plane | null;
}

function createCanvasLabelSprite(text: string, colorHex: string, bgHex: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 112;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = bgHex;
    ctx.beginPath();
    ctx.roundRect(12, 16, 488, 80, 16);
    ctx.fill();
    ctx.strokeStyle = colorHex;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = colorHex;
    ctx.font = 'bold 34px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, 56);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(0.52, 0.115, 1);
  return sp;
}

let cachedTroikaFontDataUri: string | null = null;
let troikaFontPromise: Promise<string | null> | null = null;

function ensureTroikaFontDataUri(): Promise<string | null> {
  if (cachedTroikaFontDataUri) return Promise.resolve(cachedTroikaFontDataUri);
  if (troikaFontPromise) return troikaFontPromise;
  if (typeof window === 'undefined') return Promise.resolve(null);

  troikaFontPromise = fetch(`${import.meta.env.BASE_URL}fonts/DejaVuSans-Bold.ttf`)
    .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error('font fetch failed'))))
    .then((buf) => {
      const bytes = new Uint8Array(buf);
      let bin = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      cachedTroikaFontDataUri = `data:font/ttf;base64,${btoa(bin)}`;
      return cachedTroikaFontDataUri;
    })
    .catch(() => null);

  return troikaFontPromise;
}

function createLabel3D(
  text: string,
  pos: THREE.Vector3,
  fontSizeM: number,
  colorNum: number,
  useSdf: boolean,
  isDark: boolean,
): THREE.Object3D {
  if (useSdf) {
    const sdf = new TroikaText();
    sdf.text = text;
    sdf.fontSize = fontSizeM;
    sdf.color = colorNum;
    sdf.anchorX = 'center';
    sdf.anchorY = 'middle';
    sdf.outlineWidth = fontSizeM * 0.12;
    sdf.outlineColor = isDark ? 0x0b0f17 : 0xf8fafc;
    sdf.position.copy(pos);
    if (cachedTroikaFontDataUri) {
      sdf.font = cachedTroikaFontDataUri;
      sdf.sync();
    } else {
      void ensureTroikaFontDataUri().then((uri) => {
        if (uri) sdf.font = uri;
        sdf.sync();
      });
    }
    return sdf;
  }
  const hex = `#${colorNum.toString(16).padStart(6, '0')}`;
  const sp = createCanvasLabelSprite(
    text,
    hex,
    isDark ? 'rgba(15,23,42,0.88)' : 'rgba(255,255,255,0.92)',
  );
  sp.position.copy(pos);
  return sp;
}

/**
 * Construye una curva 3D cerrada de estribo rectangular redondeado con ganchos sísmicos a 135° en el plano XZ.
 */
function buildClosedRectangularTieGeometry(
  outerWidthM: number,
  outerDepthM: number,
  dbTieM: number,
  bendRadiusM: number,
): THREE.BufferGeometry {
  const hw = Math.max(0.015, (outerWidthM - dbTieM) / 2);
  const hd = Math.max(0.015, (outerDepthM - dbTieM) / 2);
  const r = Math.min(hw * 0.35, hd * 0.35, Math.max(dbTieM * 1.5, bendRadiusM));
  const hookLen = Math.min(hw * 0.55, Math.max(0.055, 6 * dbTieM));

  const pts: THREE.Vector3[] = [];
  // Gancho inicial a 135° desde el interior hacia esquina (+hw, +hd)
  pts.push(new THREE.Vector3(hw - r * 0.3 - hookLen * 0.7, 0, hd - r * 0.3 - hookLen * 0.7));

  const cornerArc = (cx: number, cz: number, aStart: number, aEnd: number, steps = 5) => {
    for (let i = 0; i <= steps; i++) {
      const a = aStart + ((aEnd - aStart) * i) / steps;
      pts.push(new THREE.Vector3(cx + r * Math.cos(a), 0, cz + r * Math.sin(a)));
    }
  };

  // Recorrido perimetral completo de las 4 esquinas redondeadas
  cornerArc(hw - r, hd - r, 0, Math.PI / 2);
  cornerArc(-hw + r, hd - r, Math.PI / 2, Math.PI);
  cornerArc(-hw + r, -hd + r, Math.PI, (3 * Math.PI) / 2);
  cornerArc(hw - r, -hd + r, (3 * Math.PI) / 2, 2 * Math.PI);
  cornerArc(hw - r, hd - r, 0, Math.PI / 4);

  // Gancho final a 135° proyectándose al núcleo confinado
  pts.push(
    new THREE.Vector3(hw - r * 0.3 - hookLen * 0.7, dbTieM * 1.05, hd - r * 0.3 - hookLen * 0.7),
  );

  const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.15);
  return new THREE.TubeGeometry(curve, 68, Math.max(0.003, dbTieM / 2), 8, false);
}

/**
 * Construye el grupo 3D completo de la columna de concreto reforzado a escala métrica (1 unidad = 1 m = 1000 mm).
 * En Three.js: eje Y vertical es la altura axial L de la columna; X es ancho b; Z es-y_sección (para mano derecha).
 */
export function buildColumnCage3DGroup(opts: BuildColumn3DOptions): {
  group: THREE.Group;
  dispose: () => void;
} {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const dims = getEffectiveDims(opts.geometry);
  const scaleM = 0.001; // mm -> m
  const L_m = Math.max(0.4, opts.geometry.L * scaleM);
  const b_m = dims.b * scaleM;
  const h_m = dims.h * scaleM;
  const D_m = dims.D * scaleM;

  const clipPlanes = opts.clipPlane ? [opts.clipPlane] : [];

  // 1. Volumen de concreto con material PBR semitransparente / sólido / alámbrico
  const concreteGeom =
    opts.geometry.shape === 'circular'
      ? new THREE.CylinderGeometry(D_m / 2, D_m / 2, L_m, 48, 1)
      : new THREE.BoxGeometry(b_m, L_m, h_m);
  disposables.push(concreteGeom);

  const concreteOpacity = opts.style === 'solid' ? 0.86 : opts.style === 'xray' ? 0.24 : 0.15;
  const concreteMat = new THREE.MeshPhysicalMaterial({
    color: opts.isDark ? 0x64748b : 0x94a3b8,
    roughness: 0.55,
    metalness: 0.05,
    transparent: true,
    opacity: concreteOpacity,
    wireframe: opts.style === 'wireframe',
    depthWrite: opts.style === 'solid',
    side: THREE.DoubleSide,
    clippingPlanes: clipPlanes,
  });
  disposables.push(concreteMat);

  const concreteMesh = new THREE.Mesh(concreteGeom, concreteMat);
  concreteMesh.position.set(0, L_m / 2, 0);
  group.add(concreteMesh);

  // Bordes técnicos nítidos de la columna
  const edgesGeom = new THREE.EdgesGeometry(concreteGeom, 25);
  const edgesMat = new THREE.LineBasicMaterial({
    color: opts.isDark ? 0x94a3b8 : 0x334155,
    transparent: true,
    opacity: 0.65,
    clippingPlanes: clipPlanes,
  });
  disposables.push(edgesGeom, edgesMat);
  const edgesLines = new THREE.LineSegments(edgesGeom, edgesMat);
  edgesLines.position.set(0, L_m / 2, 0);
  group.add(edgesLines);

  // 2. Barras longitudinales extruidas en toda la altura L (con sobresaliente de empalme superior sutil)
  const matNormalSteel = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.78,
    roughness: 0.25,
    wireframe: opts.style === 'wireframe',
    clippingPlanes: clipPlanes,
  });
  const matSelectedSteel = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0x713f12,
    metalness: 0.65,
    roughness: 0.25,
    wireframe: opts.style === 'wireframe',
    clippingPlanes: clipPlanes,
  });
  const matErrorSteel = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0x7f1d1d,
    metalness: 0.45,
    roughness: 0.3,
    wireframe: opts.style === 'wireframe',
    clippingPlanes: clipPlanes,
  });
  disposables.push(matNormalSteel, matSelectedSteel, matErrorSteel);

  for (const bar of opts.bars) {
    const spec = getBarById(bar.barId, opts.catalog);
    const rM = Math.max(0.003, (spec.db * scaleM) / 2);
    const hasErr = Boolean(opts.validations.barErrors[bar.id]?.length);
    const isSel = opts.selectedBarIds.includes(bar.id);
    const mat = hasErr ? matErrorSteel : isSel ? matSelectedSteel : matNormalSteel;

    const offsets: Array<[number, number]> =
      bar.bundleCount === 1
        ? [[0, 0]]
        : bar.bundleCount === 2
          ? [
              [-rM * 0.85, 0],
              [rM * 0.85, 0],
            ]
          : bar.bundleCount === 3
            ? [
                [0, -rM * 0.9],
                [-rM * 0.88, rM * 0.7],
                [rM * 0.88, rM * 0.7],
              ]
            : [
                [-rM * 0.85, -rM * 0.85],
                [rM * 0.85, -rM * 0.85],
                [-rM * 0.85, rM * 0.85],
                [rM * 0.85, rM * 0.85],
              ];

    const barGeom = new THREE.CylinderGeometry(rM, rM, L_m, 14, 1);
    disposables.push(barGeom);

    for (const [ox, oz] of offsets) {
      const mesh = new THREE.Mesh(barGeom, mat);
      // Coordenada Y de la sección mapea a -Z en 3D para que +Y_sección quede hacia "atrás/arriba" consistente con mano derecha
      mesh.position.set(bar.x * scaleM + ox, L_m / 2, -bar.y * scaleM + oz);
      group.add(mesh);
    }
  }

  // 3. Refuerzo transversal (Estribos con ganchos a 135° + suplementarios a separación real, o Espiral continua)
  const tieMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    metalness: 0.65,
    roughness: 0.28,
    wireframe: opts.style === 'wireframe',
    clippingPlanes: clipPlanes,
  });
  disposables.push(tieMat);

  const dbTieM = Math.max(0.004, opts.detailing.dbTie * scaleM);
  const sM = Math.max(0.035, opts.geometry.tieSpacing * scaleM);

  if (opts.geometry.shape === 'circular' && opts.geometry.transverseType === 'spiral') {
    // Espiral helicoidal continua real de abajo a arriba
    const rSpiral = Math.max(0.03, (opts.detailing.outerRadius - opts.detailing.dbTie / 2) * scaleM);
    const yStart = 0.04;
    const yEnd = Math.max(yStart + 0.1, L_m - 0.04);
    const turns = (yEnd - yStart) / sM;
    const totalPts = Math.min(2200, Math.max(120, Math.ceil(turns * 26)));
    const helixPts: THREE.Vector3[] = [];

    for (let i = 0; i <= totalPts; i++) {
      const t = i / totalPts;
      const angle = t * turns * Math.PI * 2;
      const y = yStart + t * (yEnd - yStart);
      helixPts.push(new THREE.Vector3(rSpiral * Math.cos(angle), y, rSpiral * Math.sin(angle)));
    }
    const spiralCurve = new THREE.CatmullRomCurve3(helixPts);
    const spiralGeom = new THREE.TubeGeometry(
      spiralCurve,
      Math.min(1800, totalPts),
      dbTieM / 2,
      7,
      false,
    );
    disposables.push(spiralGeom);
    group.add(new THREE.Mesh(spiralGeom, tieMat));
  } else {
    // Estribos individuales espaciados cada sM usando InstancedMesh de alto rendimiento
    const yPositions: number[] = [];
    for (let y = 0.05; y <= L_m - 0.045; y += sM) {
      yPositions.push(y);
    }
    if (yPositions.length === 0) yPositions.push(L_m / 2);

    let singleHoopGeom: THREE.BufferGeometry;
    if (opts.geometry.shape === 'circular') {
      const rTie = Math.max(0.03, (opts.detailing.outerRadius - opts.detailing.dbTie / 2) * scaleM);
      singleHoopGeom = new THREE.TorusGeometry(rTie, dbTieM / 2, 8, 40);
      singleHoopGeom.rotateX(Math.PI / 2);
    } else {
      singleHoopGeom = buildClosedRectangularTieGeometry(
        opts.detailing.outerWidth * scaleM,
        opts.detailing.outerHeight * scaleM,
        dbTieM,
        opts.detailing.bendRadius * scaleM,
      );
    }
    disposables.push(singleHoopGeom);

    const instHoop = new THREE.InstancedMesh(singleHoopGeom, tieMat, yPositions.length);
    const dummy = new THREE.Object3D();
    yPositions.forEach((yVal, idx) => {
      dummy.position.set(0, yVal, 0);
      // Alternar rotación de la esquina del gancho sísmico a 135° como en obra real (NSR-10 C.21.6.4)
      if (opts.geometry.shape === 'square' || opts.geometry.shape === 'circular') {
        dummy.rotation.set(0, (idx % 4) * (Math.PI / 2), 0);
      } else {
        dummy.rotation.set(0, idx % 2 === 0 ? 0 : Math.PI, 0);
      }
      dummy.updateMatrix();
      instHoop.setMatrixAt(idx, dummy.matrix);
    });
    instHoop.instanceMatrix.needsUpdate = true;
    group.add(instHoop);

    // Ganchos suplementarios en cada nivel de estribos
    for (const ct of opts.detailing.crossties) {
      const p1 = new THREE.Vector3(ct.x1 * scaleM, 0, -ct.y1 * scaleM);
      const p2 = new THREE.Vector3(ct.x2 * scaleM, 0, -ct.y2 * scaleM);
      const dir = p2.clone().sub(p1).normalize();
      const perp = new THREE.Vector3(-dir.z, 0, dir.x);
      const hL = Math.max(0.045, 5 * dbTieM);

      const cPts = [
        p1.clone().addScaledVector(dir, hL * 0.7).addScaledVector(perp, hL * 0.7),
        p1,
        p2,
        p2
          .clone()
          .addScaledVector(dir, ct.hook2Deg === 135 ? -hL * 0.7 : 0)
          .addScaledVector(perp, -hL * 0.75),
      ];
      const ctCurve = new THREE.CatmullRomCurve3(cPts, false, 'catmullrom', 0.1);
      const ctGeom = new THREE.TubeGeometry(ctCurve, 20, dbTieM / 2, 6, false);
      disposables.push(ctGeom);

      const instCt = new THREE.InstancedMesh(ctGeom, tieMat, yPositions.length);
      yPositions.forEach((yVal, idx) => {
        dummy.position.set(0, yVal + dbTieM * 0.6, 0);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        instCt.setMatrixAt(idx, dummy.matrix);
      });
      instCt.instanceMatrix.needsUpdate = true;
      group.add(instCt);
    }
  }

  // 4. Etiquetas 3D SDF (troika-three-text) para dimensiones y armadura
  const labelColor = opts.isDark ? 0xe2e8f0 : 0x0f172a;
  const accentColor = opts.isDark ? 0x38bdf8 : 0x0284c7;
  const maxPlan = Math.max(b_m, h_m, D_m);
  const fSize = Math.max(0.048, maxPlan * 0.095);

  const lblHeight = createLabel3D(
    `L = ${formatLength(opts.geometry.L, opts.unitSystem, 0)}`,
    new THREE.Vector3(maxPlan * 0.72, L_m * 0.5, 0),
    fSize,
    labelColor,
    opts.useSdfText,
    opts.isDark,
  );
  group.add(lblHeight);

  const secDimText =
    opts.geometry.shape === 'circular'
      ? `Ø D = ${formatLength(dims.D, opts.unitSystem, 0)}`
      : `${formatLength(dims.b, opts.unitSystem, 0)} × ${formatLength(dims.h, opts.unitSystem, 0)}`;

  const lblPlan = createLabel3D(
    secDimText,
    new THREE.Vector3(0, -0.09, maxPlan * 0.66),
    fSize,
    accentColor,
    opts.useSdfText,
    opts.isDark,
  );
  group.add(lblPlan);

  const tieSpec = getBarById(opts.geometry.tieBarId, opts.catalog);
  const lblTie = createLabel3D(
    `${opts.geometry.transverseType === 'spiral' ? 'Espiral' : 'Estribos'} ${tieSpec.label} @ ${formatLength(opts.geometry.tieSpacing, opts.unitSystem, 0)}`,
    new THREE.Vector3(0, L_m + 0.11, 0),
    fSize * 0.88,
    accentColor,
    opts.useSdfText,
    opts.isDark,
  );
  group.add(lblTie);

  if (opts.useSdfText) {
    disposables.push(lblHeight as TroikaText, lblPlan as TroikaText, lblTie as TroikaText);
  }

  return {
    group,
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}

export interface BuildBiaxialSurface3DOptions {
  surface: BiaxialSurfaceMesh;
  loadChecks: LoadCheckResult[];
  showNominalWireframe: boolean;
  sliceAxialRatio: number | null; // 0..1 entre Pt*0.9 y phiPnMax
  style: RenderStyle3D;
  useSdfText: boolean;
  unitSystem: UnitSystem;
  isDark: boolean;
}

/**
 * Construye la Superficie de Interacción Biaxial 3D (φPn, φMnx, φMny) coloreada por zonas de deformación
 * según NSR-10, junto con la malla nominal opcional, plano de corte a carga axial constante y cargas mayoradas.
 */
export function buildBiaxialSurface3DGroup(opts: BuildBiaxialSurface3DOptions): {
  group: THREE.Group;
  dispose: () => void;
} {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const { surface } = opts;
  const units = getUnitLabels(opts.unitSystem);

  // Normalizar coordenadas a un cubo visual ~[-1.2, 1.2] para inspección cómoda en OrbitControls
  let maxM = 10;
  for (const row of surface.nominalGrid) {
    for (const pt of row) {
      maxM = Math.max(maxM, Math.abs(pt.Mnx), Math.abs(pt.Mny));
    }
  }
  for (const lc of opts.loadChecks) {
    maxM = Math.max(maxM, Math.abs(lc.Mux), Math.abs(lc.Muy));
  }
  const maxP = Math.max(100, surface.P0, ...opts.loadChecks.map((l) => Math.abs(l.Pu)));
  const scaleM = 1.15 / maxM;
  const scaleP = 1.65 / maxP;

  // Mapeo 3D: X = Mny (flexión Y), Z = Mnx (flexión X), Y = P (carga axial vertical)
  const nA = surface.numAngles;
  const nL = surface.numLevels;

  // 1. Malla sólida/translúcida de Diseño (φPn, φMnx, φMny) coloreada por zona de deformación
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const colComp = new THREE.Color(0x0ea5e9); // Control por compresión (azul cielo)
  const colTrans = new THREE.Color(0xf59e0b); // Transición (ámbar)
  const colTens = new THREE.Color(0x22c55e); // Control por tracción (verde esmeralda)

  for (let i = 0; i < nA; i++) {
    const row = surface.designGrid[i]!;
    for (let j = 0; j < nL; j++) {
      const pt = row[j]!;
      positions.push(pt.phiMny * scaleM, pt.phiPn * scaleP, pt.phiMnx * scaleM);
      const c =
        pt.zone === 'compression' ? colComp : pt.zone === 'transition' ? colTrans : colTens;
      colors.push(c.r, c.g, c.b);
    }
  }

  for (let i = 0; i < nA; i++) {
    const iNext = (i + 1) % nA;
    for (let j = 0; j < nL - 1; j++) {
      const a = i * nL + j;
      const b = iNext * nL + j;
      const c = iNext * nL + (j + 1);
      const d = i * nL + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const designGeom = new THREE.BufferGeometry();
  designGeom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  designGeom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  designGeom.setIndex(indices);
  designGeom.computeVertexNormals();
  disposables.push(designGeom);

  const designMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.35,
    metalness: 0.1,
    transparent: true,
    opacity: opts.style === 'solid' ? 0.88 : opts.style === 'xray' ? 0.58 : 0.25,
    wireframe: opts.style === 'wireframe',
    side: THREE.DoubleSide,
    depthWrite: opts.style === 'solid',
  });
  disposables.push(designMat);
  group.add(new THREE.Mesh(designGeom, designMat));

  // Meridianos sobre la superficie de diseño para lectura geométrica clara
  const meridianPts: number[] = [];
  for (let i = 0; i < nA; i += 3) {
    const row = surface.designGrid[i]!;
    for (let j = 0; j < nL - 1; j++) {
      const p1 = row[j]!;
      const p2 = row[j + 1]!;
      meridianPts.push(
        p1.phiMny * scaleM,
        p1.phiPn * scaleP,
        p1.phiMnx * scaleM,
        p2.phiMny * scaleM,
        p2.phiPn * scaleP,
        p2.phiMnx * scaleM,
      );
    }
  }
  const merGeom = new THREE.BufferGeometry();
  merGeom.setAttribute('position', new THREE.Float32BufferAttribute(meridianPts, 3));
  const merMat = new THREE.LineBasicMaterial({
    color: opts.isDark ? 0xe2e8f0 : 0x1e293b,
    transparent: true,
    opacity: 0.28,
  });
  disposables.push(merGeom, merMat);
  group.add(new THREE.LineSegments(merGeom, merMat));

  // 2. Malla alámbrica de la Superficie Nominal (Pn, Mnx, Mny) opcional
  if (opts.showNominalWireframe) {
    const nomSegs: number[] = [];
    for (let i = 0; i < nA; i += 2) {
      const row = surface.nominalGrid[i]!;
      for (let j = 0; j < nL - 1; j++) {
        const p1 = row[j]!;
        const p2 = row[j + 1]!;
        nomSegs.push(
          p1.Mny * scaleM,
          p1.Pn * scaleP,
          p1.Mnx * scaleM,
          p2.Mny * scaleM,
          p2.Pn * scaleP,
          p2.Mnx * scaleM,
        );
      }
    }
    for (let j = 2; j < nL - 1; j += 4) {
      for (let i = 0; i < nA; i++) {
        const p1 = surface.nominalGrid[i]![j]!;
        const p2 = surface.nominalGrid[(i + 1) % nA]![j]!;
        nomSegs.push(
          p1.Mny * scaleM,
          p1.Pn * scaleP,
          p1.Mnx * scaleM,
          p2.Mny * scaleM,
          p2.Pn * scaleP,
          p2.Mnx * scaleM,
        );
      }
    }
    const nomGeom = new THREE.BufferGeometry();
    nomGeom.setAttribute('position', new THREE.Float32BufferAttribute(nomSegs, 3));
    const nomMat = new THREE.LineBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.45,
    });
    disposables.push(nomGeom, nomMat);
    group.add(new THREE.LineSegments(nomGeom, nomMat));
  }

  // 3. Contorno horizontal interactivo de Bresler / corte a carga axial constante Pu
  if (opts.sliceAxialRatio !== null) {
    const pMin = 0.9 * surface.Pt;
    const pMax = surface.phiPnMax;
    const targetPu = pMin + opts.sliceAxialRatio * (pMax - pMin);
    const ySlice = targetPu * scaleP;

    const ringPts: THREE.Vector3[] = [];
    for (let i = 0; i < nA; i++) {
      const row = surface.designGrid[i]!;
      for (let j = 0; j < nL - 1; j++) {
        const p1 = row[j]!;
        const p2 = row[j + 1]!;
        if (
          (targetPu <= p1.phiPn + 1e-5 && targetPu >= p2.phiPn - 1e-5) ||
          (targetPu >= p1.phiPn - 1e-5 && targetPu <= p2.phiPn + 1e-5)
        ) {
          const t =
            Math.abs(p1.phiPn - p2.phiPn) < 1e-6
              ? 0.5
              : (targetPu - p2.phiPn) / (p1.phiPn - p2.phiPn);
          const tc = Math.max(0, Math.min(1, t));
          const mx = p2.phiMnx + tc * (p1.phiMnx - p2.phiMnx);
          const my = p2.phiMny + tc * (p1.phiMny - p2.phiMny);
          ringPts.push(new THREE.Vector3(my * scaleM, ySlice, mx * scaleM));
          break;
        }
      }
    }
    if (ringPts.length >= 3) {
      ringPts.push(ringPts[0]!.clone());
      const ringGeom = new THREE.BufferGeometry().setFromPoints(ringPts);
      const ringMat = new THREE.LineBasicMaterial({ color: 0xfacc15, linewidth: 2 });
      disposables.push(ringGeom, ringMat);
      group.add(new THREE.Line(ringGeom, ringMat));

      const sliceLbl = createLabel3D(
        `Corte P = ${formatForce(targetPu, opts.unitSystem, 0)}`,
        new THREE.Vector3(0, ySlice + 0.08, 1.25),
        0.068,
        0xfacc15,
        opts.useSdfText,
        opts.isDark,
      );
      group.add(sliceLbl);
      if (opts.useSdfText) disposables.push(sliceLbl as TroikaText);
    }
  }

  // 4. Ejes coordenados 3D (+P, ±Mx, ±My) con etiquetas SDF
  const axisSegs = new Float32Array([
    -1.35, 0, 0, 1.35, 0, 0, // Eje My
    0, surface.Pt * scaleP - 0.15, 0, 0, surface.P0 * scaleP + 0.2, 0, // Eje P
    0, 0, -1.35, 0, 0, 1.35, // Eje Mx
  ]);
  const axGeom = new THREE.BufferGeometry();
  axGeom.setAttribute('position', new THREE.BufferAttribute(axisSegs, 3));
  const axMat = new THREE.LineBasicMaterial({ color: opts.isDark ? 0x94a3b8 : 0x475569 });
  disposables.push(axGeom, axMat);
  group.add(new THREE.LineSegments(axGeom, axMat));

  const lblColor = opts.isDark ? 0xe2e8f0 : 0x0f172a;
  const lblP = createLabel3D(
    `+P (${formatForce(surface.phiPnMax, opts.unitSystem, 0)})`,
    new THREE.Vector3(0, surface.P0 * scaleP + 0.28, 0),
    0.072,
    lblColor,
    opts.useSdfText,
    opts.isDark,
  );
  const lblMx = createLabel3D(
    `+Mx (${units.moment})`,
    new THREE.Vector3(0, 0, 1.48),
    0.068,
    0x38bdf8,
    opts.useSdfText,
    opts.isDark,
  );
  const lblMy = createLabel3D(
    `+My (${units.moment})`,
    new THREE.Vector3(1.48, 0, 0),
    0.068,
    0xf59e0b,
    opts.useSdfText,
    opts.isDark,
  );
  group.add(lblP, lblMx, lblMy);
  if (opts.useSdfText) {
    disposables.push(lblP as TroikaText, lblMx as TroikaText, lblMy as TroikaText);
  }

  // 5. Puntos y rayos 3D de combinaciones de carga (Pu, Mux, Muy)
  const sphereGeom = new THREE.SphereGeometry(0.036, 16, 16);
  const okMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x14532d });
  const errMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0x7f1d1d });
  disposables.push(sphereGeom, okMat, errMat);

  for (const lc of opts.loadChecks) {
    const pos = new THREE.Vector3(lc.Muy * scaleM, lc.Pu * scaleP, lc.Mux * scaleM);
    const sp = new THREE.Mesh(sphereGeom, lc.passesBiaxial ? okMat : errMat);
    sp.position.copy(pos);
    group.add(sp);

    const rayGeom = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), pos]);
    const rayMat = new THREE.LineBasicMaterial({
      color: lc.passesBiaxial ? 0x22c55e : 0xef4444,
    });
    disposables.push(rayGeom, rayMat);
    group.add(new THREE.Line(rayGeom, rayMat));

    const tag = createLabel3D(
      `${lc.loadId} (${toDisplayForce(lc.Pu, opts.unitSystem).toFixed(0)}, ${toDisplayMoment(lc.Mux, opts.unitSystem).toFixed(0)}, ${toDisplayMoment(lc.Muy, opts.unitSystem).toFixed(0)})`,
      pos.clone().add(new THREE.Vector3(0, 0.065, 0)),
      0.052,
      lc.passesBiaxial ? 0x4ade80 : 0xf87171,
      opts.useSdfText,
      opts.isDark,
    );
    group.add(tag);
    if (opts.useSdfText) disposables.push(tag as TroikaText);
  }

  return {
    group,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

/**
 * Renderiza capturas PNG fuera de pantalla en alta resolución de la Columna 3D y de la Superficie Biaxial 3D
 * para incrustarlas directamente en el reporte técnico PDF e HTML.
 */
export async function render3DSnapshotsForReport(params: {
  geometry: SectionGeometry;
  bars: PlacedBar[];
  detailing: TransverseDetailing;
  validations: ValidationSummary;
  catalog: RebarSpec[];
  biaxialSurface: BiaxialSurfaceMesh;
  loadChecks: LoadCheckResult[];
  unitSystem: UnitSystem;
}): Promise<{ columnPngBytes: Uint8Array; biaxialPngBytes: Uint8Array; columnDataUrl: string; biaxialDataUrl: string }> {
  const width = 1200;
  const height = 860;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    preserveDrawingBuffer: true,
    alpha: false,
  });
  renderer.setSize(width, height, false);
  renderer.setClearColor(0xf8fafc, 1);

  const captureScene = async (
    group: THREE.Group,
    camPos: THREE.Vector3,
    target: THREE.Vector3,
  ): Promise<{ bytes: Uint8Array; dataUrl: string }> => {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf8fafc);

    const amb = new THREE.AmbientLight(0xffffff, 1.15);
    const dir1 = new THREE.DirectionalLight(0xffffff, 1.5);
    dir1.position.set(5, 8, 6);
    const dir2 = new THREE.DirectionalLight(0xbae6fd, 0.7);
    dir2.position.set(-5, 3, -4);
    scene.add(amb, dir1, dir2, group);

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.05, 100);
    camera.position.copy(camPos);
    camera.lookAt(target);

    renderer.render(scene, camera);
    const dataUrl = canvas.toDataURL('image/png');
    const base64 = dataUrl.split(',')[1] ?? '';
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return { bytes, dataUrl };
  };

  try {
    const L_m = Math.max(0.4, params.geometry.L * 0.001);
    const dims = getEffectiveDims(params.geometry);
    const maxPlanM = Math.max(dims.b, dims.h, dims.D) * 0.001;
    const dist = Math.max(L_m * 1.35, maxPlanM * 3.2);

    const colBuilt = buildColumnCage3DGroup({
      geometry: params.geometry,
      bars: params.bars,
      detailing: params.detailing,
      validations: params.validations,
      catalog: params.catalog,
      selectedBarIds: [],
      style: 'xray',
      useSdfText: false,
      unitSystem: params.unitSystem,
      isDark: false,
    });
    const colSnap = await captureScene(
      colBuilt.group,
      new THREE.Vector3(dist * 0.75, L_m * 0.68, dist * 0.85),
      new THREE.Vector3(0, L_m * 0.5, 0),
    );
    colBuilt.dispose();

    const biaxBuilt = buildBiaxialSurface3DGroup({
      surface: params.biaxialSurface,
      loadChecks: params.loadChecks,
      showNominalWireframe: true,
      sliceAxialRatio: 0.55,
      style: 'xray',
      useSdfText: false,
      unitSystem: params.unitSystem,
      isDark: false,
    });
    const biaxSnap = await captureScene(
      biaxBuilt.group,
      new THREE.Vector3(2.45, 1.85, 2.55),
      new THREE.Vector3(0, 0.35, 0),
    );
    biaxBuilt.dispose();

    return {
      columnPngBytes: colSnap.bytes,
      biaxialPngBytes: biaxSnap.bytes,
      columnDataUrl: colSnap.dataUrl,
      biaxialDataUrl: biaxSnap.dataUrl,
    };
  } finally {
    renderer.dispose();
  }
}
