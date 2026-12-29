import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Surface } from 'canvaskit-wasm';
import { getBarById } from '../data/nsr10Bars';
import { getEquivalentBarDiameter, snapBarPosition, type SnapGuide } from '../core/rebarLayout';
import { useColumnStore } from '../core/store';
import {
  computeDefaultSectionTransform,
  drawSectionScene,
  screenToWorldSection,
  worldToScreenSection,
  type SectionViewportTransform,
} from './sectionScene';
import { createSkiaCanvasSurface, getSkiaBundle, type SkiaBundle } from './skiaEngine';

export const SectionCanvas2D: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const skiaRef = useRef<SkiaBundle | null>(null);
  const surfaceRef = useRef<Surface | null>(null);

  const [size, setSize] = useState<{ w: number; h: number }>({ w: 860, h: 560 });
  const [backendName, setBackendName] = useState<string>('Inicializando Skia WASM...');
  const [showProfiles, setShowProfiles] = useState<boolean>(true);
  const [userZoomFactor, setUserZoomFactor] = useState<number>(1);
  const [userPan, setUserPan] = useState<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const [hoveredBarId, setHoveredBarId] = useState<string | null>(null);
  const [snapGuides, setSnapGuides] = useState<SnapGuide[]>([]);
  const [ghostBar, setGhostBar] = useState<{
    x: number;
    y: number;
    barId: string;
    bundleCount: 1 | 2 | 3 | 4;
  } | null>(null);

  const dragStateRef = useRef<
    | { mode: 'none' }
    | { mode: 'pan'; startX: number; startY: number; origDx: number; origDy: number }
    | { mode: 'bar'; barId: string; moved: boolean }
  >({ mode: 'none' });

  const geometry = useColumnStore((s) => s.geometry);
  const bars = useColumnStore((s) => s.bars);
  const analysis = useColumnStore((s) => s.analysis);
  const rebarCatalog = useColumnStore((s) => s.rebarCatalog);
  const activeAxis = useColumnStore((s) => s.activeAxis);
  const activeSense = useColumnStore((s) => s.activeSense);
  const showNeutralAxisOverlay = useColumnStore((s) => s.showNeutralAxisOverlay);
  const selectedBarIds = useColumnStore((s) => s.selectedBarIds);
  const manualTool = useColumnStore((s) => s.manualTool);
  const manualBarId = useColumnStore((s) => s.manualBarId);
  const manualBundleCount = useColumnStore((s) => s.manualBundleCount);
  const snapOptions = useColumnStore((s) => s.snapOptions);
  const unitSystem = useColumnStore((s) => s.unitSystem);
  const theme = useColumnStore((s) => s.theme);
  const selectedPointIndex = useColumnStore((s) => s.selectedPointIndex);
  const customNeutralAxisC = useColumnStore((s) => s.customNeutralAxisC);

  const getSelectedStateTrace = useColumnStore((s) => s.getSelectedStateTrace);
  const setSelectedBarIds = useColumnStore((s) => s.setSelectedBarIds);
  const addManualBar = useColumnStore((s) => s.addManualBar);
  const moveBarLive = useColumnStore((s) => s.moveBarLive);
  const commitHistoryCheckpoint = useColumnStore((s) => s.commitHistoryCheckpoint);
  const deleteSelectedBars = useColumnStore((s) => s.deleteSelectedBars);
  const setManualTool = useColumnStore((s) => s.setManualTool);
  const mirrorSelected = useColumnStore((s) => s.mirrorSelected);
  const setShowNeutralAxisOverlay = useColumnStore((s) => s.setShowNeutralAxisOverlay);

  const getTransform = useCallback((): SectionViewportTransform => {
    const base = computeDefaultSectionTransform(size.w, size.h, geometry, showProfiles);
    return {
      cx: base.cx + userPan.dx,
      cy: base.cy + userPan.dy,
      scale: base.scale * userZoomFactor,
    };
  }, [size.w, size.h, geometry, showProfiles, userPan.dx, userPan.dy, userZoomFactor]);

  // Observar tamaño del contenedor
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 40 && rect.height > 40) {
        setSize({ w: Math.floor(rect.width), h: Math.floor(rect.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Cargar Skia WASM una vez
  useEffect(() => {
    let active = true;
    void getSkiaBundle().then((b) => {
      if (!active) return;
      skiaRef.current = b;
      const canvasEl = canvasRef.current;
      if (canvasEl) {
        const dpr = window.devicePixelRatio || 1;
        canvasEl.width = Math.max(1, Math.floor(size.w * dpr));
        canvasEl.height = Math.max(1, Math.floor(size.h * dpr));
        surfaceRef.current?.delete();
        const created = createSkiaCanvasSurface(b.ck, canvasEl);
        surfaceRef.current = created.surface;
        setBackendName(`Skia ${created.backend}`);
      }
    });
    return () => {
      active = false;
      surfaceRef.current?.delete();
      surfaceRef.current = null;
    };
  }, []);

  // Recrear superficie WebGL cuando cambian las dimensiones físicas
  useEffect(() => {
    const b = skiaRef.current;
    const canvasEl = canvasRef.current;
    if (!b || !canvasEl) return;
    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.max(1, Math.floor(size.w * dpr));
    const targetH = Math.max(1, Math.floor(size.h * dpr));
    if (canvasEl.width !== targetW || canvasEl.height !== targetH || !surfaceRef.current) {
      canvasEl.width = targetW;
      canvasEl.height = targetH;
      surfaceRef.current?.delete();
      const created = createSkiaCanvasSurface(b.ck, canvasEl);
      surfaceRef.current = created.surface;
      setBackendName(`Skia ${created.backend}`);
    }
  }, [size.w, size.h]);

  // Redibujar en tiempo real en GPU
  useEffect(() => {
    const b = skiaRef.current;
    const surface = surfaceRef.current;
    if (!b || !surface) return;

    const dpr = window.devicePixelRatio || 1;
    const tf = getTransform();
    const { trace } = getSelectedStateTrace();
    const diag = activeAxis === 'X' ? analysis.diagramX : analysis.diagramY;

    const skCanvas = surface.getCanvas();
    skCanvas.save();
    skCanvas.scale(dpr, dpr);

    drawSectionScene(b, skCanvas, size.w, size.h, tf, {
      geometry,
      bars,
      detailing: analysis.detailing,
      validations: analysis.validations,
      catalog: rebarCatalog,
      plasticCentroid: diag.plasticCentroid,
      trace,
      activeAxis,
      activeSense,
      showNeutralAxisOverlay,
      showProfiles,
      selectedBarIds,
      hoveredBarId,
      ghostBar,
      snapGuides,
      unitSystem,
      isDark: theme === 'dark',
    });

    skCanvas.restore();
    surface.flush();
  }, [
    backendName,
    size.w,
    size.h,
    geometry,
    bars,
    analysis,
    rebarCatalog,
    activeAxis,
    activeSense,
    showNeutralAxisOverlay,
    showProfiles,
    selectedBarIds,
    hoveredBarId,
    ghostBar,
    snapGuides,
    unitSystem,
    theme,
    selectedPointIndex,
    customNeutralAxisC,
    getTransform,
    getSelectedStateTrace,
  ]);

  // Hit-testing contra las barras longitudinales
  const hitTestBar = useCallback(
    (sx: number, sy: number): string | null => {
      const tf = getTransform();
      let bestId: string | null = null;
      let bestDist = Infinity;
      for (const bar of bars) {
        const spec = getBarById(bar.barId, rebarCatalog);
        const rPx = Math.max(
          8,
          (getEquivalentBarDiameter(spec.db, bar.bundleCount) / 2) * tf.scale + 5,
        );
        const pos = worldToScreenSection(bar.x, bar.y, tf);
        const d = Math.hypot(sx - pos.sx, sy - pos.sy);
        if (d <= rPx && d < bestDist) {
          bestDist = d;
          bestId = bar.id;
        }
      }
      return bestId;
    },
    [bars, rebarCatalog, getTransform],
  );

  // Zoom infinito centrado en el cursor
  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const sectionLimitX = showProfiles ? size.w * 0.50 : size.w;
    if (mx > sectionLimitX) return;

    const factor = e.deltaY < 0 ? 1.13 : 1 / 1.13;
    const nextZoom = Math.max(0.25, Math.min(25, userZoomFactor * factor));
    const ratio = nextZoom / userZoomFactor;

    const tf = getTransform();
    const newCx = mx - (mx - tf.cx) * ratio;
    const newCy = my - (my - tf.cy) * ratio;
    const base = computeDefaultSectionTransform(size.w, size.h, geometry, showProfiles);

    setUserZoomFactor(nextZoom);
    setUserPan({ dx: newCx - base.cx, dy: newCy - base.cy });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const sectionLimitX = showProfiles ? size.w * 0.50 : size.w;
    if (sx > sectionLimitX) return;

    e.currentTarget.setPointerCapture(e.pointerId);

    // Botón central o derecho o Alt+clic -> Paneo
    if (e.button === 1 || e.button === 2 || e.altKey) {
      dragStateRef.current = {
        mode: 'pan',
        startX: sx,
        startY: sy,
        origDx: userPan.dx,
        origDy: userPan.dy,
      };
      return;
    }

    const hitId = hitTestBar(sx, sy);

    if (manualTool === 'add' && !hitId) {
      const tf = getTransform();
      const rawWorld = screenToWorldSection(sx, sy, tf);
      const snapped = snapBarPosition(
        rawWorld.x,
        rawWorld.y,
        manualBarId,
        manualBundleCount,
        geometry,
        bars,
        null,
        snapOptions,
        rebarCatalog,
      );
      addManualBar(snapped.x, snapped.y);
      setSnapGuides([]);
      return;
    }

    if (hitId) {
      if (e.shiftKey) {
        const nextSel = selectedBarIds.includes(hitId)
          ? selectedBarIds.filter((id) => id !== hitId)
          : [...selectedBarIds, hitId];
        setSelectedBarIds(nextSel);
      } else {
        if (!selectedBarIds.includes(hitId)) {
          setSelectedBarIds([hitId]);
        }
        commitHistoryCheckpoint();
        dragStateRef.current = { mode: 'bar', barId: hitId, moved: false };
      }
    } else {
      setSelectedBarIds([]);
      dragStateRef.current = {
        mode: 'pan',
        startX: sx,
        startY: sy,
        origDx: userPan.dx,
        origDy: userPan.dy,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const drag = dragStateRef.current;

    if (drag.mode === 'pan') {
      setUserPan({
        dx: drag.origDx + (sx - drag.startX),
        dy: drag.origDy + (sy - drag.startY),
      });
      return;
    }

    if (drag.mode === 'bar') {
      const bar = bars.find((b) => b.id === drag.barId);
      if (!bar) return;
      const tf = getTransform();
      const rawWorld = screenToWorldSection(sx, sy, tf);
      const snapped = snapBarPosition(
        rawWorld.x,
        rawWorld.y,
        bar.barId,
        bar.bundleCount,
        geometry,
        bars,
        bar.id,
        snapOptions,
        rebarCatalog,
      );
      drag.moved = true;
      setSnapGuides(snapped.guides);
      moveBarLive(bar.id, snapped.x, snapped.y, false);
      return;
    }

    const sectionLimitX = showProfiles ? size.w * 0.50 : size.w;
    if (sx <= sectionLimitX) {
      const hitId = hitTestBar(sx, sy);
      setHoveredBarId(hitId);
      if (manualTool === 'add' && !hitId) {
        const tf = getTransform();
        const rawWorld = screenToWorldSection(sx, sy, tf);
        const snapped = snapBarPosition(
          rawWorld.x,
          rawWorld.y,
          manualBarId,
          manualBundleCount,
          geometry,
          bars,
          null,
          snapOptions,
          rebarCatalog,
        );
        setGhostBar({
          x: snapped.x,
          y: snapped.y,
          barId: manualBarId,
          bundleCount: manualBundleCount,
        });
        setSnapGuides(snapped.guides);
      } else {
        setGhostBar(null);
        setSnapGuides([]);
      }
    } else {
      setHoveredBarId(null);
      setGhostBar(null);
      setSnapGuides([]);
    }
  };

  const handlePointerUp = () => {
    dragStateRef.current = { mode: 'none' };
    setSnapGuides([]);
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden rounded-lg border border-cad-border bg-cad-panel">
      {/* Barra superior CAD de controles vectoriales de la sección */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cad-border bg-cad-elevated px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            id="btn-tool-select"
            type="button"
            onClick={() => setManualTool('select')}
            className={`rounded px-2.5 py-1 font-medium transition ${
              manualTool === 'select'
                ? 'bg-cad-accent text-white'
                : 'bg-cad-panel text-cad-text hover:bg-cad-border'
            }`}
            title="Seleccionar y arrastrar barras (Modo B)"
          >
            ↖ Seleccionar / Mover
          </button>
          <button
            id="btn-tool-add-bar"
            type="button"
            onClick={() => setManualTool('add')}
            className={`rounded px-2.5 py-1 font-medium transition ${
              manualTool === 'add'
                ? 'bg-cad-accent text-white'
                : 'bg-cad-panel text-cad-text hover:bg-cad-border'
            }`}
            title="Hacer clic directamente en el núcleo para insertar barra"
          >
            ⊕ Colocar Barra
          </button>
          <button
            id="btn-mirror-x"
            type="button"
            disabled={selectedBarIds.length === 0}
            onClick={() => mirrorSelected('X')}
            className="rounded bg-cad-panel px-2 py-1 text-cad-text transition hover:bg-cad-border disabled:opacity-40"
            title="Espejar selección respecto al eje X"
          >
            ⇅ Espejar X
          </button>
          <button
            id="btn-mirror-y"
            type="button"
            disabled={selectedBarIds.length === 0}
            onClick={() => mirrorSelected('Y')}
            className="rounded bg-cad-panel px-2 py-1 text-cad-text transition hover:bg-cad-border disabled:opacity-40"
            title="Espejar selección respecto al eje Y"
          >
            ⇄ Espejar Y
          </button>
          <button
            id="btn-delete-bars"
            type="button"
            disabled={selectedBarIds.length === 0}
            onClick={() => deleteSelectedBars()}
            className="rounded bg-red-600/20 px-2 py-1 text-red-400 transition hover:bg-red-600/35 disabled:opacity-35"
            title="Eliminar barras seleccionadas (Tecla Supr)"
          >
            ✕ Borrar ({selectedBarIds.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex cursor-pointer items-center gap-1.5 text-cad-muted">
            <input
              type="checkbox"
              checked={showNeutralAxisOverlay}
              onChange={(e) => setShowNeutralAxisOverlay(e.target.checked)}
              className="accent-sky-500"
            />
            <span>Eje neutro y Whitney</span>
          </label>
          <label className="flex cursor-pointer items-center gap-1.5 text-cad-muted">
            <input
              type="checkbox"
              checked={showProfiles}
              onChange={(e) => setShowProfiles(e.target.checked)}
              className="accent-sky-500"
            />
            <span>Perfiles ε / f / F</span>
          </label>
          <button
            id="btn-reset-section-zoom"
            type="button"
            onClick={() => {
              setUserZoomFactor(1);
              setUserPan({ dx: 0, dy: 0 });
            }}
            className="rounded border border-cad-border bg-cad-panel px-2 py-1 font-mono text-cad-text hover:bg-cad-border"
          >
            {(userZoomFactor * 100).toFixed(0)}% ⟲
          </button>
          <span className="rounded bg-sky-500/15 px-2 py-0.5 font-mono text-[11px] text-sky-400">
            {backendName}
          </span>
        </div>
      </div>

      {/* Lienzo vectorial Skia GPU (CERO SVG) */}
      <div ref={containerRef} className="relative flex-1 overflow-hidden">
        <canvas
          id="skia-section-canvas"
          ref={canvasRef}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onContextMenu={(e) => e.preventDefault()}
          className={`block h-full w-full ${
            manualTool === 'add' ? 'cursor-crosshair' : hoveredBarId ? 'cursor-grab' : 'cursor-default'
          }`}
        />
      </div>
    </div>
  );
};
