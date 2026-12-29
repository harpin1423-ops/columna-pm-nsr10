import React from 'react';
import { useColumnStore } from '../core/store';
import {
  formatArea,
  formatForce,
  formatLength,
  formatMoment,
} from '../core/units';

export const RightResultsPanel: React.FC = () => {
  const analysis = useColumnStore((s) => s.analysis);
  const activeAxis = useColumnStore((s) => s.activeAxis);
  const activeSense = useColumnStore((s) => s.activeSense);
  const unitSystem = useColumnStore((s) => s.unitSystem);
  const isComputing = useColumnStore((s) => s.isComputing);
  const selectedPointIndex = useColumnStore((s) => s.selectedPointIndex);
  const customNeutralAxisC = useColumnStore((s) => s.customNeutralAxisC);

  const getSelectedStateTrace = useColumnStore((s) => s.getSelectedStateTrace);
  const setActiveTab = useColumnStore((s) => s.setActiveTab);

  // Suscribir para que reactualice cuando cambia el punto seleccionado
  void selectedPointIndex;
  void customNeutralAxisC;
  const { point, trace } = getSelectedStateTrace();

  const diag = activeAxis === 'X' ? analysis.diagramX : analysis.diagramY;
  const { validations, loadChecks } = analysis;

  return (
    <aside className="flex h-full w-full flex-col overflow-y-auto border-l border-cad-border bg-cad-panel text-xs">
      {/* 1. RESUMEN DE RESISTENCIAS EXTREMAS */}
      <div className="border-b border-cad-border p-3.5">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-bold uppercase tracking-wider text-cad-text">
            Capacidad Estructural
          </h2>
          <span className="font-mono text-[10px] text-cad-muted">
            {isComputing ? 'Calculando...' : `${analysis.computeTimeMs.toFixed(1)} ms`}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded border border-cad-border bg-cad-elevated p-2">
            <div className="text-[10px] text-cad-muted">Tope Diseño (φPn,máx)</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-sky-400">
              {formatForce(diag.phiPnMax, unitSystem)}
            </div>
          </div>
          <div className="rounded border border-cad-border bg-cad-elevated p-2">
            <div className="text-[10px] text-cad-muted">Compresión Pura (P₀)</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-amber-400">
              {formatForce(diag.P0, unitSystem)}
            </div>
          </div>
          <div className="rounded border border-cad-border bg-cad-elevated p-2">
            <div className="text-[10px] text-cad-muted">Cuantía Acero (ρ)</div>
            <div
              className={`mt-0.5 font-mono text-sm font-bold ${
                validations.rho >= 0.01 && validations.rho <= 0.04
                  ? 'text-emerald-400'
                  : 'text-red-400'
              }`}
            >
              {(validations.rho * 100).toFixed(2)} %
            </div>
          </div>
          <div className="rounded border border-cad-border bg-cad-elevated p-2">
            <div className="text-[10px] text-cad-muted">Área Total Acero (Ast)</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-cad-text">
              {formatArea(validations.Ast, unitSystem)}
            </div>
          </div>
        </div>
      </div>

      {/* 2. ESTADO DEL PUNTO SELECCIONADO EN LA CURVA */}
      <div className="border-b border-cad-border p-3.5">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-bold uppercase tracking-wider text-cad-text">
            Estado Seleccionado ({activeSense === 'positive' ? '+' : '−'}M{activeAxis.toLowerCase()})
          </h2>
          <button
            type="button"
            onClick={() => setActiveTab('steps')}
            className="text-[11px] font-semibold text-sky-400 hover:underline"
          >
            Ver Paso a Paso →
          </button>
        </div>

        <div className="space-y-1.5 rounded border border-cad-border bg-cad-elevated p-2.5 font-mono text-[11px]">
          <div className="flex justify-between">
            <span className="text-cad-muted">Eje neutro c:</span>
            <span className="font-semibold text-cad-text">
              {point.c === Infinity
                ? '∞ (Comp. pura)'
                : point.c === -Infinity
                  ? '-∞ (Trac. pura)'
                  : formatLength(point.c, unitSystem)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-cad-muted">Bloque Whitney a:</span>
            <span>{formatLength(point.a, unitSystem)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-cad-muted">Deformación εt / Factor φ:</span>
            <span>
              {Number.isFinite(point.et) ? point.et.toFixed(4) : '∞'} /{' '}
              <strong className="text-sky-400">{point.phi.toFixed(3)}</strong>
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-cad-muted">Régimen NSR-10:</span>
            <span
              className={
                trace.zone === 'compression'
                  ? 'text-sky-400'
                  : trace.zone === 'tension'
                    ? 'text-emerald-400'
                    : 'text-amber-400'
              }
            >
              {trace.zone === 'compression'
                ? 'Compresión'
                : trace.zone === 'tension'
                  ? 'Tracción'
                  : 'Transición'}
            </span>
          </div>
          <div className="border-t border-cad-border pt-1.5 flex justify-between">
            <span className="text-cad-muted">Nominal (Pn, Mn):</span>
            <span className="text-amber-400">
              {formatForce(point.Pn, unitSystem, 0)} | {formatMoment(point.Mn, unitSystem, 0)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-cad-muted">Diseño (φPn, φMn):</span>
            <span className="font-bold text-emerald-400">
              {formatForce(point.phiPn, unitSystem, 0)} | {formatMoment(point.phiMn, unitSystem, 0)}
            </span>
          </div>
        </div>
      </div>

      {/* 3. VERIFICACIÓN DEMANDA / CAPACIDAD DE CARGAS */}
      <div className="border-b border-cad-border p-3.5">
        <h2 className="mb-2 font-bold uppercase tracking-wider text-cad-text">
          Demanda / Capacidad (Radial y Bresler)
        </h2>

        {loadChecks.length === 0 ? (
          <p className="text-cad-muted">Sin combinaciones de carga definidas.</p>
        ) : (
          <div className="space-y-2">
            {loadChecks.map((lc) => {
              const pct = Math.min(100, lc.dcRatioBiaxialExact * 100);
              return (
                <div
                  key={lc.loadId}
                  className="rounded border border-cad-border bg-cad-elevated p-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-cad-text">
                      <span className="font-mono text-sky-400">{lc.loadId}</span> · {lc.name}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                        lc.passesBiaxial
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'bg-red-500/20 text-red-400'
                      }`}
                    >
                      {lc.passesBiaxial ? 'CUMPLE' : 'NO CUMPLE'}
                    </span>
                  </div>

                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-cad-bg">
                    <div
                      className={`h-full transition-all ${
                        lc.passesBiaxial
                          ? lc.dcRatioBiaxialExact > 0.85
                            ? 'bg-amber-400'
                            : 'bg-emerald-500'
                          : 'bg-red-500'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  <div className="mt-1.5 flex justify-between font-mono text-[10px] text-cad-muted">
                    <span>D/C 3D: <strong className="text-cad-text">{lc.dcRatioBiaxialExact.toFixed(3)}</strong></span>
                    <span>Bresler: {lc.dcRatioBresler.toFixed(3)}</span>
                    <span>X:{lc.dcRatioX.toFixed(2)} Y:{lc.dcRatioY.toFixed(2)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 4. VALIDACIONES NORMATIVAS NSR-10 EN TIEMPO REAL */}
      <div className="p-3.5">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-bold uppercase tracking-wider text-cad-text">
            Chequeos Normativos NSR-10
          </h2>
          <span
            className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold ${
              validations.allPassed
                ? 'bg-emerald-500/15 text-emerald-400'
                : 'bg-red-500/20 text-red-400'
            }`}
          >
            {validations.allPassed ? 'OK NSR-10' : 'OBSERVACIONES'}
          </span>
        </div>

        <div className="space-y-2">
          {validations.items.map((item) => (
            <div
              key={item.id}
              className={`rounded border p-2 ${
                item.severity === 'ok'
                  ? 'border-cad-border bg-cad-elevated/60'
                  : item.severity === 'warning'
                    ? 'border-amber-500/40 bg-amber-500/10'
                    : 'border-red-500/45 bg-red-500/10'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-semibold text-cad-text">
                  {item.severity === 'ok' ? '✓ ' : item.severity === 'warning' ? '⚠ ' : '✕ '}
                  {item.title}
                </span>
                <span className="shrink-0 font-mono text-[10px] text-sky-400">
                  {item.clause.replace('NSR-10 ', '')}
                </span>
              </div>
              <div className="mt-1 flex justify-between font-mono text-[10px] text-cad-muted">
                <span>Actual: <strong className="text-cad-text">{item.currentValue}</strong></span>
                <span>Req: {item.limitValue}</span>
              </div>
              {item.severity !== 'ok' && (
                <p className="mt-1 text-[11px] text-cad-muted">{item.message}</p>
              )}
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
};
