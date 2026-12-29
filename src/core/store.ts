import { create } from 'zustand';
import { DEFAULT_REBAR_CATALOG, type RebarSpec } from '../data/nsr10Bars';
import { evaluateNeutralAxisState, runFullColumnAnalysis } from './interactionSolver';
import { clampBarToCore, generatePresetBars, mirrorSelectedBars, type SnapOptions } from './rebarLayout';
import type {
  BendingAxis,
  FullAnalysisOutput,
  InteractionPoint,
  LoadCombination,
  MaterialProps,
  PlacedBar,
  PlacementMode,
  ProjectMetadata,
  RebarPresetConfig,
  SectionGeometry,
  StepByStepTrace,
  UnitSystem,
} from './types';
import { analysisWorkerClient } from './workerClient';

export type ActiveTab = 'section' | 'diagram' | 'view3d' | 'steps' | 'report';
export type ThemeMode = 'dark' | 'light';

export interface ModelSnapshot {
  geometry: SectionGeometry;
  materials: MaterialProps;
  bars: PlacedBar[];
  placementMode: PlacementMode;
  preset: RebarPresetConfig;
  loads: LoadCombination[];
  rebarCatalog: RebarSpec[];
}

export interface ProjectSaveFile {
  version: '1.0.0';
  metadata: ProjectMetadata;
  unitSystem: UnitSystem;
  snapshot: ModelSnapshot;
}

const STORAGE_KEY = 'columna_pm_nsr10_state_v1';

const DEFAULT_GEOMETRY: SectionGeometry = {
  shape: 'rectangular',
  b: 450,
  h: 600,
  D: 550,
  L: 3400,
  cc: 40,
  transverseType: 'ties',
  tieBarId: 'No.3',
  tieSpacing: 120,
  maxAggregateSize: 19,
  seismicCategory: 'DES',
};

const DEFAULT_MATERIALS: MaterialProps = {
  fc: 28,
  fy: 420,
  fyt: 420,
  Es: 200000,
  ecu: 0.003,
};

const DEFAULT_PRESET: RebarPresetConfig = {
  kind: 'perimeter',
  nx: 4,
  ny: 3,
  cornerBarId: 'No.8',
  faceBarId: 'No.7',
  topCount: 4,
  topBarId: 'No.8',
  bottomCount: 2,
  bottomBarId: 'No.6',
  sideEachCount: 1,
  sideBarId: 'No.6',
  circularCount: 10,
  startAngleDeg: 0,
  bundleCount: 1,
};

const DEFAULT_LOADS: LoadCombination[] = [
  { id: 'C1', name: '1.4D (Gravedad pura)', Pu: 3100, Mux: 65, Muy: 40 },
  { id: 'C2', name: '1.2D + 1.6L', Pu: 2850, Mux: 195, Muy: 95 },
  { id: 'C3', name: '1.2D + 1.0L + 1.0Ex', Pu: 1950, Mux: 365, Muy: 110 },
  { id: 'C4', name: '0.9D + 1.0Ex (Sismo tracción)', Pu: 780, Mux: 340, Muy: 85 },
];

const DEFAULT_METADATA: ProjectMetadata = {
  projectName: 'Edificio Torre Central — Pórticos DES',
  elementName: 'Columna C-2B (Piso 1 a Piso 2)',
  engineerName: 'Ing. Estructural M.Sc.',
  companyName: 'Diseño Estructural & Sísmico S.A.S.',
  date: new Date().toISOString().slice(0, 10),
  notes: 'Verificación flexo-compresión uniaxial y biaxial según Reglamento Colombiano de Construcción Sismo Resistente NSR-10 (Título C y Capítulo C.21).',
  logoDataUrl: null,
};

