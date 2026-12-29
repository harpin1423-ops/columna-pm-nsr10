import type { RebarSpec } from '../data/nsr10Bars';

export type SectionShape = 'square' | 'rectangular' | 'circular';
export type TransverseType = 'ties' | 'spiral';
export type UnitSystem = 'SI' | 'MKS';
export type BendingAxis = 'X' | 'Y';
export type PlacementMode = 'preset' | 'manual';

export type RebarPresetKind =
  | 'corners'
  | 'perimeter'
  | 'two-faces-x'
  | 'two-faces-y'
  | 'asymmetric'
  | 'circular';

export interface SectionGeometry {
  shape: SectionShape;
  /** Ancho b en mm (también lado en cuadrada) */
  b: number;
  /** Altura total h en mm (igual a b en cuadrada) */
  h: number;
  /** Diámetro D en mm (para circular) */
  D: number;
  /** Longitud libre / altura de columna L en mm */
  L: number;
  /** Recubrimiento libre cc en mm hasta cara exterior de estribo o espiral */
  cc: number;
  /** Tipo de refuerzo transversal */
  transverseType: TransverseType;
  /** ID de la barra del estribo o espiral (ej. 'No.3', 'No.4', '10M') */
  tieBarId: string;
  /** Separación vertical de estribos o paso centro-a-centro de espiral s en mm */
  tieSpacing: number;
  /** Tamaño máximo nominal del agregado grueso en mm */
  maxAggregateSize: number;
  /** Categoría de disipación de energía (DES limita cuantía máxima a 0.04 en lugar de 0.06/0.08) */
  seismicCategory: 'DES' | 'DMO' | 'DMI';
}

export interface MaterialProps {
  /** Resistencia especificada a la compresión del concreto f'c en MPa */
  fc: number;
  /** Esfuerzo de fluencia del acero longitudinal fy en MPa */
  fy: number;
  /** Esfuerzo de fluencia del acero transversal fyt en MPa */
  fyt: number;
  /** Módulo de elasticidad del acero Es en MPa */
  Es: number;
  /** Deformación unitaria máxima utilizable en la fibra extrema comprimida de concreto */
  ecu: number;
}

export interface PlacedBar {
  id: string;
  /** Coordenada X respecto al centro geométrico (mm, derecha positivo) */
  x: number;
  /** Coordenada Y respecto al centro geométrico (mm, arriba positivo) */
  y: number;
  /** ID en el catálogo NSR-10 */
  barId: string;
  /** Número de barras en paquete en esta posición (1 = individual, 2, 3 o 4 = paquete) */
  bundleCount: 1 | 2 | 3 | 4;
}

export interface RebarPresetConfig {
  kind: RebarPresetKind;
  /** Número de barras en cara superior e inferior (para perimeter / two-faces-x) */
  nx: number;
  /** Número de barras en cara izquierda y derecha (para perimeter / two-faces-y) */
  ny: number;
  /** ID de barra en esquinas (o barra principal) */
  cornerBarId: string;
  /** ID de barra en caras intermedias */
  faceBarId: string;
  /** Para asimétrica: barras en cara superior */
  topCount: number;
  topBarId: string;
  /** Para asimétrica: barras en cara inferior */
  bottomCount: number;
  bottomBarId: string;
  /** Para asimétrica: barras intermedias por cada cara lateral */
  sideEachCount: number;
  sideBarId: string;
  /** Para circular: número total de barras equidistantes */
  circularCount: number;
  /** Ángulo inicial en grados para distribución circular */
  startAngleDeg: number;
  /** Barras por paquete (1..4) */
  bundleCount: 1 | 2 | 3 | 4;
}

export interface LoadCombination {
  id: string;
  name: string;
  /** Carga axial mayorada Pu en kN (positivo = compresión, negativo = tracción) */
  Pu: number;
  /** Momento mayorado alrededor de X en kN·m */
  Mux: number;
  /** Momento mayorado alrededor de Y en kN·m */
  Muy: number;
}

export interface ProjectMetadata {
  projectName: string;
  elementName: string;
  engineerName: string;
  companyName: string;
  date: string;
  notes: string;
  logoDataUrl: string | null;
}

