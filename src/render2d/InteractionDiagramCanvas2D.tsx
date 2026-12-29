import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Surface } from 'canvaskit-wasm';
import { useColumnStore } from '../core/store';
import type { InteractionPoint } from '../core/types';
import { toDisplayForce, toDisplayMoment } from '../core/units';
import {
  computeDefaultDiagramDomain,
  domainToScreenDiagram,
  drawInteractionDiagramScene,
  getDiagramPlotArea,
  type DiagramViewDomain,
} from './diagramScene';
import { createSkiaCanvasSurface, getSkiaBundle, type SkiaBundle } from './skiaEngine';

export const InteractionDiagramCanvas2D: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const skiaRef = useRef<SkiaBundle | null>(null);
  const surfaceRef = useRef<Surface | null>(null);

  const [size, setSize] = useState<{ w: number; h: number }>({ w: 860, h: 560 });
  const [backendName, setBackendName] = useState<string>('Skia GPU');
  const [showFullSymmetric, setShowFullSymmetric] = useState<boolean>(true);
  const [customDomain, setCustomDomain] = useState<DiagramViewDomain | null>(null);
  const [hoveredScreenPos, setHoveredScreenPos] = useState<{ x: number; y: number } | null>(null);
  const [hoveredCurvePoint, setHoveredCurvePoint] = useState<{
    point: InteractionPoint;
    sense: 'positive' | 'negative';
  } | null>(null);

  const panRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    moved: boolean;
    origDomain: DiagramViewDomain;
  } | null>(null);

  const analysis = useColumnStore((s) => s.analysis);
  const activeAxis = useColumnStore((s) => s.activeAxis);
  const activeSense = useColumnStore((s) => s.activeSense);
  const unitSystem = useColumnStore((s) => s.unitSystem);
  const theme = useColumnStore((s) => s.theme);
  const selectedPointIndex = useColumnStore((s) => s.selectedPointIndex);
  const customNeutralAxisC = useColumnStore((s) => s.customNeutralAxisC);

  const setActiveAxis = useColumnStore((s) => s.setActiveAxis);
  const setActiveSense = useColumnStore((s) => s.setActiveSense);
  const setSelectedPointIndex = useColumnStore((s) => s.setSelectedPointIndex);
  const getSelectedStateTrace = useColumnStore((s) => s.getSelectedStateTrace);

  const diagram = activeAxis === 'X' ? analysis.diagramX : analysis.diagramY;

  const getDomain = useCallback((): DiagramViewDomain => {
    if (customDomain) return customDomain;
    return computeDefaultDiagramDomain(diagram, analysis.loadChecks, unitSystem, showFullSymmetric);
  }, [customDomain, diagram, analysis.loadChecks, unitSystem, showFullSymmetric]);

  // Resetear zoom personalizado al cambiar unidades, eje o modo completo/positivo
  useEffect(() => {
    setCustomDomain(null);
  }, [unitSystem, activeAxis, showFullSymmetric]);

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

  // Redibujar diagrama P-M en GPU
  useEffect(() => {
    const b = skiaRef.current;
    const surface = surfaceRef.current;
    if (!b || !surface) return;

    const dpr = window.devicePixelRatio || 1;
    const domain = getDomain();
    const { point: selectedPoint } = getSelectedStateTrace();

    const skCanvas = surface.getCanvas();
    skCanvas.save();
    skCanvas.scale(dpr, dpr);

    drawInteractionDiagramScene(b, skCanvas, size.w, size.h, domain, {
      diagram,
      loadChecks: analysis.loadChecks,
      showFullSymmetric,
      activeSense,
      selectedPoint,
      hoveredScreenPos,
      hoveredCurvePoint,
      unitSystem,
      isDark: theme === 'dark',
    });

    skCanvas.restore();
    surface.flush();
  }, [
    backendName,
    size.w,
    size.h,
    diagram,
    analysis.loadChecks,
    showFullSymmetric,
    activeSense,
    hoveredScreenPos,
    hoveredCurvePoint,
    unitSystem,
    theme,
    selectedPointIndex,
    customNeutralAxisC,
    getDomain,
    getSelectedStateTrace,
  ]);

  // Buscar punto más cercano en las curvas de diseño o nominal
  const findNearestCurvePoint = useCallback(
    (
      sx: number,
      sy: number,
    ): { point: InteractionPoint; sense: 'positive' | 'negative'; distPx: number } | null => {
      const domain = getDomain();
      const plot = getDiagramPlotArea(size.w, size.h);
      let best: { point: InteractionPoint; sense: 'positive' | 'negative'; distPx: number } | null =
        null;

      const scanBranch = (branch: InteractionPoint[], sense: 'positive' | 'negative') => {
        for (const pt of branch) {
          const sDes = domainToScreenDiagram(
            toDisplayMoment(pt.phiMn, unitSystem),
            toDisplayForce(pt.phiPn, unitSystem),
            domain,
            plot,
          );
          const dDes = Math.hypot(sx - sDes.sx, sy - sDes.sy);
          if (!best || dDes < best.distPx) {
            best = { point: pt, sense, distPx: dDes };
          }
          const sNom = domainToScreenDiagram(
            toDisplayMoment(pt.Mn, unitSystem),
            toDisplayForce(pt.Pn, unitSystem),
            domain,
            plot,
          );
          const dNom = Math.hypot(sx - sNom.sx, sy - sNom.sy);
          if (!best || dNom < best.distPx) {
            best = { point: pt, sense, distPx: dNom };
          }
        }
      };

      scanBranch(diagram.positiveBranch, 'positive');
      if (showFullSymmetric) {
        scanBranch(diagram.negativeBranch, 'negative');
      }

      if (best && (best as { distPx: number }).distPx <= 28) {
        return best;
      }
      return null;
    },
    [diagram, showFullSymmetric, unitSystem, size.w, size.h, getDomain],
  );

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const plot = getDiagramPlotArea(size.w, size.h);
    const dom = getDomain();

    const zoom = e.deltaY < 0 ? 0.86 : 1 / 0.86;
    const relX = Math.max(0, Math.min(1, (sx - plot.left) / plot.width));
    const relY = Math.max(0, Math.min(1, (plot.bottom - sy) / plot.height));

    const curM = dom.minM + relX * (dom.maxM - dom.minM);
    const curP = dom.minP + relY * (dom.maxP - dom.minP);
    const nextSpanM = Math.max(1, (dom.maxM - dom.minM) * zoom);
    const nextSpanP = Math.max(5, (dom.maxP - dom.minP) * zoom);

    setCustomDomain({
      minM: curM - relX * nextSpanM,
      maxM: curM + (1 - relX) * nextSpanM,
      minP: curP - relY * nextSpanP,
      maxP: curP + (1 - relY) * nextSpanP,
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    e.currentTarget.setPointerCapture(e.pointerId);
    panRef.current = {
      active: true,
      startX: sx,
      startY: sy,
      moved: false,
      origDomain: getDomain(),
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    setHoveredScreenPos({ x: sx, y: sy });

    if (panRef.current?.active) {
      const dx = sx - panRef.current.startX;
      const dy = sy - panRef.current.startY;
      if (Math.hypot(dx, dy) > 3) {
        panRef.current.moved = true;
      }
      if (panRef.current.moved) {
        const plot = getDiagramPlotArea(size.w, size.h);
        const orig = panRef.current.origDomain;
        const dM = -(dx / plot.width) * (orig.maxM - orig.minM);
        const dP = (dy / plot.height) * (orig.maxP - orig.minP);
        setCustomDomain({
          minM: orig.minM + dM,
          maxM: orig.maxM + dM,
          minP: orig.minP + dP,
          maxP: orig.maxP + dP,
        });
      }
      return;
    }

    const nearest = findNearestCurvePoint(sx, sy);
    setHoveredCurvePoint(nearest ? { point: nearest.point, sense: nearest.sense } : null);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pan = panRef.current;
    panRef.current = null;
    if (pan && !pan.moved) {
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const nearest = findNearestCurvePoint(sx, sy);
      if (nearest) {
        setActiveSense(nearest.sense);
        setSelectedPointIndex(nearest.point.index);
      }
    }
  };

  const notables =
    activeSense === 'negative' && showFullSymmetric
      ? diagram.notableNegative
      : diagram.notablePositive;

  return (
    <div className="flex h-full w-full flex-col overflow-hidden rounded-lg border border-cad-border bg-cad-panel">
      {/* Barra de controles del diagrama de interacción */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cad-border bg-cad-elevated px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-cad-muted">Eje de flexión:</span>
          <button
            id="btn-axis-mx"
            type="button"
            onClick={() => setActiveAxis('X')}
            className={`rounded px-2.5 py-1 font-semibold transition ${
              activeAxis === 'X'
                ? 'bg-cad-accent text-white'
                : 'bg-cad-panel text-cad-text hover:bg-cad-border'
            }`}
          >
            Eje X (Mx)
          </button>
          <button
            id="btn-axis-my"
            type="button"
            onClick={() => setActiveAxis('Y')}
            className={`rounded px-2.5 py-1 font-semibold transition ${
              activeAxis === 'Y'
                ? 'bg-cad-accent text-white'
                : 'bg-cad-panel text-cad-text hover:bg-cad-border'
            }`}
          >
            Eje Y (My)
          </button>

          <span className="ml-2 text-cad-muted">|</span>
          <span className="font-semibold text-cad-muted">Puntos notables:</span>
          {notables.map((nb) => (
            <button
              key={nb.key}
              type="button"
              onClick={() => setSelectedPointIndex(nb.point.index)}
              className="rounded border border-cad-border bg-cad-panel px-2 py-0.5 font-mono text-[11px] text-cad-text transition hover:border-sky-500 hover:text-sky-400"
              title={nb.description}
            >
              {nb.shortLabel}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <label className="flex cursor-pointer items-center gap-1.5 text-cad-muted">
            <input
              type="checkbox"
              checked={showFullSymmetric}
              onChange={(e) => setShowFullSymmetric(e.target.checked)}
              className="accent-sky-500"
            />
            <span>Ramas +M y −M</span>
          </label>
          <button
            id="btn-reset-diagram-zoom"
            type="button"
            onClick={() => setCustomDomain(null)}
            className="rounded border border-cad-border bg-cad-panel px-2 py-1 font-mono text-cad-text hover:bg-cad-border"
          >
            Ajustar ⟲
          </button>
          <span className="rounded bg-sky-500/15 px-2 py-0.5 font-mono text-[11px] text-sky-400">
            {backendName}
          </span>
        </div>
      </div>

      <div ref={containerRef} className="relative flex-1 overflow-hidden">
        <canvas
          id="skia-diagram-canvas"
          ref={canvasRef}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => {
            setHoveredScreenPos(null);
            setHoveredCurvePoint(null);
          }}
          className="block h-full w-full cursor-crosshair"
        />
      </div>
    </div>
  );
};