function loadInitialSaved(): {
  snapshot: ModelSnapshot;
  metadata: ProjectMetadata;
  unitSystem: UnitSystem;
  theme: ThemeMode;
} {
  const defaultBars = generatePresetBars(DEFAULT_GEOMETRY, DEFAULT_PRESET, DEFAULT_REBAR_CATALOG);
  const fallbackSnapshot: ModelSnapshot = {
    geometry: DEFAULT_GEOMETRY,
    materials: DEFAULT_MATERIALS,
    bars: defaultBars,
    placementMode: 'preset',
    preset: DEFAULT_PRESET,
    loads: DEFAULT_LOADS,
    rebarCatalog: DEFAULT_REBAR_CATALOG,
  };

  if (typeof window === 'undefined') {
    return {
      snapshot: fallbackSnapshot,
      metadata: DEFAULT_METADATA,
      unitSystem: 'SI',
      theme: 'dark',
    };
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        snapshot: fallbackSnapshot,
        metadata: DEFAULT_METADATA,
        unitSystem: 'SI',
        theme: 'dark',
      };
    }
    const parsed = JSON.parse(raw);
    if (parsed && parsed.snapshot && Array.isArray(parsed.snapshot.bars) && parsed.snapshot.geometry) {
      return {
        snapshot: {
          ...fallbackSnapshot,
          ...parsed.snapshot,
          rebarCatalog: parsed.snapshot.rebarCatalog ?? DEFAULT_REBAR_CATALOG,
        },
        metadata: { ...DEFAULT_METADATA, ...(parsed.metadata ?? {}) },
        unitSystem: parsed.unitSystem === 'MKS' ? 'MKS' : 'SI',
        theme: parsed.theme === 'light' ? 'light' : 'dark',
      };
    }
  } catch {
    // Ignorar estado corrupto en localStorage
  }

  return {
    snapshot: fallbackSnapshot,
    metadata: DEFAULT_METADATA,
    unitSystem: 'SI',
    theme: 'dark',
  };
}

function cloneSnapshot(s: ModelSnapshot): ModelSnapshot {
  return JSON.parse(JSON.stringify(s)) as ModelSnapshot;
}

export interface ColumnStoreState {
  // Modelo estructural
  geometry: SectionGeometry;
  materials: MaterialProps;
  bars: PlacedBar[];
  placementMode: PlacementMode;
  preset: RebarPresetConfig;
  loads: LoadCombination[];
  rebarCatalog: RebarSpec[];
  metadata: ProjectMetadata;

  // Preferencias de UI y visualización
  activeTab: ActiveTab;
  theme: ThemeMode;
  unitSystem: UnitSystem;
  activeAxis: BendingAxis;
  activeSense: 'positive' | 'negative';
  showNeutralAxisOverlay: boolean;
  selectedBarIds: string[];
  manualTool: 'select' | 'add';
  manualBarId: string;
  manualBundleCount: 1 | 2 | 3 | 4;
  snapOptions: SnapOptions;

  // Punto seleccionado en el diagrama / paso a paso
  selectedPointIndex: number | null;
  customNeutralAxisC: number | null;

  // Resultado del análisis estructural
  analysis: FullAnalysisOutput;
  isComputing: boolean;

  // Historial Undo / Redo
  past: ModelSnapshot[];
  future: ModelSnapshot[];

  // Acciones
  setActiveTab: (tab: ActiveTab) => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setUnitSystem: (sys: UnitSystem) => void;
  setActiveAxis: (axis: BendingAxis) => void;
  setActiveSense: (sense: 'positive' | 'negative') => void;
  setShowNeutralAxisOverlay: (show: boolean) => void;
  setSelectedPointIndex: (idx: number | null) => void;
  setCustomNeutralAxisC: (c: number | null) => void;

  updateGeometry: (patch: Partial<SectionGeometry>) => void;
  updateMaterials: (patch: Partial<MaterialProps>) => void;
  updatePreset: (patch: Partial<RebarPresetConfig>) => void;
  setPlacementMode: (mode: PlacementMode) => void;
  applyPresetNow: () => void;

