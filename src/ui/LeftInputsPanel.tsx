import React, { useEffect, useState } from 'react';
import { computeBeta1 } from '../data/nsr10Bars';
import { useColumnStore } from '../core/store';
import type { RebarPresetKind, SectionShape, TransverseType } from '../core/types';
import {
  fromDisplayForce,
  fromDisplayLength,
  fromDisplayMoment,
  fromDisplayStress,
  getUnitLabels,
  toDisplayForce,
  toDisplayLength,
  toDisplayMoment,
  toDisplayStress,
} from '../core/units';

interface SmartNumericInputProps {
  id?: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  decimals?: number;
  className?: string;
}

const SmartNumericInput: React.FC<SmartNumericInputProps> = ({
  id,
  value,
  onChange,
  min,
  max,
  decimals = 1,
  className = '',
}) => {
  const [text, setText] = useState<string>(() => Number(value.toFixed(decimals)).toString());
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(Number(value.toFixed(decimals)).toString());
    }
  }, [value, decimals, focused]);

  const commit = (raw: string) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      setText(Number(value.toFixed(decimals)).toString());
      return;
    }
    let clamped = parsed;
    if (min !== undefined) clamped = Math.max(min, clamped);
    if (max !== undefined) clamped = Math.min(max, clamped);
    onChange(clamped);
    setText(Number(clamped.toFixed(decimals)).toString());
  };

  return (
    <input
      id={id}
      type="number"
      step="any"
      value={text}
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        setText(e.target.value);
        const v = Number(e.target.value);
        if (Number.isFinite(v) && e.target.value.trim() !== '' && e.target.value !== '-') {
          if ((min === undefined || v >= min) && (max === undefined || v <= max)) {
            onChange(v);
          }
        }
      }}
      onBlur={(e) => {
        setFocused(false);
        commit(e.target.value);
      }}
      className={`rounded border border-cad-border bg-cad-elevated px-2 py-1 font-mono text-xs text-cad-text focus:border-sky-500 focus:outline-none ${className}`}
    />
  );
};

interface LeftInputsPanelProps {
  onOpenCatalog: () => void;
}