export interface CrosstiePath {
  /** Punto inicial del gancho suplementario o rama interna (mm) */
  x1: number;
  y1: number;
  /** Punto final (mm) */
  x2: number;
  y2: number;
  /** Indica gancho sísmico a 135° en extremo 1 y gancho en extremo 2 */
  hook1Deg: 135 | 90;
  hook2Deg: 135 | 90;
}

export interface TransverseDetailing {
  /** Dimensiones exteriores del estribo cerrado o diámetro exterior de espiral (mm) */
  outerWidth: number;
  outerHeight: number;
  outerRadius: number;
  /** Radio interno de doblado del estribo (mm) */
  bendRadius: number;
  /** Diámetro de la barra transversal (mm) */
  dbTie: number;
  /** Área de una rama de barra transversal (mm^2) */
  areaTie: number;
  /** Ganchos suplementarios generados automáticamente según NSR-10 C.7.10.5.3 */
  crossties: CrosstiePath[];
  /** IDs de barras longitudinales que quedan arriostradas lateralmente */
  bracedBarIds: string[];
  /** Número total de ramas en dirección X e Y */
  legsX: number;
  legsY: number;
}

export type ValidationSeverity = 'error' | 'warning' | 'ok';

export interface ValidationItem {
  id: string;
  clause: string;
  title: string;
  severity: ValidationSeverity;
  passed: boolean;
  currentValue: string;
  limitValue: string;
  message: string;
  affectedBarIds?: string[];
}

export interface ValidationSummary {
  allPassed: boolean;
  hasWarnings: boolean;
  items: ValidationItem[];
  barErrors: Record<string, string[]>;
  rho: number;
  Ag: number;
  Ast: number;
  Ach: number;
  minClearSpacing: number;
  requiredClearSpacing: number;
}

export type StrainZone = 'compression' | 'transition' | 'tension';

export interface BarStepDetail {
  barId: string;
  index: number;
  label: string;
  bundleCount: number;
  x: number;
  y: number;
  db: number;
  dbEq: number;
  Asi: number; // área total en este punto (mm^2)
  di: number; // distancia desde fibra extrema en compresión (mm)
  esi: number; // deformación unitaria (+ compresión, - tracción)
  fsi: number; // esfuerzo del acero en MPa (+ compresión, - tracción)
  inCompressionBlock: boolean;
  displacedConcreteStress: number; // 0.85*f'c si di <= a, 0 en caso contrario (MPa)
  Fsi: number; // fuerza neta kN
  FsiGross: number; // fuerza bruta del acero sin descontar concreto kN
  leverArm: number; // brazo respecto al centroide plástico (yc - di) en mm
  momentContribution: number; // Fsi * (yc - di) en kN·m
}

export interface InteractionPoint {
  /** Índice en la curva */
  index: number;
  /** Profundidad del eje neutro c en mm (Infinity para compresión pura, -Infinity para tracción pura) */
  c: number;
  /** Profundidad del bloque equivalente de Whitney a = min(beta1*c, H) en mm */
  a: number;
  /** Fuerza resultante de compresión en el concreto Cc en kN */
  Cc: number;
  /** Profundidad del centroide del bloque de concreto desde la fibra extrema comprimida (mm) */
  concreteCentroidDepth: number;
  /** Área comprimida bruta de concreto Acomp (mm^2) */
  Acomp: number;
  /** Resistencia axial nominal Pn en kN (+ compresión, - tracción) */
  Pn: number;
  /** Momento resistente nominal alrededor del eje analizado Mn en kN·m (con signo o magnitud) */
  Mn: number;
  /** Componentes biaxiales nominales respecto al centroide plástico (kN·m) */
  Mnx: number;
  Mny: number;
  /** Deformación neta de tracción en el acero extremo et (+ en tracción, NSR-10 C.9.3.2) */
  et: number;
  /** Clasificación de deformación según NSR-10 C.10.3.3 / C.10.3.4 */
  zone: StrainZone;
  /** Factor de reducción de resistencia phi según NSR-10 C.9.3.2 */
  phi: number;
  /** Resistencia axial de diseño sin truncar phi*Pn en kN */
  phiPnRaw: number;
  /** Resistencia axial de diseño truncada en phi*Pn,max según C.10.3.6 en kN */
  phiPn: number;
  /** Momento resistente de diseño phi*Mn en kN·m */
  phiMn: number;
  phiMnx: number;
  phiMny: number;
  /** Indica si el punto está por encima del límite superior phi*Pn,max */
  isCapped: boolean;
  /** Etiqueta si es un punto notable */
  notableKey?: NotablePointKey;
}

