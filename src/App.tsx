import React, { useEffect, useState } from 'react';
import { useColumnStore, type ActiveTab } from './core/store';
import { InteractionDiagramCanvas2D } from './render2d/InteractionDiagramCanvas2D';
import { SectionCanvas2D } from './render2d/SectionCanvas2D';
import { Column3DViewer } from './render3d/Column3DViewer';
import { ReportPanel } from './report/ReportPanel';
import { StepByStepPanel } from './report/StepByStepPanel';
import { CatalogModal } from './ui/CatalogModal';
import { LeftInputsPanel } from './ui/LeftInputsPanel';
import { RightResultsPanel } from './ui/RightResultsPanel';

const TABS: Array<{ id: ActiveTab; label: string; shortcut: string }> = [
  { id: 'section', label: 'Sección', shortcut: 'Alt+1' },
  { id: 'diagram', label: 'Diagrama', shortcut: 'Alt+2' },
  { id: 'view3d', label: '3D', shortcut: 'Alt+3' },
  { id: 'steps', label: 'Paso a paso', shortcut: 'Alt+4' },
  { id: 'report', label: 'Reporte', shortcut: 'Alt+5' },
];

export const App: React.FC = () => {
  const activeTab = useColumnStore((s) => s.activeTab);
  const theme = useColumnStore((s) => s.theme);
  const unitSystem = useColumnStore((s) => s.unitSystem);
  const pastCount = useColumnStore((s) => s.past.length);
  const futureCount = useColumnStore((s) => s.future.length);

  const setActiveTab = useColumnStore((s) => s.setActiveTab);
  const toggleTheme = useColumnStore((s) => s.toggleTheme);
  const setUnitSystem = useColumnStore((s) => s.setUnitSystem);
  const undo = useColumnStore((s) => s.undo);
  const redo = useColumnStore((s) => s.redo);
  const deleteSelectedBars = useColumnStore((s) => s.deleteSelectedBars);
  const loadExampleTemplate = useColumnStore((s) => s.loadExampleTemplate);

  const [splitSectionDiagram, setSplitSectionDiagram] = useState<boolean>(false);
  const [catalogOpen, setCatalogOpen] = useState<boolean>(false);
  const [showLeftMobile, setShowLeftMobile] = useState<boolean>(false);
  const [showRightMobile, setShowRightMobile] = useState<boolean>(false);

  // Sincronizar clase dark/light en <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  // Atajos de teclado globales (Ctrl+Z, Ctrl+Y, Supr, Alt+1..5)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingText =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (isEditingText) return;
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        if (isEditingText) return;
        e.preventDefault();
        redo();
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && !isEditingText) {
        deleteSelectedBars();
        return;
      }

      if (e.altKey) {
        if (e.key === '1') setActiveTab('section');
        if (e.key === '2') setActiveTab('diagram');
        if (e.key === '3') setActiveTab('view3d');
        if (e.key === '4') setActiveTab('steps');
        if (e.key === '5') setActiveTab('report');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo, deleteSelectedBars, setActiveTab]);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-cad-bg text-cad-text">
      {/* Encabezado Superior de Ingeniería */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-cad-border bg-cad-panel px-3.5 py-2">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-sky-600 font-mono text-sm font-bold text-white">
            P·M
          </div>
          <div>
            <h1 className="text-sm font-bold leading-tight tracking-tight text-cad-text">
              Columna P–M NSR-10 — Interacción y Flexión Biaxial
            </h1>
            <p className="text-[11px] text-cad-muted">
              Título C (ACI 318-08) · Motor Vectorial GPU Skia WASM + Three.js 3D
            </p>
          </div>
        </div>

        {/* Selector rápido de ejemplos verificados + Undo/Redo + Unidades + Tema */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="hidden items-center gap-1 sm:flex">
            <span className="text-[11px] text-cad-muted">Ejemplos:</span>
            <select
              id="select-example-template"
              defaultValue="rect_des"
              onChange={(e) =>
                loadExampleTemplate(
                  e.target.value as
                    | 'square_sym'
                    | 'rect_des'
                    | 'rect_asym'
                    | 'circular_spiral',
                )
              }
              className="rounded border border-cad-border bg-cad-elevated px-2 py-1 text-xs text-cad-text"
            >
              <option value="rect_des">Rectangular DES 450×600 (10 barras)</option>
              <option value="square_sym">Cuadrada 450×450 (8 No. 8)</option>
              <option value="rect_asym">Rectangular Asimétrica 350×550 (f'c=35)</option>
              <option value="circular_spiral">Circular Espiral Ø550 (10 No. 8)</option>
            </select>
          </div>

          <div className="flex items-center rounded border border-cad-border bg-cad-elevated">
            <button
              id="btn-undo"
              type="button"
              disabled={pastCount === 0}
              onClick={undo}
              className="px-2.5 py-1 font-mono text-cad-text hover:bg-cad-border disabled:opacity-35"
              title="Deshacer (Ctrl+Z)"
            >
              ↶
            </button>
            <button
              id="btn-redo"
              type="button"
              disabled={futureCount === 0}
              onClick={redo}
              className="border-l border-cad-border px-2.5 py-1 font-mono text-cad-text hover:bg-cad-border disabled:opacity-35"
              title="Rehacer (Ctrl+Y)"
            >
              ↷
            </button>
          </div>

          {/* Conmutador de unidades SI <-> MKS */}
          <div className="flex items-center rounded border border-cad-border bg-cad-elevated p-0.5 font-mono text-[11px]">
            <button
              id="btn-unit-si"
              type="button"
              onClick={() => setUnitSystem('SI')}
              className={`rounded px-2 py-0.5 font-semibold transition ${
                unitSystem === 'SI'
                  ? 'bg-cad-accent text-white'
                  : 'text-cad-muted hover:text-cad-text'
              }`}
              title="Sistema Internacional: kN, kN·m, MPa, mm"
            >
              SI (kN, MPa)
            </button>
            <button
              id="btn-unit-mks"
              type="button"
              onClick={() => setUnitSystem('MKS')}
              className={`rounded px-2 py-0.5 font-semibold transition ${
                unitSystem === 'MKS'
                  ? 'bg-cad-accent text-white'
                  : 'text-cad-muted hover:text-cad-text'
              }`}
              title="Sistema Técnico MKS: tf, tf·m, kgf/cm², cm"
            >
              MKS (tf, kgf/cm²)
            </button>
          </div>

          {/* Tema oscuro / claro */}
          <button
            id="btn-toggle-theme"
            type="button"
            onClick={toggleTheme}
            className="rounded border border-cad-border bg-cad-elevated px-2.5 py-1 font-medium text-cad-text hover:border-sky-500"
            title="Alternar tema oscuro / claro de ingeniería"
          >
            {theme === 'dark' ? '☀ Claro' : '☾ Oscuro'}
          </button>

          {/* Botones móviles para paneles laterales */}
          <button
            type="button"
            onClick={() => setShowLeftMobile((v) => !v)}
            className="rounded border border-cad-border bg-cad-elevated px-2 py-1 lg:hidden"
          >
            Entradas
          </button>
          <button
            type="button"
            onClick={() => setShowRightMobile((v) => !v)}
            className="rounded border border-cad-border bg-cad-elevated px-2 py-1 xl:hidden"
          >
            Resultados
          </button>
        </div>
      </header>

      {/* Cuerpo Principal de 3 Columnas */}
      <div className="relative flex flex-1 overflow-hidden">
        {/* Panel Izquierdo: Entradas */}
        <div
          className={`${
            showLeftMobile ? 'absolute inset-y-0 left-0 z-30 w-80 shadow-2xl' : 'hidden'
          } h-full lg:relative lg:block lg:w-80 lg:shrink-0`}
        >
          <LeftInputsPanel onOpenCatalog={() => setCatalogOpen(true)} />
        </div>

        {/* Área Central con Pestañas */}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-cad-bg p-2.5">
          {/* Barra de Pestañas (Sección | Diagrama | 3D | Paso a paso | Reporte) */}
          <nav
            aria-label="Vistas de análisis"
            className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cad-border bg-cad-panel px-2.5 py-1.5"
          >
            <div className="flex flex-wrap items-center gap-1">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  id={`tab-${t.id}`}
                  type="button"
                  onClick={() => {
                    setSplitSectionDiagram(false);
                    setActiveTab(t.id);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                    !splitSectionDiagram && activeTab === t.id
                      ? 'bg-cad-accent text-white shadow-xs'
                      : 'text-cad-muted hover:bg-cad-elevated hover:text-cad-text'
                  }`}
                  title={`Atajo: ${t.shortcut}`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <button
              id="btn-split-view"
              type="button"
              onClick={() => setSplitSectionDiagram((v) => !v)}
              className={`rounded-md border px-2.5 py-1 text-xs font-semibold transition ${
                splitSectionDiagram
                  ? 'border-sky-500 bg-sky-500/20 text-sky-400'
                  : 'border-cad-border bg-cad-elevated text-cad-muted hover:text-cad-text'
              }`}
              title="Ver simultáneamente Sección + Diagrama P-M para observar el redibujado en tiempo real al arrastrar barras"
            >
              ⊞ Vista Simultánea (Sección + Diagrama)
            </button>
          </nav>

          {/* Contenido Dinámico Central */}
          <div className="min-h-0 flex-1 overflow-hidden">
            {splitSectionDiagram ? (
              <div className="grid h-full w-full grid-cols-1 gap-2.5 lg:grid-cols-2">
                <SectionCanvas2D />
                <InteractionDiagramCanvas2D />
              </div>
            ) : (
              <>
                {activeTab === 'section' && <SectionCanvas2D />}
                {activeTab === 'diagram' && <InteractionDiagramCanvas2D />}
                {activeTab === 'view3d' && <Column3DViewer />}
                {activeTab === 'steps' && <StepByStepPanel />}
                {activeTab === 'report' && <ReportPanel />}
              </>
            )}
          </div>
        </main>

        {/* Panel Derecho: Resultados y Validaciones */}
        <div
          className={`${
            showRightMobile ? 'absolute inset-y-0 right-0 z-30 w-80 shadow-2xl' : 'hidden'
          } h-full xl:relative xl:block xl:w-80 xl:shrink-0`}
        >
          <RightResultsPanel />
        </div>
      </div>

      {/* Modal de Base de Datos de Barras NSR-10 */}
      <CatalogModal open={catalogOpen} onClose={() => setCatalogOpen(false)} />
    </div>
  );
};

export default App;
