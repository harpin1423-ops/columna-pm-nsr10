import React, { useState } from 'react';
import type { BarSeries } from '../data/nsr10Bars';
import { useColumnStore } from '../core/store';

interface CatalogModalProps {
  open: boolean;
  onClose: () => void;
}

export const CatalogModal: React.FC<CatalogModalProps> = ({ open, onClose }) => {
  const rebarCatalog = useColumnStore((s) => s.rebarCatalog);
  const updateCatalogBar = useColumnStore((s) => s.updateCatalogBar);
  const resetCatalog = useColumnStore((s) => s.resetCatalog);
  const [seriesFilter, setSeriesFilter] = useState<BarSeries | 'all'>('all');

  if (!open) return null;

  const filtered = rebarCatalog.filter((b) =>
    seriesFilter === 'all' ? true : b.series === seriesFilter,
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs">
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-cad-border bg-cad-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-cad-border bg-cad-elevated px-4 py-3">
          <div>
            <h2 className="text-sm font-bold text-cad-text">
              Base de Datos Interna de Barras de Refuerzo NSR-10 (Editable)
            </h2>
            <p className="text-xs text-cad-muted">
              Tablas C.3.5.3-1 (octavos de pulgada No. 2–No. 18) y C.3.5.3-2 (serie métrica 6M–55M).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded bg-cad-panel px-2.5 py-1 text-xs font-bold text-cad-muted hover:text-cad-text"
          >
            ✕ Cerrar
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cad-border px-4 py-2.5 text-xs">
          <div className="flex items-center gap-1.5">
            {(['all', 'imperial', 'metric'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setSeriesFilter(f)}
                className={`rounded px-2.5 py-1 font-medium ${
                  seriesFilter === f
                    ? 'bg-cad-accent text-white'
                    : 'bg-cad-elevated text-cad-muted hover:text-cad-text'
                }`}
              >
                {f === 'all'
                  ? 'Todas las series'
                  : f === 'imperial'
                    ? 'Serie en Pulgadas (No. 2 – No. 18)'
                    : 'Serie Métrica (6M – 55M)'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={resetCatalog}
            className="rounded border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 font-medium text-amber-400 hover:bg-amber-500/25"
          >
            Restaurar valores oficiales NSR-10
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          <table className="w-full border-collapse text-left font-mono text-xs">
            <thead>
              <tr className="border-b border-cad-border bg-cad-elevated text-[11px] text-cad-muted">
                <th className="px-2.5 py-2">Barra</th>
                <th className="px-2.5 py-2">Serie</th>
                <th className="px-2.5 py-2">Ø Nominal</th>
                <th className="px-2.5 py-2">db (mm)</th>
                <th className="px-2.5 py-2">Área (mm²)</th>
                <th className="px-2.5 py-2">Masa (kg/m)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cad-border">
              {filtered.map((bar) => (
                <tr key={bar.id} className="hover:bg-cad-elevated/40">
                  <td className="px-2.5 py-1.5 font-bold text-sky-400">{bar.label}</td>
                  <td className="px-2.5 py-1.5 text-cad-muted">
                    {bar.series === 'imperial' ? 'Pulgadas' : 'Métrica'}
                  </td>
                  <td className="px-2.5 py-1.5">{bar.nominalLabel}</td>
                  <td className="px-2.5 py-1.5">
                    <input
                      type="number"
                      step="0.1"
                      min="3"
                      value={bar.db}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (v > 0) updateCatalogBar(bar.id, { db: v });
                      }}
                      className="w-20 rounded border border-cad-border bg-cad-elevated px-2 py-0.5 text-cad-text"
                    />
                  </td>
                  <td className="px-2.5 py-1.5">
                    <input
                      type="number"
                      step="0.1"
                      min="5"
                      value={bar.area}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (v > 0) updateCatalogBar(bar.id, { area: v });
                      }}
                      className="w-24 rounded border border-cad-border bg-cad-elevated px-2 py-0.5 text-cad-text"
                    />
                  </td>
                  <td className="px-2.5 py-1.5">
                    <input
                      type="number"
                      step="0.001"
                      min="0.05"
                      value={bar.mass}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (v > 0) updateCatalogBar(bar.id, { mass: v });
                      }}
                      className="w-24 rounded border border-cad-border bg-cad-elevated px-2 py-0.5 text-cad-text"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