export type NotablePointKey =
  | 'P0'
  | 'Pn_max'
  | 'balanced'
  | 'tension_control'
  | 'pure_bending'
  | 'pure_tension';

export interface NotablePointInfo {
  key: NotablePointKey;
  label: string;
  shortLabel: string;
  description: string;
  clause: string;
  point: InteractionPoint;
  stepTrace: StepByStepTrace;
}

export interface StepByStepTrace {
  axis: BendingAxis;
  sense: 'positive' | 'negative';
  angleRad: number;
  Ag: number;
  Ast: number;
  rho: number;
  beta1: number;
  ey: number;
  sectionDepth: number; // H en la dirección analizada (mm)
  yc: number; // distancia de fibra extrema comprimida al centroide plástico (mm)
  dt: number; // distancia de fibra extrema comprimida al acero extremo en tracción (mm)
  c: number;
  a: number;
  Acomp: number;
  concreteCentroidDepth: number;
  Cc: number; // kN
  concreteLeverArm: number; // yc - concreteCentroidDepth (mm)
  concreteMoment: number; // kN·m
  bars: BarStepDetail[];
  sumFsi: number; // kN
  sumSteelMoment: number; // kN·m
  Pn: number; // kN
  Mn: number; // kN·m
  P0: number; // kN
  PnMax: number; // kN
  phiPnMax: number; // kN
  et: number;
  zone: StrainZone;
  phiComp: number;
  phi: number;
  phiPnRaw: number;
  phiPn: number;
  phiMn: number;
}

export interface UniaxialDiagramResult {
  axis: BendingAxis;
  /** Rama momento positivo (+M: compresión arriba para Mx, derecha para My) */
  positiveBranch: InteractionPoint[];
  /** Rama momento negativo (-M: compresión abajo para Mx, izquierda para My) */
  negativeBranch: InteractionPoint[];
  notablePositive: NotablePointInfo[];
  notableNegative: NotablePointInfo[];
  P0: number;
  Pt: number;
  PnMax: number;
  phiPnMax: number;
  plasticCentroid: { x: number; y: number };
}

export interface LoadCheckResult {
  loadId: string;
  name: string;
  Pu: number;
  Mux: number;
  Muy: number;
  /** Relación Demanda/Capacidad radial respecto a eje X (Pu, Mux) */
  dcRatioX: number;
  /** Capacidad en la dirección radial uniaxial X: (phiPnCap, phiMnCap) */
  capPuX: number;
  capMuX: number;
  /** Relación Demanda/Capacidad radial respecto a eje Y (Pu, Muy) */
  dcRatioY: number;
  capPuY: number;
  capMuY: number;
  /** Relación Demanda/Capacidad 3D exacta en superficie biaxial (Pu, Mux, Muy) */
  dcRatioBiaxialExact: number;
  /** Relación Demanda/Capacidad por carga recíproca de Bresler (1/Pn_i = 1/Pnx + 1/Pny - 1/P0) */
  dcRatioBresler: number;
  phiPnBresler: number;
  passesUniaxialX: boolean;
  passesUniaxialY: boolean;
  passesBiaxial: boolean;
}

export interface BiaxialSurfaceMesh {
  /** Número de ángulos alrededor de 0..360° */
  numAngles: number;
  /** Número de niveles de eje neutro c por ángulo */
  numLevels: number;
  /** Malla nominal [angleIdx][levelIdx] = { Pn, Mnx, Mny } en kN y kN·m */
  nominalGrid: Array<Array<{ Pn: number; Mnx: number; Mny: number; phi: number }>>;
  /** Malla de diseño truncada en phiPnMax [angleIdx][levelIdx] = { phiPn, phiMnx, phiMny } */
  designGrid: Array<Array<{ phiPn: number; phiMnx: number; phiMny: number; zone: StrainZone }>>;
  P0: number;
  Pt: number;
  phiPnMax: number;
}

export interface FullAnalysisOutput {
  diagramX: UniaxialDiagramResult;
  diagramY: UniaxialDiagramResult;
  biaxialSurface: BiaxialSurfaceMesh;
  validations: ValidationSummary;
  detailing: TransverseDetailing;
  loadChecks: LoadCheckResult[];
  rebarCatalog: RebarSpec[];
  computeTimeMs: number;
}
