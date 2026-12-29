import React, { useMemo, useRef, useState } from 'react';
import { getEffectiveDims } from '../core/rebarLayout';
import { useColumnStore, type ProjectSaveFile } from '../core/store';
import {
  formatArea,
  formatForce,
  formatLength,
  formatStress,
  getUnitLabels,
  toDisplayForce,
  toDisplayLength,
  toDisplayMoment,
} from '../core/units';
import {
  computeSteelTakeoff,
  downloadDiagramCsvExcel,
  downloadProjectJson,
  exportPrintableHtmlReport,
  generateAndDownloadDetailedPdf,
} from './exporters';

export const ReportPanel: React.FC = () => {
  const metadata = useColumnStore((s) => s.metadata);
  const geometry = useColumnStore((s) => s.geometry);
  const materials = useColumnStore((s) => s.materials);
  const bars = useColumnStore((s) => s.bars);
  const analysis = useColumnStore((s) => s.analysis);
  const rebarCatalog = useColumnStore((s) => s.rebarCatalog);
  const unitSystem = useColumnStore((s) => s.unitSystem);

  const updateMetadata = useColumnStore((s) => s.updateMetadata);
  const exportProjectJson = useColumnStore((s) => s.exportProjectJson);
  const importProjectJson = useColumnStore((s) => s.importProjectJson);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [showAllPoints, setShowAllPoints] = useState<boolean>(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  const u = getUnitLabels(unitSystem);
  const dims = getEffectiveDims(geometry);
  const takeoff = useMemo(
    () => computeSteelTakeoff(geometry, bars, analysis, rebarCatalog),
    [geometry, bars, analysis, rebarCatalog],
  );

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        updateMetadata({ logoDataUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as ProjectSaveFile;
        importProjectJson(parsed);
      } catch {
        alert('Archivo JSON inválido.');
      }
    };
    reader.readAsText(file);
  };

  const handleGeneratePdf = async () => {
    setBusyAction('pdf');
    try {
      await generateAndDownloadDetailedPdf({
        metadata,
        geometry,
        materials,
        bars,
        analysis,
        catalog: rebarCatalog,
        unitSystem,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateHtml = async () => {
    setBusyAction('html');
    try {
      await exportPrintableHtmlReport({
        metadata,
        geometry,
        materials,
        bars,
        analysis,
        catalog: rebarCatalog,
        unitSystem,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const displayedPoints = showAllPoints
    ? analysis.diagramX.positiveBranch
    : analysis.diagramX.positiveBranch.filter((p, idx) => Boolean(p.notableKey) || idx % 8 === 0);

  const allLoadsPass = analysis.loadChecks.every((l) => l.passesBiaxial);
  const maxDc = analysis.loadChecks.reduce((m, l) => Math.max(m, l.dcRatioBiaxialExact), 0);

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto rounded-lg border border-cad-border bg-cad-bg p-4">
      {/* Barra de exportación rápida (PDF 300 DPI, HTML Imprimible, CSV/Excel, JSON) */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cad-border bg-cad-panel p-3">
        <div>
          <h2 className="text-sm font-bold text-cad-text">
            Memoria Técnica Detallada y Exportación (NSR-10)
          </h2>
          <p className="text-xs text-cad-muted">
            Incluye planos vectoriales Skia ≥ 300 DPI, renders 3D, desarrollo paso a paso, despiece en kg y tabla completa.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            id="btn-export-pdf"
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleGeneratePdf()}
            className="rounded bg-sky-600 px-3 py-1.5 font-semibold text-white shadow transition hover:bg-sky-500 disabled:opacity-50"
          >
            {busyAction === 'pdf' ? 'Generando PDF 300 DPI...' : '⬇ Descargar PDF Técnico (300 DPI)'}
          </button>

          <button
            id="btn-export-html"
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleGenerateHtml()}
            className="rounded border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 font-semibold text-sky-400 transition hover:bg-sky-500/25 disabled:opacity-50"
          >
            {busyAction === 'html' ? 'Renderizando HTML...' : '🖨 Exportar HTML Imprimible'}
          </button>

          <button
            id="btn-export-csv"
            type="button"
            onClick={() =>
              downloadDiagramCsvExcel(analysis, unitSystem, metadata.elementName)
            }
            className="rounded border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 font-semibold text-emerald-400 transition hover:bg-emerald-500/25"
          >
            ▤ Exportar CSV / Excel
          </button>

          <button
            id="btn-export-json"
            type="button"
            onClick={() => downloadProjectJson(exportProjectJson())}
            className="rounded border border-cad-border bg-cad-elevated px-2.5 py-1.5 font-medium text-cad-text hover:bg-cad-border"
          >
            Guardar JSON
          </button>

          <button
            id="btn-import-json"
            type="button"
            onClick={() => jsonInputRef.current?.click()}
            className="rounded border border-cad-border bg-cad-elevated px-2.5 py-1.5 font-medium text-cad-text hover:bg-cad-border"
          >
            Cargar JSON
          </button>
          <input
            ref={jsonInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportJson}
            className="hidden"
          />
        </div>
      </div>

      {/* Edición de portada y metadatos del reporte */}
      <div className="mb-4 grid gap-3 rounded-lg border border-cad-border bg-cad-panel p-4 md:grid-cols-3">
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-cad-muted">Proyecto</label>
          <input
            type="text"
            value={metadata.projectName}
            onChange={(e) => updateMetadata({ projectName: e.target.value })}
            className="w-full rounded border border-cad-border bg-cad-elevated px-2.5 py-1.5 text-xs text-cad-text"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-cad-muted">
            Elemento Estructural
          </label>
          <input
            type="text"
            value={metadata.elementName}
            onChange={(e) => updateMetadata({ elementName: e.target.value })}
            className="w-full rounded border border-cad-border bg-cad-elevated px-2.5 py-1.5 text-xs text-cad-text"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-cad-muted">
            Ingeniero Calculista
          </label>
          <input
            type="text"
            value={metadata.engineerName}
            onChange={(e) => updateMetadata({ engineerName: e.target.value })}
            className="w-full rounded border border-cad-border bg-cad-elevated px-2.5 py-1.5 text-xs text-cad-text"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-cad-muted">
            Empresa / Consultora
          </label>
          <input
            type="text"
            value={metadata.companyName}
            onChange={(e) => updateMetadata({ companyName: e.target.value })}
            className="w-full rounded border border-cad-border bg-cad-elevated px-2.5 py-1.5 text-xs text-cad-text"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-cad-muted">Fecha</label>
          <input
            type="date"
            value={metadata.date}
            onChange={(e) => updateMetadata({ date: e.target.value })}
            className="w-full rounded border border-cad-border bg-cad-elevated px-2.5 py-1.5 text-xs text-cad-text"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-cad-muted">
            Logo de Portada (PNG)
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => logoInputRef.current?.click()}
              className="rounded border border-cad-border bg-cad-elevated px-2.5 py-1.5 text-xs text-cad-text hover:border-sky-500"
            >
              {metadata.logoDataUrl ? 'Cambiar Logo' : 'Cargar Logo PNG'}
            </button>
            {metadata.logoDataUrl && (
              <>
                <img
                  src={metadata.logoDataUrl}
                  alt="Logo"
                  className="h-7 w-7 rounded bg-white object-contain p-0.5"
                />
                <button
                  type="button"
                  onClick={() => updateMetadata({ logoDataUrl: null })}
                  className="text-xs text-red-400 hover:underline"
                >
                  Quitar
                </button>
              </>
            )}
            <input
              ref={logoInputRef}
              type="file"
              accept="image/png"
              onChange={handleLogoUpload}
              className="hidden"
            />
          </div>
        </div>
        <div className="md:col-span-3">
          <label className="mb-1 block text-[11px] font-semibold text-cad-muted">
            Observaciones y Notas Técnicas
          </label>
          <textarea
            rows={2}
            value={metadata.notes}
            onChange={(e) => updateMetadata({ notes: e.target.value })}
            className="w-full rounded border border-cad-border bg-cad-elevated px-2.5 py-1.5 text-xs text-cad-text"
          />
        </div>
      </div>

      {/* Vista previa estructurada del documento técnico */}
      <div className="space-y-4 rounded-lg border border-cad-border bg-cad-panel p-5 text-xs">
        <div className="flex flex-wrap items-center justify-between border-b border-cad-border pb-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-sky-400">
              Vista Previa Interactiva — Memoria Estructural NSR-10
            </div>
            <h3 className="text-base font-bold text-cad-text">
              {metadata.projectName} — {metadata.elementName}
            </h3>
          </div>
          <div
            className={`rounded px-3 py-1 font-mono text-xs font-bold ${
              analysis.validations.allPassed && allLoadsPass
                ? 'bg-emerald-500/15 text-emerald-400'
                : 'bg-red-500/15 text-red-400'
            }`}
          >
            {analysis.validations.allPassed && allLoadsPass
              ? `DISEÑO CONFORME NSR-10 (D/C máx = ${maxDc.toFixed(2)})`
              : 'REQUIERE AJUSTE DE DISEÑO'}
          </div>
        </div>

        {/* Resumen ejecutivo */}
        <div className="grid gap-3 sm:grid-cols-4">
          <div className="rounded border border-cad-border bg-cad-elevated p-3">
            <div className="text-[11px] text-cad-muted">Geometría y Área Bruta</div>
            <div className="mt-1 font-mono text-sm font-bold text-cad-text">
              {geometry.shape === 'circular'
                ? `Ø ${formatLength(dims.D, unitSystem, 0)}`
                : `${formatLength(dims.b, unitSystem, 0)} × ${formatLength(dims.h, unitSystem, 0)}`}
            </div>
            <div className="font-mono text-[11px] text-cad-muted">
              Ag = {formatArea(dims.Ag, unitSystem)}
            </div>
          </div>

          <div className="rounded border border-cad-border bg-cad-elevated p-3">
            <div className="text-[11px] text-cad-muted">Materiales</div>
            <div className="mt-1 font-mono text-sm font-bold text-cad-text">
              f'c = {formatStress(materials.fc, unitSystem)}
            </div>
            <div className="font-mono text-[11px] text-cad-muted">
              fy = {formatStress(materials.fy, unitSystem)}
            </div>
          </div>

          <div className="rounded border border-cad-border bg-cad-elevated p-3">
            <div className="text-[11px] text-cad-muted">Acero Total en Columna</div>
            <div className="mt-1 font-mono text-sm font-bold text-sky-400">
              {takeoff.grandTotalKg.toFixed(1)} kg
            </div>
            <div className="font-mono text-[11px] text-cad-muted">
              ρ = {(analysis.validations.rho * 100).toFixed(2)} % ({bars.length} pos.)
            </div>
          </div>

          <div className="rounded border border-cad-border bg-cad-elevated p-3">
            <div className="text-[11px] text-cad-muted">Tope Axial Diseño (φPn,máx)</div>
            <div className="mt-1 font-mono text-sm font-bold text-emerald-400">
              {formatForce(analysis.diagramX.phiPnMax, unitSystem)}
            </div>
            <div className="font-mono text-[11px] text-cad-muted">
              P₀ = {formatForce(analysis.diagramX.P0, unitSystem)}
            </div>
          </div>
        </div>

        {/* Tabla de cantidades de acero */}
        <div>
          <h4 className="mb-2 font-semibold text-cad-text">
            1. Tabla de Barras Longitudinales y Cantidades de Obra (L = {(geometry.L / 1000).toFixed(2)} m)
          </h4>
          <div className="overflow-x-auto rounded border border-cad-border">
            <table className="w-full text-left font-mono text-xs">
              <thead className="border-b border-cad-border bg-cad-elevated text-[11px] text-cad-muted">
                <tr>
                  <th className="px-2.5 py-1.5">ID</th>
                  <th className="px-2.5 py-1.5">Designación</th>
                  <th className="px-2.5 py-1.5">x ({u.length})</th>
                  <th className="px-2.5 py-1.5">y ({u.length})</th>
                  <th className="px-2.5 py-1.5">Ø (mm)</th>
                  <th className="px-2.5 py-1.5">Área ({u.area})</th>
                  <th className="px-2.5 py-1.5">Masa (kg/m)</th>
                  <th className="px-2.5 py-1.5">Masa Total (kg)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cad-border">
                {takeoff.rows.map((r) => (
                  <tr key={r.barId}>
                    <td className="px-2.5 py-1 font-semibold text-sky-400">{r.barId}</td>
                    <td className="px-2.5 py-1">{r.designation}</td>
                    <td className="px-2.5 py-1">{toDisplayLength(r.xMm, unitSystem).toFixed(1)}</td>
                    <td className="px-2.5 py-1">{toDisplayLength(r.yMm, unitSystem).toFixed(1)}</td>
                    <td className="px-2.5 py-1">{r.dbMm.toFixed(1)}</td>
                    <td className="px-2.5 py-1">{formatArea(r.areaMm2, unitSystem)}</td>
                    <td className="px-2.5 py-1">{r.massKgPerM.toFixed(3)}</td>
                    <td className="px-2.5 py-1 font-semibold">{r.totalMassKg.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Tabla de puntos notables */}
        <div>
          <h4 className="mb-2 font-semibold text-cad-text">
            2. Resumen de Puntos Notables del Diagrama de Interacción (+Mx)
          </h4>
          <div className="overflow-x-auto rounded border border-cad-border">
            <table className="w-full text-left font-mono text-xs">
              <thead className="border-b border-cad-border bg-cad-elevated text-[11px] text-cad-muted">
                <tr>
                  <th className="px-2.5 py-1.5">Estado Notable</th>
                  <th className="px-2.5 py-1.5">Numeral</th>
                  <th className="px-2.5 py-1.5">c ({u.length})</th>
                  <th className="px-2.5 py-1.5">Pn ({u.force})</th>
                  <th className="px-2.5 py-1.5">Mn ({u.moment})</th>
                  <th className="px-2.5 py-1.5">εt</th>
                  <th className="px-2.5 py-1.5">φ</th>
                  <th className="px-2.5 py-1.5">φPn ({u.force})</th>
                  <th className="px-2.5 py-1.5">φMn ({u.moment})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cad-border">
                {analysis.diagramX.notablePositive.map((nb) => (
                  <tr key={nb.key}>
                    <td className="px-2.5 py-1.5 font-sans font-semibold text-cad-text">
                      {nb.label}
                    </td>
                    <td className="px-2.5 py-1.5 text-sky-400">{nb.clause}</td>
                    <td className="px-2.5 py-1.5">
                      {nb.point.c === Infinity
                        ? '∞'
                        : nb.point.c === -Infinity
                          ? '-∞'
                          : toDisplayLength(nb.point.c, unitSystem).toFixed(1)}
                    </td>
                    <td className="px-2.5 py-1.5">
                      {toDisplayForce(nb.point.Pn, unitSystem).toFixed(1)}
                    </td>
                    <td className="px-2.5 py-1.5">
                      {toDisplayMoment(nb.point.Mn, unitSystem).toFixed(1)}
                    </td>
                    <td className="px-2.5 py-1.5">
                      {Number.isFinite(nb.point.et) ? nb.point.et.toFixed(4) : '∞'}
                    </td>
                    <td className="px-2.5 py-1.5">{nb.point.phi.toFixed(3)}</td>
                    <td className="px-2.5 py-1.5 font-bold text-emerald-400">
                      {toDisplayForce(nb.point.phiPn, unitSystem).toFixed(1)}
                    </td>
                    <td className="px-2.5 py-1.5 font-bold text-sky-400">
                      {toDisplayMoment(nb.point.phiMn, unitSystem).toFixed(1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Tabla completa de puntos del diagrama */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h4 className="font-semibold text-cad-text">
              3. Tabla de Puntos de la Curva (+Mx — {analysis.diagramX.positiveBranch.length} estados calculados)
            </h4>
            <button
              type="button"
              onClick={() => setShowAllPoints((v) => !v)}
              className="rounded border border-cad-border bg-cad-elevated px-2.5 py-1 text-[11px] text-sky-400 hover:border-sky-500"
            >
              {showAllPoints
                ? 'Mostrar resumen compacto'
                : `Ver los ${analysis.diagramX.positiveBranch.length} puntos completos`}
            </button>
          </div>
          <div className="max-h-72 overflow-y-auto rounded border border-cad-border">
            <table className="w-full text-left font-mono text-xs">
              <thead className="sticky top-0 border-b border-cad-border bg-cad-elevated text-[11px] text-cad-muted">
                <tr>
                  <th className="px-2 py-1.5">#</th>
                  <th className="px-2 py-1.5">c ({u.length})</th>
                  <th className="px-2 py-1.5">a ({u.length})</th>
                  <th className="px-2 py-1.5">Pn ({u.force})</th>
                  <th className="px-2 py-1.5">Mn ({u.moment})</th>
                  <th className="px-2 py-1.5">εt</th>
                  <th className="px-2 py-1.5">φ</th>
                  <th className="px-2 py-1.5">φPn ({u.force})</th>
                  <th className="px-2 py-1.5">φMn ({u.moment})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cad-border">
                {displayedPoints.map((pt) => (
                  <tr
                    key={pt.index}
                    className={pt.notableKey ? 'bg-sky-500/10 font-semibold' : ''}
                  >
                    <td className="px-2 py-1">{pt.index}</td>
                    <td className="px-2 py-1">
                      {pt.c === Infinity
                        ? '∞'
                        : pt.c === -Infinity
                          ? '-∞'
                          : toDisplayLength(pt.c, unitSystem).toFixed(1)}
                    </td>
                    <td className="px-2 py-1">{toDisplayLength(pt.a, unitSystem).toFixed(1)}</td>
                    <td className="px-2 py-1">{toDisplayForce(pt.Pn, unitSystem).toFixed(1)}</td>
                    <td className="px-2 py-1">{toDisplayMoment(pt.Mn, unitSystem).toFixed(1)}</td>
                    <td className="px-2 py-1">
                      {Number.isFinite(pt.et) ? pt.et.toFixed(4) : '∞'}
                    </td>
                    <td className="px-2 py-1">{pt.phi.toFixed(3)}</td>
                    <td className="px-2 py-1">{toDisplayForce(pt.phiPn, unitSystem).toFixed(1)}</td>
                    <td className="px-2 py-1">{toDisplayMoment(pt.phiMn, unitSystem).toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