  // Modo B: edición manual de barras
  setManualTool: (tool: 'select' | 'add') => void;
  setManualBarId: (barId: string) => void;
  setManualBundleCount: (cnt: 1 | 2 | 3 | 4) => void;
  updateSnapOptions: (patch: Partial<SnapOptions>) => void;
  setSelectedBarIds: (ids: string[]) => void;
  addManualBar: (x: number, y: number) => void;
  moveBarLive: (barId: string, x: number, y: number, commitHistory?: boolean) => void;
  commitHistoryCheckpoint: () => void;
  updateBarProps: (barId: string, patch: Partial<PlacedBar>) => void;
  deleteSelectedBars: () => void;
  deleteBarById: (barId: string) => void;
  mirrorSelected: (axis: 'X' | 'Y') => void;

  // Catálogo editable
  updateCatalogBar: (barId: string, patch: Partial<RebarSpec>) => void;
  resetCatalog: () => void;

  // Combinaciones de carga y metadatos
  addLoadCombination: () => void;
  updateLoadCombination: (id: string, patch: Partial<LoadCombination>) => void;
  removeLoadCombination: (id: string) => void;
  updateMetadata: (patch: Partial<ProjectMetadata>) => void;

  // Plantillas de ejemplo rápidas
  loadExampleTemplate: (kind: 'square_sym' | 'rect_des' | 'rect_asym' | 'circular_spiral') => void;

  // Guardar / Cargar JSON y Undo / Redo
  exportProjectJson: () => ProjectSaveFile;
  importProjectJson: (file: ProjectSaveFile) => void;
  undo: () => void;
  redo: () => void;

  // Selector derivado del estado actual del punto seleccionado
  getSelectedStateTrace: () => { point: InteractionPoint; trace: StepByStepTrace };
}

const initial = loadInitialSaved();
const initialAnalysis = runFullColumnAnalysis(
  initial.snapshot.geometry,
  initial.snapshot.materials,
  initial.snapshot.bars,
  initial.snapshot.loads,
  initial.snapshot.rebarCatalog,
);