export const LeftInputsPanel: React.FC<LeftInputsPanelProps> = ({ onOpenCatalog }) => {
  const geometry = useColumnStore((s) => s.geometry);
  const materials = useColumnStore((s) => s.materials);
  const bars = useColumnStore((s) => s.bars);
  const placementMode = useColumnStore((s) => s.placementMode);
  const preset = useColumnStore((s) => s.preset);
  const loads = useColumnStore((s) => s.loads);
  const rebarCatalog = useColumnStore((s) => s.rebarCatalog);
  const unitSystem = useColumnStore((s) => s.unitSystem);
  const selectedBarIds = useColumnStore((s) => s.selectedBarIds);
  const manualBarId = useColumnStore((s) => s.manualBarId);
  const manualBundleCount = useColumnStore((s) => s.manualBundleCount);
  const snapOptions = useColumnStore((s) => s.snapOptions);
  const validations = useColumnStore((s) => s.analysis.validations);

  const updateGeometry = useColumnStore((s) => s.updateGeometry);
  const updateMaterials = useColumnStore((s) => s.updateMaterials);
  const updatePreset = useColumnStore((s) => s.updatePreset);
  const setPlacementMode = useColumnStore((s) => s.setPlacementMode);
  const applyPresetNow = useColumnStore((s) => s.applyPresetNow);
  const setManualBarId = useColumnStore((s) => s.setManualBarId);
  const setManualBundleCount = useColumnStore((s) => s.setManualBundleCount);
  const updateSnapOptions = useColumnStore((s) => s.updateSnapOptions);
  const setSelectedBarIds = useColumnStore((s) => s.setSelectedBarIds);
  const updateBarProps = useColumnStore((s) => s.updateBarProps);
  const deleteBarById = useColumnStore((s) => s.deleteBarById);
  const addLoadCombination = useColumnStore((s) => s.addLoadCombination);
  const updateLoadCombination = useColumnStore((s) => s.updateLoadCombination);
  const removeLoadCombination = useColumnStore((s) => s.removeLoadCombination);

  const [openSection, setOpenSection] = useState<{
    geom: boolean;
    mat: boolean;
    rebar: boolean;
    loads: boolean;
  }>({
    geom: true,
    mat: true,
    rebar: true,
    loads: true,
  });

  const u = getUnitLabels(unitSystem);
  const beta1 = computeBeta1(materials.fc);

  const imperialBars = rebarCatalog.filter((b) => b.series === 'imperial');
  const metricBars = rebarCatalog.filter((b) => b.series === 'metric');

  const renderBarOptions = () => (
    <>
      <optgroup label="NSR-10 Pulgadas (No.)">
        {imperialBars.map((b) => (
          <option key={b.id} value={b.id}>
            {b.label} ({b.nominalLabel} — {b.db} mm)
          </option>
        ))}
      </optgroup>
      <optgroup label="NSR-10 Serie Métrica (M)">
        {metricBars.map((b) => (
          <option key={b.id} value={b.id}>
            {b.label} ({b.db} mm — {b.area} mm²)
          </option>
        ))}
      </optgroup>
    </>
  );

  return (
    <aside className="flex h-full w-full flex-col overflow-y-auto border-r border-cad-border bg-cad-panel text-xs">
      {/* 1. GEOMETRÍA Y REFUERZO TRANSVERSAL */}
      <section className="border-b border-cad-border">
        <button
          type="button"
          onClick={() => setOpenSection((s) => ({ ...s, geom: !s.geom }))}
          className="flex w-full items-center justify-between bg-cad-elevated px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-cad-text"
        >
          <span>1. Geometría y Confinamiento</span>
          <span className="text-cad-muted">{openSection.geom ? '▾' : '▸'}</span>
        </button>

        {openSection.geom && (
          <div className="space-y-3 p-3.5">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-cad-muted">
                Forma de la Sección
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['square', '□ Cuadrada'],
                    ['rectangular', '▭ Rectangular'],
                    ['circular', '◯ Circular'],
                  ] as Array<[SectionShape, string]>
                ).map(([sh, lbl]) => (
                  <button
                    key={sh}
                    id={`btn-shape-${sh}`}
                    type="button"
                    onClick={() =>
                      updateGeometry({
                        shape: sh,
                        transverseType: sh === 'circular' ? geometry.transverseType : 'ties',
                      })
                    }
                    className={`rounded border px-2 py-1.5 font-semibold transition ${
                      geometry.shape === sh
                        ? 'border-sky-500 bg-sky-500/20 text-sky-400'
                        : 'border-cad-border bg-cad-elevated text-cad-muted hover:text-cad-text'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            {geometry.shape === 'circular' ? (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11px] text-cad-muted">
                    Diámetro D ({u.length})
                  </label>
                  <SmartNumericInput
                    id="input-diam-d"
                    value={toDisplayLength(geometry.D, unitSystem)}
                    onChange={(v) => updateGeometry({ D: fromDisplayLength(v, unitSystem) })}
                    min={toDisplayLength(150, unitSystem)}
                    max={toDisplayLength(3000, unitSystem)}
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-cad-muted">
                    Altura L ({u.length})
                  </label>
                  <SmartNumericInput
                    id="input-height-l"
                    value={toDisplayLength(geometry.L, unitSystem)}
                    onChange={(v) => updateGeometry({ L: fromDisplayLength(v, unitSystem) })}
                    min={toDisplayLength(500, unitSystem)}
                    max={toDisplayLength(20000, unitSystem)}
                    className="w-full"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] text-cad-muted">
                    {geometry.shape === 'square' ? `Lado b (${u.length})` : `Ancho b (${u.length})`}
                  </label>
                  <SmartNumericInput
                    id="input-width-b"
                    value={toDisplayLength(geometry.b, unitSystem)}
                    onChange={(v) => updateGeometry({ b: fromDisplayLength(v, unitSystem) })}
                    min={toDisplayLength(150, unitSystem)}
                    max={toDisplayLength(3000, unitSystem)}
                    className="w-full"
                  />
                </div>
                {geometry.shape === 'rectangular' && (
                  <div>
                    <label className="mb-1 block text-[11px] text-cad-muted">
                      Altura h ({u.length})
                    </label>
                    <SmartNumericInput
                      id="input-depth-h"
                      value={toDisplayLength(geometry.h, unitSystem)}
                      onChange={(v) => updateGeometry({ h: fromDisplayLength(v, unitSystem) })}
                      min={toDisplayLength(150, unitSystem)}
                      max={toDisplayLength(3000, unitSystem)}
                      className="w-full"
                    />
                  </div>
                )}
                <div className={geometry.shape === 'square' ? 'col-span-2' : ''}>
                  <label className="mb-1 block text-[11px] text-cad-muted">
                    Long. Columna L ({u.length})
                  </label>
                  <SmartNumericInput
                    id="input-length-l"
                    value={toDisplayLength(geometry.L, unitSystem)}
                    onChange={(v) => updateGeometry({ L: fromDisplayLength(v, unitSystem) })}
                    min={toDisplayLength(500, unitSystem)}
                    max={toDisplayLength(20000, unitSystem)}
                    className="w-full"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] text-cad-muted">
                  Recubrimiento libre cc ({u.length})
                </label>
                <SmartNumericInput
                  id="input-cover-cc"
                  value={toDisplayLength(geometry.cc, unitSystem)}
                  onChange={(v) => updateGeometry({ cc: fromDisplayLength(v, unitSystem) })}
                  min={toDisplayLength(15, unitSystem)}
                  max={toDisplayLength(150, unitSystem)}
                  className="w-full"
                />
                {geometry.cc < 40 && (
                  <p className="mt-1 text-[10px] font-medium text-amber-400">
                    ⚠ Menor a 40 mm (NSR-10 C.7.7.1)
                  </p>
                )}
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-cad-muted">
                  Agregado tmáx ({u.length})
                </label>
                <SmartNumericInput
                  id="input-agg-size"
                  value={toDisplayLength(geometry.maxAggregateSize, unitSystem)}
                  onChange={(v) =>
                    updateGeometry({ maxAggregateSize: fromDisplayLength(v, unitSystem) })
                  }
                  min={toDisplayLength(9.5, unitSystem)}
                  max={toDisplayLength(75, unitSystem)}
                  className="w-full"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] text-cad-muted">
                  Refuerzo Transversal
                </label>
                <select
                  id="select-transverse-type"
                  value={geometry.transverseType}
                  onChange={(e) =>
                    updateGeometry({ transverseType: e.target.value as TransverseType })
                  }
                  className="w-full rounded border border-cad-border bg-cad-elevated px-2 py-1 text-xs text-cad-text"
                >
                  <option value="ties">Estribos cerrados (φ=0.65)</option>
                  <option value="spiral">Espiral continua (φ=0.75)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-cad-muted">
                  Barra Estribo / Espiral
                </label>
                <select
                  id="select-tie-bar"
                  value={geometry.tieBarId}
                  onChange={(e) => updateGeometry({ tieBarId: e.target.value })}
                  className="w-full rounded border border-cad-border bg-cad-elevated px-2 py-1 text-xs text-cad-text"
                >
                  {rebarCatalog
                    .filter((b) => b.db <= 19.5)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label} ({b.db} mm)
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] text-cad-muted">
                  Paso / Separación s ({u.length})
                </label>
                <SmartNumericInput
                  value={toDisplayLength(geometry.tieSpacing, unitSystem)}
                  onChange={(v) => updateGeometry({ tieSpacing: fromDisplayLength(v, unitSystem) })}
                  min={toDisplayLength(30, unitSystem)}
                  max={toDisplayLength(500, unitSystem)}
                  className="w-full"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-cad-muted">
                  Disipación Sísmica
                </label>
                <select
                  value={geometry.seismicCategory}
                  onChange={(e) =>
                    updateGeometry({
                      seismicCategory: e.target.value as 'DES' | 'DMO' | 'DMI',
                    })
                  }
                  className="w-full rounded border border-cad-border bg-cad-elevated px-2 py-1 text-xs text-cad-text"
                >
                  <option value="DES">DES (1% ≤ ρ ≤ 4%)</option>
                  <option value="DMO">DMO (1% ≤ ρ ≤ 6%)</option>
                  <option value="DMI">DMI (1% ≤ ρ ≤ 8%)</option>
                </select>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 2. MATERIALES */}
      <section className="border-b border-cad-border">
        <button
          type="button"
          onClick={() => setOpenSection((s) => ({ ...s, mat: !s.mat }))}
          className="flex w-full items-center justify-between bg-cad-elevated px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-cad-text"
        >
          <span>2. Materiales (Concreto y Acero)</span>
          <span className="text-cad-muted">{openSection.mat ? '▾' : '▸'}</span>
        </button>

        {openSection.mat && (
          <div className="space-y-3 p-3.5">
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-[11px] text-cad-muted">
                  Concreto f'c ({u.stress})
                </label>
                <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] text-sky-400">
                  β₁ = {beta1.toFixed(3)}
                </span>
              </div>
              <div className="mb-1.5 flex gap-1">
                {[21, 28, 35, 42].map((fcPreset) => (
                  <button
                    key={fcPreset}
                    type="button"
                    onClick={() => updateMaterials({ fc: fcPreset })}
                    className={`flex-1 rounded border py-1 font-mono text-[11px] transition ${
                      Math.abs(materials.fc - fcPreset) < 0.1
                        ? 'border-sky-500 bg-sky-500/20 font-bold text-sky-400'
                        : 'border-cad-border bg-cad-elevated text-cad-muted hover:text-cad-text'
                    }`}
                  >
                    {fcPreset} MPa
                  </button>
                ))}
              </div>
              <SmartNumericInput
                id="input-fc"
                value={toDisplayStress(materials.fc, unitSystem)}
                onChange={(v) => updateMaterials({ fc: fromDisplayStress(v, unitSystem) })}
                min={toDisplayStress(14, unitSystem)}
                max={toDisplayStress(100, unitSystem)}
                className="w-full"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] text-cad-muted">
                  Fluencia fy ({u.stress})
                </label>
                <SmartNumericInput
                  id="input-fy"
                  value={toDisplayStress(materials.fy, unitSystem)}
                  onChange={(v) => updateMaterials({ fy: fromDisplayStress(v, unitSystem) })}
                  min={toDisplayStress(240, unitSystem)}
                  max={toDisplayStress(700, unitSystem)}
                  className="w-full"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-cad-muted">
                  Módulo Es ({u.stress})
                </label>
                <SmartNumericInput
                  id="input-es"
                  value={toDisplayStress(materials.Es, unitSystem)}
                  onChange={(v) => updateMaterials({ Es: fromDisplayStress(v, unitSystem) })}
                  min={toDisplayStress(150000, unitSystem)}
                  max={toDisplayStress(250000, unitSystem)}
                  decimals={0}
                  className="w-full"
                />
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 3. COLOCACIÓN DEL ACERO LONGITUDINAL (MODO A Y MODO B) */}
      <section className="border-b border-cad-border">
        <button
          type="button"
          onClick={() => setOpenSection((s) => ({ ...s, rebar: !s.rebar }))}
          className="flex w-full items-center justify-between bg-cad-elevated px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-cad-text"
        >
          <span>3. Acero Longitudinal NSR-10</span>
          <span className="text-cad-muted">{openSection.rebar ? '▾' : '▸'}</span>
        </button>

        {openSection.rebar && (
          <div className="space-y-3 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="grid flex-1 grid-cols-2 gap-1 rounded border border-cad-border bg-cad-elevated p-0.5">
                <button
                  id="btn-mode-preset"
                  type="button"
                  onClick={() => {
                    setPlacementMode('preset');
                    applyPresetNow();
                  }}
                  className={`rounded py-1 font-semibold transition ${
                    placementMode === 'preset'
                      ? 'bg-cad-accent text-white'
                      : 'text-cad-muted hover:text-cad-text'
                  }`}
                >
                  Modo A: Plantillas
                </button>
                <button
                  id="btn-mode-manual"
                  type="button"
                  onClick={() => setPlacementMode('manual')}
                  className={`rounded py-1 font-semibold transition ${
                    placementMode === 'manual'
                      ? 'bg-cad-accent text-white'
                      : 'text-cad-muted hover:text-cad-text'
                  }`}
                >
                  Modo B: Manual
                </button>
              </div>
              <button
                id="btn-open-catalog"
                type="button"
                onClick={onOpenCatalog}
                className="rounded border border-cad-border bg-cad-elevated px-2 py-1.5 text-[11px] font-semibold text-sky-400 hover:border-sky-500"
                title="Ver y editar base de datos de barras NSR-10"
              >
                Catálogo
              </button>
            </div>

            {placementMode === 'preset' ? (
              <div className="space-y-2.5 rounded border border-cad-border bg-cad-elevated/40 p-2.5">
                {geometry.shape === 'circular' ? (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="mb-1 block text-[11px] text-cad-muted">
                          N° de barras
                        </label>
                        <input
                          type="number"
                          min={geometry.transverseType === 'spiral' ? 6 : 4}
                          max={36}
                          value={preset.circularCount}
                          onChange={(e) =>
                            updatePreset({ circularCount: Math.max(4, Number(e.target.value)) })
                          }
                          className="w-full rounded border border-cad-border bg-cad-elevated px-2 py-1 font-mono text-cad-text"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-cad-muted">
                          Rotación inicial (°)
                        </label>
                        <SmartNumericInput
                          value={preset.startAngleDeg}
                          onChange={(v) => updatePreset({ startAngleDeg: v })}
                          min={-180}
                          max={180}
                          className="w-full"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-cad-muted">
                        Designación de Barra NSR-10
                      </label>
                      <select
                        value={preset.cornerBarId}
                        onChange={(e) => updatePreset({ cornerBarId: e.target.value })}
                        className="w-full rounded border border-cad-border bg-cad-elevated px-2 py-1 text-cad-text"
                      >
                        {renderBarOptions()}
                      </select>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <label className="mb-1 block text-[11px] text-cad-muted">
                        Configuración Preestablecida
                      </label>
                      <select
                        id="select-preset-kind"
                        value={preset.kind}
                        onChange={(e) =>
                          updatePreset({ kind: e.target.value as RebarPresetKind })
                        }
                        className="w-full rounded border border-cad-border bg-cad-elevated px-2 py-1 text-cad-text"
                      >
                        <option value="corners">4 Barras en esquinas</option>
                        <option value="perimeter">Perimetral uniforme (nx × ny)</option>
                        <option value="two-faces-x">Dos caras opuestas (Sup. e Inf.)</option>
                        <option value="two-faces-y">Dos caras opuestas (Izq. y Der.)</option>
                        <option value="asymmetric">Asimétrica (Sup. ≠ Inf. + Laterales)</option>
                      </select>
                    </div>

                    {(preset.kind === 'perimeter' || preset.kind === 'two-faces-x') && (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="mb-1 block text-[11px] text-cad-muted">
                            Barras horiz. (nx)
                          </label>
                          <input
                            type="number"
                            min={2}
                            max={14}
                            value={preset.nx}
                            onChange={(e) =>
                              updatePreset({ nx: Math.max(2, Number(e.target.value)) })
                            }
                            className="w-full rounded border border-cad-border bg-cad-elevated px-2 py-1 font-mono text-cad-text"
                          />
                        </div>
                        {preset.kind === 'perimeter' && (
                          <div>
                            <label className="mb-1 block text-[11px] text-cad-muted">
                              Barras vert. (ny)
                            </label>
                            <input
                              type="number"
                              min={2}
                              max={14}
                              value={preset.ny}
                              onChange={(e) =>
                                updatePreset({ ny: Math.max(2, Number(e.target.value)) })
                              }
                              className="w-full rounded border border-cad-border bg-cad-elevated px-2 py-1 font-mono text-cad-text"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {preset.kind === 'two-faces-y' && (
                      <div>
                        <label className="mb-1 block text-[11px] text-cad-muted">
                          Barras por cara vertical (ny)
                        </label>
                        <input
                          type="number"
                          min={2}
                          max={14}
                          value={preset.ny}
                          onChange={(e) =>
                            updatePreset({ ny: Math.max(2, Number(e.target.value)) })
                          }
                          className="w-full rounded border border-cad-border bg-cad-elevated px-2 py-1 font-mono text-cad-text"
                        />
                      </div>
                    )}

                    {preset.kind === 'asymmetric' ? (
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="mb-0.5 block text-[10px] text-cad-muted">
                              Cara Sup. (cant.)
                            </label>
                            <input
                              type="number"
                              min={2}
                              max={12}
                              value={preset.topCount}
                              onChange={(e) =>
                                updatePreset({ topCount: Math.max(2, Number(e.target.value)) })
                              }
                              className="w-full rounded border border-cad-border bg-cad-elevated px-2 py-1 font-mono text-cad-text"
                            />
                          </div>
                          <div>
                            <label className="mb-0.5 block text-[10px] text-cad-muted">
                              Barra Sup.
                            </label>
                            <select
                              value={preset.topBarId}
                              onChange={(e) => updatePreset({ topBarId: e.target.value })}
                              className="w-full rounded border border-cad-border bg-cad-elevated px-1.5 py-1 text-cad-text"
                            >
                              {renderBarOptions()}
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="mb-0.5 block text-[10px] text-cad-muted">
                              Cara Inf. (cant.)
                            </label>
                            <input
                              type="number"
                              min={2}
                              max={12}
                              value={preset.bottomCount}
                              onChange={(e) =>
                                updatePreset({ bottomCount: Math.max(2, Number(e.target.value)) })
                              }
                              className="w-full rounded border border-cad-border bg-cad-elevated px-2 py-1 font-mono text-cad-text"
                            />
                          </div>
                          <div>
                            <label className="mb-0.5 block text-[10px] text-cad-muted">
                              Barra Inf.
                            </label>
                            <select
                              value={preset.bottomBarId}
                              onChange={(e) => updatePreset({ bottomBarId: e.target.value })}
                              className="w-full rounded border border-cad-border bg-cad-elevated px-1.5 py-1 text-cad-text"
                            >
                              {renderBarOptions()}
                            </select>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="mb-1 block text-[11px] text-cad-muted">
                            Barra Esquinas
                          </label>
                          <select
                            value={preset.cornerBarId}
                            onChange={(e) => updatePreset({ cornerBarId: e.target.value })}
                            className="w-full rounded border border-cad-border bg-cad-elevated px-1.5 py-1 text-cad-text"
                          >
                            {renderBarOptions()}
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-cad-muted">
                            Barra Caras
                          </label>
                          <select
                            value={preset.faceBarId}
                            onChange={(e) => updatePreset({ faceBarId: e.target.value })}
                            className="w-full rounded border border-cad-border bg-cad-elevated px-1.5 py-1 text-cad-text"
                          >
                            {renderBarOptions()}
                          </select>
                        </div>
                      </div>
                    )}
                  </>
                )}

                <div>
                  <label className="mb-1 block text-[11px] text-cad-muted">
                    Agrupación (Individual / Paquetes C.7.6.6)
                  </label>
                  <select
                    value={preset.bundleCount}
                    onChange={(e) =>
                      updatePreset({ bundleCount: Number(e.target.value) as 1 | 2 | 3 | 4 })
                    }
                    className="w-full rounded border border-cad-border bg-cad-elevated px-2 py-1 text-cad-text"
                  >
                    <option value={1}>1 barra individual por posición</option>
                    <option value={2}>Paquete de 2 barras</option>
                    <option value={3}>Paquete de 3 barras</option>
                    <option value={4}>Paquete de 4 barras</option>
                  </select>
                </div>
              </div>
            ) : (
              /* MODO B: CONTROLES MANUALES Y SNAPPING */
              <div className="space-y-2.5 rounded border border-sky-500/30 bg-sky-500/5 p-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-cad-muted">
                      Barra al insertar
                    </label>
                    <select
                      value={manualBarId}
                      onChange={(e) => setManualBarId(e.target.value)}
                      className="w-full rounded border border-cad-border bg-cad-elevated px-1.5 py-1 text-cad-text"
                    >
                      {renderBarOptions()}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-cad-muted">Paquete</label>
                    <select
                      value={manualBundleCount}
                      onChange={(e) =>
                        setManualBundleCount(Number(e.target.value) as 1 | 2 | 3 | 4)
                      }
                      className="w-full rounded border border-cad-border bg-cad-elevated px-1.5 py-1 text-cad-text"
                    >
                      <option value={1}>1× Individual</option>
                      <option value={2}>2× Paquete</option>
                      <option value={3}>3× Paquete</option>
                      <option value={4}>4× Paquete</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap gap-3 text-[11px] text-cad-muted">
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={snapOptions.snapToCore}
                      onChange={(e) => updateSnapOptions({ snapToCore: e.target.checked })}
                      className="accent-sky-500"
                    />
                    Snap núcleo
                  </label>
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={snapOptions.snapToBars}
                      onChange={(e) => updateSnapOptions({ snapToBars: e.target.checked })}
                      className="accent-sky-500"
                    />
                    Snap barras
                  </label>
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={snapOptions.snapToGrid}
                      onChange={(e) => updateSnapOptions({ snapToGrid: e.target.checked })}
                      className="accent-sky-500"
                    />
                    Grilla
                  </label>
                </div>
              </div>
            )}

            {/* Tabla numérica sincronizada de todas las barras colocadas */}
            <div>
              <div className="mb-1 flex items-center justify-between text-[11px] text-cad-muted">
                <span className="font-semibold">
                  Tabla Sincronizada ({bars.length} posiciones)
                </span>
                <span>x, y en {u.length}</span>
              </div>
              <div className="max-h-52 overflow-y-auto rounded border border-cad-border">
                <table className="w-full text-left font-mono text-[11px]">
                  <thead className="sticky top-0 border-b border-cad-border bg-cad-elevated text-[10px] text-cad-muted">
                    <tr>
                      <th className="px-1.5 py-1">ID</th>
                      <th className="px-1.5 py-1">x</th>
                      <th className="px-1.5 py-1">y</th>
                      <th className="px-1.5 py-1">Barra</th>
                      <th className="px-1 py-1"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cad-border">
                    {bars.map((bar) => {
                      const isSel = selectedBarIds.includes(bar.id);
                      const hasErr = Boolean(validations.barErrors[bar.id]?.length);
                      return (
                        <tr
                          key={bar.id}
                          onClick={() => setSelectedBarIds([bar.id])}
                          className={`cursor-pointer ${
                            hasErr
                              ? 'bg-red-500/15'
                              : isSel
                                ? 'bg-sky-500/15'
                                : 'hover:bg-cad-elevated/60'
                          }`}
                        >
                          <td
                            className={`px-1.5 py-1 font-bold ${
                              hasErr ? 'text-red-400' : 'text-sky-400'
                            }`}
                          >
                            {bar.id}
                          </td>
                          <td className="px-1 py-0.5">
                            <SmartNumericInput
                              value={toDisplayLength(bar.x, unitSystem)}
                              onChange={(v) =>
                                updateBarProps(bar.id, { x: fromDisplayLength(v, unitSystem) })
                              }
                              className="w-14 px-1 py-0.5 text-[11px]"
                            />
                          </td>
                          <td className="px-1 py-0.5">
                            <SmartNumericInput
                              value={toDisplayLength(bar.y, unitSystem)}
                              onChange={(v) =>
                                updateBarProps(bar.id, { y: fromDisplayLength(v, unitSystem) })
                              }
                              className="w-14 px-1 py-0.5 text-[11px]"
                            />
                          </td>
                          <td className="px-1 py-0.5">
                            <select
                              value={bar.barId}
                              onChange={(e) => updateBarProps(bar.id, { barId: e.target.value })}
                              className="w-18 rounded border border-cad-border bg-cad-elevated px-1 py-0.5 text-[11px] text-cad-text"
                            >
                              {rebarCatalog.map((spec) => (
                                <option key={spec.id} value={spec.id}>
                                  {spec.label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-1 py-0.5 text-center">
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                deleteBarById(bar.id);
                              }}
                              className="text-cad-muted hover:text-red-400"
                              title="Eliminar barra"
                            >
                              ✕
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 4. COMBINACIONES DE CARGA MAYORADAS */}
      <section className="border-b border-cad-border">
        <button
          type="button"
          onClick={() => setOpenSection((s) => ({ ...s, loads: !s.loads }))}
          className="flex w-full items-center justify-between bg-cad-elevated px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-cad-text"
        >
          <span>4. Combinaciones de Carga</span>
          <span className="text-cad-muted">{openSection.loads ? '▾' : '▸'}</span>
        </button>

        {openSection.loads && (
          <div className="space-y-2.5 p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-cad-muted">
                Pu ({u.force}), Mux/Muy ({u.moment})
              </span>
              <button
                id="btn-add-load"
                type="button"
                onClick={addLoadCombination}
                className="rounded bg-sky-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-sky-500"
              >
                + Combinación
              </button>
            </div>

            <div className="space-y-2">
              {loads.map((ld) => (
                <div
                  key={ld.id}
                  className="rounded border border-cad-border bg-cad-elevated/50 p-2"
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-sky-400">{ld.id}</span>
                    <input
                      type="text"
                      value={ld.name}
                      onChange={(e) => updateLoadCombination(ld.id, { name: e.target.value })}
                      className="flex-1 rounded border border-cad-border bg-cad-elevated px-1.5 py-0.5 text-[11px] text-cad-text"
                    />
                    <button
                      type="button"
                      onClick={() => removeLoadCombination(ld.id)}
                      className="text-cad-muted hover:text-red-400"
                    >
                      ✕
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <div>
                      <span className="block text-[10px] text-cad-muted">Pu</span>
                      <SmartNumericInput
                        value={toDisplayForce(ld.Pu, unitSystem)}
                        onChange={(v) =>
                          updateLoadCombination(ld.id, { Pu: fromDisplayForce(v, unitSystem) })
                        }
                        className="w-full px-1.5 py-0.5"
                      />
                    </div>
                    <div>
                      <span className="block text-[10px] text-cad-muted">Mux</span>
                      <SmartNumericInput
                        value={toDisplayMoment(ld.Mux, unitSystem)}
                        onChange={(v) =>
                          updateLoadCombination(ld.id, { Mux: fromDisplayMoment(v, unitSystem) })
                        }
                        className="w-full px-1.5 py-0.5"
                      />
                    </div>
                    <div>
                      <span className="block text-[10px] text-cad-muted">Muy</span>
                      <SmartNumericInput
                        value={toDisplayMoment(ld.Muy, unitSystem)}
                        onChange={(v) =>
                          updateLoadCombination(ld.id, { Muy: fromDisplayMoment(v, unitSystem) })
                        }
                        className="w-full px-1.5 py-0.5"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </aside>
  );
};