function persistToStorage(state: {
  geometry: SectionGeometry;
  materials: MaterialProps;
  bars: PlacedBar[];
  placementMode: PlacementMode;
  preset: RebarPresetConfig;
  loads: LoadCombination[];
  rebarCatalog: RebarSpec[];
  metadata: ProjectMetadata;
  unitSystem: UnitSystem;
  theme: ThemeMode;
}) {
  if (typeof window === 'undefined') return;
  try {
    const payload = {
      snapshot: {
        geometry: state.geometry,
        materials: state.materials,
        bars: state.bars,
        placementMode: state.placementMode,
        preset: state.preset,
        loads: state.loads,
        rebarCatalog: state.rebarCatalog,
      },
      metadata: state.metadata,
      unitSystem: state.unitSystem,
      theme: state.theme,
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Quota exceeded o privado
  }
}

export const useColumnStore = create<ColumnStoreState>((set, get) => {
  const triggerWorkerAnalysis = () => {
    const s = get();
    set({ isComputing: true });
    persistToStorage(s);
    void analysisWorkerClient
      .analyze(s.geometry, s.materials, s.bars, s.loads, s.rebarCatalog)
      .then((output) => {
        set({ analysis: output, isComputing: false });
      });
  };

  const currentSnapshot = (): ModelSnapshot => {
    const s = get();
    return cloneSnapshot({
      geometry: s.geometry,
      materials: s.materials,
      bars: s.bars,
      placementMode: s.placementMode,
      preset: s.preset,
      loads: s.loads,
      rebarCatalog: s.rebarCatalog,
    });
  };

  const pushHistory = () => {
    const snap = currentSnapshot();
    set((s) => ({
      past: [...s.past.slice(-39), snap],
      future: [],
    }));
  };

  return {
    geometry: initial.snapshot.geometry,
    materials: initial.snapshot.materials,
    bars: initial.snapshot.bars,
    placementMode: initial.snapshot.placementMode,
    preset: initial.snapshot.preset,
    loads: initial.snapshot.loads,
    rebarCatalog: initial.snapshot.rebarCatalog,
    metadata: initial.metadata,

    activeTab: 'section',
    theme: initial.theme,
    unitSystem: initial.unitSystem,
    activeAxis: 'X',
    activeSense: 'positive',
    showNeutralAxisOverlay: true,
    selectedBarIds: [],
    manualTool: 'select',
    manualBarId: 'No.8',
    manualBundleCount: 1,
    snapOptions: {
      snapToCore: true,
      snapToBars: true,
      snapToGrid: true,
      gridStepMm: 10,
      thresholdMm: 14,
    },

    selectedPointIndex: null,
    customNeutralAxisC: null,

    analysis: initialAnalysis,
    isComputing: false,
    past: [],
    future: [],

    setActiveTab: (activeTab) => set({ activeTab }),
    setTheme: (theme) => {
      set({ theme });
      persistToStorage(get());
    },
    toggleTheme: () => {
      const next = get().theme === 'dark' ? 'light' : 'dark';
      set({ theme: next });
      persistToStorage(get());
    },
    setUnitSystem: (unitSystem) => {
      set({ unitSystem });
      persistToStorage(get());
    },
    setActiveAxis: (activeAxis) => set({ activeAxis, selectedPointIndex: null }),
    setActiveSense: (activeSense) => set({ activeSense, selectedPointIndex: null }),
    setShowNeutralAxisOverlay: (showNeutralAxisOverlay) => set({ showNeutralAxisOverlay }),
    setSelectedPointIndex: (selectedPointIndex) =>
      set({ selectedPointIndex, customNeutralAxisC: null }),
    setCustomNeutralAxisC: (customNeutralAxisC) => set({ customNeutralAxisC }),

    updateGeometry: (patch) => {
      pushHistory();
      set((s) => {
        const nextGeom: SectionGeometry = { ...s.geometry, ...patch };
        if (nextGeom.shape === 'square') {
          if (patch.b !== undefined) nextGeom.h = patch.b;
          else nextGeom.h = nextGeom.b;
        }
        let nextPreset = s.preset;
        if (nextGeom.shape === 'circular' && nextPreset.kind !== 'circular') {
          nextPreset = { ...nextPreset, kind: 'circular' };
        } else if (nextGeom.shape !== 'circular' && nextPreset.kind === 'circular') {
          nextPreset = { ...nextPreset, kind: 'perimeter' };
        }
        const nextBars =
          s.placementMode === 'preset' || patch.shape !== undefined
            ? generatePresetBars(nextGeom, nextPreset, s.rebarCatalog)
            : s.bars.map((b) => ({
                ...b,
                ...clampBarToCore(b.x, b.y, b.barId, b.bundleCount, nextGeom, s.rebarCatalog),
              }));
        return {
          geometry: nextGeom,
          preset: nextPreset,
          bars: nextBars,
          selectedBarIds: [],
        };
      });
      triggerWorkerAnalysis();
    },

    updateMaterials: (patch) => {
      pushHistory();
      set((s) => ({ materials: { ...s.materials, ...patch } }));
      triggerWorkerAnalysis();
    },

    updatePreset: (patch) => {
      pushHistory();
      set((s) => {
        const nextPreset = { ...s.preset, ...patch };
        const nextBars = generatePresetBars(s.geometry, nextPreset, s.rebarCatalog);
        return {
          preset: nextPreset,
          placementMode: 'preset',
          bars: nextBars,
          selectedBarIds: [],
        };
      });
      triggerWorkerAnalysis();
    },

    setPlacementMode: (placementMode) => {
      set({ placementMode });
      persistToStorage(get());
    },

    applyPresetNow: () => {
      pushHistory();
      set((s) => ({
        placementMode: 'preset',
        bars: generatePresetBars(s.geometry, s.preset, s.rebarCatalog),
        selectedBarIds: [],
      }));
      triggerWorkerAnalysis();
    },

    setManualTool: (manualTool) => set({ manualTool }),
    setManualBarId: (manualBarId) => set({ manualBarId }),
    setManualBundleCount: (manualBundleCount) => set({ manualBundleCount }),
    updateSnapOptions: (patch) => set((s) => ({ snapOptions: { ...s.snapOptions, ...patch } })),
    setSelectedBarIds: (selectedBarIds) => set({ selectedBarIds }),

    commitHistoryCheckpoint: () => {
      pushHistory();
    },

    addManualBar: (x, y) => {
      pushHistory();
      set((s) => {
        const clamped = clampBarToCore(
          x,
          y,
          s.manualBarId,
          s.manualBundleCount,
          s.geometry,
          s.rebarCatalog,
        );
        const maxNum = s.bars.reduce((acc, b) => {
          const m = /^B(\d+)$/.exec(b.id);
          return m ? Math.max(acc, Number(m[1])) : acc;
        }, s.bars.length);
        const newBar: PlacedBar = {
          id: `B${maxNum + 1}`,
          x: clamped.x,
          y: clamped.y,
          barId: s.manualBarId,
          bundleCount: s.manualBundleCount,
        };
        return {
          placementMode: 'manual',
          bars: [...s.bars, newBar],
          selectedBarIds: [newBar.id],
        };
      });
      triggerWorkerAnalysis();
    },

    moveBarLive: (barId, x, y, commitHistory = false) => {
      if (commitHistory) pushHistory();
      set((s) => ({
        placementMode: 'manual',
        bars: s.bars.map((b) =>
          b.id === barId
            ? {
                ...b,
                ...clampBarToCore(x, y, b.barId, b.bundleCount, s.geometry, s.rebarCatalog),
              }
            : b,
        ),
      }));
      triggerWorkerAnalysis();
    },

    updateBarProps: (barId, patch) => {
      pushHistory();
      set((s) => ({
        placementMode: 'manual',
        bars: s.bars.map((b) => {
          if (b.id !== barId) return b;
          const updated = { ...b, ...patch };
          const clamped = clampBarToCore(
            updated.x,
            updated.y,
            updated.barId,
            updated.bundleCount,
            s.geometry,
            s.rebarCatalog,
          );
          return { ...updated, ...clamped };
        }),
      }));
      triggerWorkerAnalysis();
    },

    deleteSelectedBars: () => {
      const sel = get().selectedBarIds;
      if (sel.length === 0) return;
      pushHistory();
      set((s) => ({
        placementMode: 'manual',
        bars: s.bars.filter((b) => !sel.includes(b.id)),
        selectedBarIds: [],
      }));
      triggerWorkerAnalysis();
    },

    deleteBarById: (barId) => {
      pushHistory();
      set((s) => ({
        placementMode: 'manual',
        bars: s.bars.filter((b) => b.id !== barId),
        selectedBarIds: s.selectedBarIds.filter((id) => id !== barId),
      }));
      triggerWorkerAnalysis();
    },

    mirrorSelected: (axis) => {
      if (get().selectedBarIds.length === 0) return;
      pushHistory();
      set((s) => ({
        placementMode: 'manual',
        bars: mirrorSelectedBars(s.bars, s.selectedBarIds, axis),
      }));
      triggerWorkerAnalysis();
    },

    updateCatalogBar: (barId, patch) => {
      pushHistory();
      set((s) => ({
        rebarCatalog: s.rebarCatalog.map((b) => (b.id === barId ? { ...b, ...patch } : b)),
      }));
      triggerWorkerAnalysis();
    },

    resetCatalog: () => {
      pushHistory();
      set({ rebarCatalog: DEFAULT_REBAR_CATALOG });
      triggerWorkerAnalysis();
    },

    addLoadCombination: () => {
      pushHistory();
      set((s) => {
        const nextNum = s.loads.length + 1;
        return {
          loads: [
            ...s.loads,
            {
              id: `C${Date.now().toString(36).slice(-4)}`,
              name: `Comb. ${nextNum}`,
              Pu: 1800,
              Mux: 210,
              Muy: 75,
            },
          ],
        };
      });
      triggerWorkerAnalysis();
    },

    updateLoadCombination: (id, patch) => {
      pushHistory();
      set((s) => ({
        loads: s.loads.map((l) => (l.id === id ? { ...l, ...patch } : l)),
      }));
      triggerWorkerAnalysis();
    },

    removeLoadCombination: (id) => {
      pushHistory();
      set((s) => ({
        loads: s.loads.filter((l) => l.id !== id),
      }));
      triggerWorkerAnalysis();
    },

    updateMetadata: (patch) => {
      set((s) => ({ metadata: { ...s.metadata, ...patch } }));
      persistToStorage(get());
    },

    loadExampleTemplate: (kind) => {
      pushHistory();
      const cat = get().rebarCatalog;
      if (kind === 'square_sym') {
        const geometry: SectionGeometry = {
          shape: 'square',
          b: 450,
          h: 450,
          D: 450,
          L: 3200,
          cc: 40,
          transverseType: 'ties',
          tieBarId: 'No.3',
          tieSpacing: 120,
          maxAggregateSize: 19,
          seismicCategory: 'DES',
        };
        const preset: RebarPresetConfig = {
          ...DEFAULT_PRESET,
          kind: 'perimeter',
          nx: 3,
          ny: 3,
          cornerBarId: 'No.8',
          faceBarId: 'No.8',
        };
        set({
          geometry,
          materials: { fc: 28, fy: 420, fyt: 420, Es: 200000, ecu: 0.003 },
          preset,
          placementMode: 'preset',
          bars: generatePresetBars(geometry, preset, cat),
          selectedBarIds: [],
          selectedPointIndex: null,
        });
      } else if (kind === 'rect_des') {
        const geometry = DEFAULT_GEOMETRY;
        const preset = DEFAULT_PRESET;
        set({
          geometry,
          materials: DEFAULT_MATERIALS,
          preset,
          placementMode: 'preset',
          bars: generatePresetBars(geometry, preset, cat),
          selectedBarIds: [],
          selectedPointIndex: null,
        });
      } else if (kind === 'rect_asym') {
        const geometry: SectionGeometry = {
          shape: 'rectangular',
          b: 350,
          h: 550,
          D: 550,
          L: 3000,
          cc: 40,
          transverseType: 'ties',
          tieBarId: 'No.3',
          tieSpacing: 140,
          maxAggregateSize: 19,
          seismicCategory: 'DES',
        };
        const preset: RebarPresetConfig = {
          ...DEFAULT_PRESET,
          kind: 'asymmetric',
          topCount: 4,
          topBarId: 'No.8',
          bottomCount: 2,
          bottomBarId: 'No.6',
          sideEachCount: 0,
          sideBarId: 'No.6',
        };
        set({
          geometry,
          materials: { fc: 35, fy: 420, fyt: 420, Es: 200000, ecu: 0.003 },
          preset,
          placementMode: 'preset',
          bars: generatePresetBars(geometry, preset, cat),
          selectedBarIds: [],
          selectedPointIndex: null,
        });
      } else if (kind === 'circular_spiral') {
        const geometry: SectionGeometry = {
          shape: 'circular',
          b: 550,
          h: 550,
          D: 550,
          L: 3600,
          cc: 40,
          transverseType: 'spiral',
          tieBarId: 'No.3',
          tieSpacing: 55,
          maxAggregateSize: 19,
          seismicCategory: 'DES',
        };
        const preset: RebarPresetConfig = {
          ...DEFAULT_PRESET,
          kind: 'circular',
          cornerBarId: 'No.8',
          circularCount: 10,
          startAngleDeg: 0,
        };
        set({
          geometry,
          materials: { fc: 28, fy: 420, fyt: 420, Es: 200000, ecu: 0.003 },
          preset,
          placementMode: 'preset',
          bars: generatePresetBars(geometry, preset, cat),
          selectedBarIds: [],
          selectedPointIndex: null,
        });
      }
      triggerWorkerAnalysis();
    },

    exportProjectJson: () => {
      const s = get();
      return {
        version: '1.0.0',
        metadata: s.metadata,
        unitSystem: s.unitSystem,
        snapshot: currentSnapshot(),
      };
    },

    importProjectJson: (file) => {
      if (!file || !file.snapshot || !Array.isArray(file.snapshot.bars)) return;
      pushHistory();
      set({
        geometry: file.snapshot.geometry,
        materials: file.snapshot.materials,
        bars: file.snapshot.bars,
        placementMode: file.snapshot.placementMode ?? 'manual',
        preset: file.snapshot.preset ?? DEFAULT_PRESET,
        loads: file.snapshot.loads ?? DEFAULT_LOADS,
        rebarCatalog: file.snapshot.rebarCatalog ?? DEFAULT_REBAR_CATALOG,
        metadata: { ...DEFAULT_METADATA, ...(file.metadata ?? {}) },
        unitSystem: file.unitSystem === 'MKS' ? 'MKS' : 'SI',
        selectedBarIds: [],
        selectedPointIndex: null,
      });
      triggerWorkerAnalysis();
    },

    undo: () => {
      const { past, future } = get();
      if (past.length === 0) return;
      const prev = past[past.length - 1]!;
      const curr = currentSnapshot();
      set({
        ...prev,
        past: past.slice(0, -1),
        future: [curr, ...future.slice(0, 39)],
        selectedBarIds: [],
      });
      triggerWorkerAnalysis();
    },

    redo: () => {
      const { past, future } = get();
      if (future.length === 0) return;
      const next = future[0]!;
      const curr = currentSnapshot();
      set({
        ...next,
        past: [...past, curr],
        future: future.slice(1),
        selectedBarIds: [],
      });
      triggerWorkerAnalysis();
    },

    getSelectedStateTrace: () => {
      const s = get();
      const diag = s.activeAxis === 'X' ? s.analysis.diagramX : s.analysis.diagramY;
      const branch = s.activeSense === 'positive' ? diag.positiveBranch : diag.negativeBranch;
      const notables =
        s.activeSense === 'positive' ? diag.notablePositive : diag.notableNegative;

      const alphaRad =
        s.activeAxis === 'X'
          ? s.activeSense === 'positive'
            ? Math.PI / 2
            : -Math.PI / 2
          : s.activeSense === 'positive'
            ? 0
            : Math.PI;

      if (s.customNeutralAxisC !== null && Number.isFinite(s.customNeutralAxisC) && s.customNeutralAxisC > 0) {
        return evaluateNeutralAxisState(
          s.customNeutralAxisC,
          alphaRad,
          s.geometry,
          s.materials,
          s.bars,
          s.rebarCatalog,
          s.activeAxis,
          s.activeSense,
        );
      }

      if (s.selectedPointIndex !== null && branch[s.selectedPointIndex]) {
        const pt = branch[s.selectedPointIndex]!;
        return evaluateNeutralAxisState(
          pt.c,
          alphaRad,
          s.geometry,
          s.materials,
          s.bars,
          s.rebarCatalog,
          s.activeAxis,
          s.activeSense,
        );
      }

      // Por defecto seleccionar el punto balanceado
      const bal = notables.find((n) => n.key === 'balanced') ?? notables[0];
      if (bal) {
        return { point: bal.point, trace: bal.stepTrace };
      }
      return evaluateNeutralAxisState(
        200,
        alphaRad,
        s.geometry,
        s.materials,
        s.bars,
        s.rebarCatalog,
        s.activeAxis,
        s.activeSense,
      );
    },
  };
});
