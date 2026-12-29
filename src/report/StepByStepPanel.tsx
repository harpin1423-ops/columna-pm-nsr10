import React, { useMemo, useState } from 'react';
import katex from 'katex';
import { useColumnStore } from '../core/store';
import type { StepByStepTrace, UnitSystem } from '../core/types';
import {
  fromDisplayLength,
  getUnitLabels,
  toDisplayArea,
  toDisplayForce,
  toDisplayLength,
  toDisplayMoment,
  toDisplayStress,
} from '../core/units';

export function renderLatex(tex: string, displayMode = true): string {
  try {
    return katex.renderToString(tex, {
      displayMode,
      throwOnError: false,
      strict: false,
    });
  } catch {
    return tex;
  }
}

const KatexBlock: React.FC<{ tex: string; display?: boolean }> = ({ tex, display = true }) => {
  const html = useMemo(() => renderLatex(tex, display), [tex, display]);
  return (
    <div
      className="overflow-x-auto py-1 text-cad-text"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};

interface DerivationStepCardProps {
  stepNumber: string;
  title: string;
  clause: string;
  generalTex: string;
  substitutedTex: string;
  resultTex: string;
  note?: string;
}

const DerivationStepCard: React.FC<DerivationStepCardProps> = ({
  stepNumber,
  title,
  clause,
  generalTex,
  substitutedTex,
  resultTex,
  note,
}) => (
  <div className="rounded-lg border border-cad-border bg-cad-panel p-4 shadow-sm">
    <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-cad-border pb-2">
      <div className="flex items-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded bg-sky-500/20 font-mono text-xs font-bold text-sky-400">
          {stepNumber}
        </span>
        <h3 className="text-sm font-semibold text-cad-text">{title}</h3>
      </div>
      <span className="rounded border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-mono text-[11px] text-sky-400">
        {clause}
      </span>
    </div>

    <div className="grid gap-2 text-xs">
      <div className="rounded bg-cad-elevated/60 px-3 py-2">
        <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-cad-muted">
          1. Fórmula General
        </div>
        <KatexBlock tex={generalTex} />
      </div>

      <div className="rounded bg-cad-elevated/60 px-3 py-2">
        <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-cad-muted">
          2. Sustitución Numérica
        </div>
        <KatexBlock tex={substitutedTex} />
      </div>

      <div className="rounded border border-emerald-500/25 bg-emerald-500/10 px-3 py-2">
        <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
          3. Resultado y Unidades
        </div>
        <KatexBlock tex={resultTex} />
      </div>

      {note && <p className="mt-1 text-xs text-cad-muted">{note}</p>}
    </div>
  </div>
);

/**
 * Construye las expresiones LaTeX completas (general, sustituida y resultado) para cualquier estado `trace`
 * reutilizable tanto en la pestaña Paso a Paso como en el Reporte HTML imprimible.
 */
export function buildStepDerivationsLatex(
  tr: StepByStepTrace,
  fcMPa: number,
  fyMPa: number,
  EsMPa: number,
  ecu: number,
  shape: 'square' | 'rectangular' | 'circular',
  bMm: number,
  hMm: number,
  DMm: number,
  transverseType: 'ties' | 'spiral',
  unitSystem: UnitSystem,
) {
  const u = getUnitLabels(unitSystem);
  const fcD = toDisplayStress(fcMPa, unitSystem);
  const fyD = toDisplayStress(fyMPa, unitSystem);
  const EsD = toDisplayStress(EsMPa, unitSystem);
  const AgD = toDisplayArea(tr.Ag, unitSystem);
  const AstD = toDisplayArea(tr.Ast, unitSystem);
  const HD = toDisplayLength(tr.sectionDepth, unitSystem);
  const ycD = toDisplayLength(tr.yc, unitSystem);
  const dtD = toDisplayLength(tr.dt, unitSystem);

  const cStr =
    tr.c === Infinity
      ? '\\infty'
      : tr.c === -Infinity
        ? '-\\infty'
        : toDisplayLength(tr.c, unitSystem).toFixed(2);
  const aD = toDisplayLength(tr.a, unitSystem);
  const AcompD = toDisplayArea(tr.Acomp, unitSystem);
  const yBarCompD = toDisplayLength(tr.concreteCentroidDepth, unitSystem);
  const CcD = toDisplayForce(tr.Cc, unitSystem);
  const McD = toDisplayMoment(tr.concreteMoment, unitSystem);
  const sumFsiD = toDisplayForce(tr.sumFsi, unitSystem);
  const sumMsD = toDisplayMoment(tr.sumSteelMoment, unitSystem);
  const PnD = toDisplayForce(tr.Pn, unitSystem);
  const MnD = toDisplayMoment(tr.Mn, unitSystem);
  const phiPnRawD = toDisplayForce(tr.phiPnRaw, unitSystem);
  const phiPnMaxD = toDisplayForce(tr.phiPnMax, unitSystem);
  const phiPnD = toDisplayForce(tr.phiPn, unitSystem);
  const phiMnD = toDisplayMoment(tr.phiMn, unitSystem);

  // Paso 1: Propiedades geométricas y materiales
  const agFormula =
    shape === 'circular'
      ? 'A_g = \\frac{\\pi D^2}{4}, \\quad \\rho = \\frac{A_{st}}{A_g}, \\quad \\varepsilon_y = \\frac{f_y}{E_s}'
      : 'A_g = b \\cdot h, \\quad \\rho = \\frac{A_{st}}{A_g}, \\quad \\varepsilon_y = \\frac{f_y}{E_s}';

  const agSub =
    shape === 'circular'
      ? `A_g = \\frac{\\pi (${toDisplayLength(DMm, unitSystem).toFixed(1)})^2}{4} = ${AgD.toFixed(1)}\\text{ ${u.area}}, \\quad \\rho = \\frac{${AstD.toFixed(2)}}{${AgD.toFixed(1)}}, \\quad \\varepsilon_y = \\frac{${fyD.toFixed(1)}}{${EsD.toFixed(0)}}`
      : `A_g = ${toDisplayLength(bMm, unitSystem).toFixed(1)} \\times ${toDisplayLength(hMm, unitSystem).toFixed(1)} = ${AgD.toFixed(1)}\\text{ ${u.area}}, \\quad \\rho = \\frac{${AstD.toFixed(2)}}{${AgD.toFixed(1)}}, \\quad \\varepsilon_y = \\frac{${fyD.toFixed(1)}}{${EsD.toFixed(0)}}`;

  const betaGeneral =
    fcMPa <= 28
      ? "\\beta_1 = 0.85 \\quad (\\text{para } f'_c \\le 28\\text{ MPa})"
      : "\\beta_1 = \\max\\!\\left(0.65,\\; 0.85 - 0.05\\frac{f'_c - 28}{7}\\right)";

  const step1 = {
    general: `${agFormula} \\\\[4pt] ${betaGeneral}`,
    substituted: `${agSub} \\\\[4pt] \\beta_1(${fcMPa.toFixed(1)}\\text{ MPa}) = ${tr.beta1.toFixed(3)}, \\quad y_c = ${ycD.toFixed(2)}\\text{ ${u.length}}, \\quad d_t = ${dtD.toFixed(2)}\\text{ ${u.length}}`,
    result: `A_g = ${AgD.toFixed(1)}\\text{ ${u.area}}, \\quad A_{st} = ${AstD.toFixed(2)}\\text{ ${u.area}}, \\quad \\rho = ${(tr.rho * 100).toFixed(2)}\\%, \\quad \\beta_1 = ${tr.beta1.toFixed(3)}, \\quad \\varepsilon_y = ${tr.ey.toFixed(5)}`,
  };

  // Paso 2: Eje neutro c y profundidad del bloque de Whitney a
  const step2 = {
    general: 'a = \\min(\\beta_1 \\cdot c,\\; H)',
    substituted:
      tr.c === Infinity
        ? `c \\to \\infty \\implies a = H = ${HD.toFixed(2)}\\text{ ${u.length}}`
        : tr.c === -Infinity
          ? 'c \\to -\\infty \\;(\\text{Tracción pura}) \\implies a = 0'
          : `a = \\min\\!\\left(${tr.beta1.toFixed(3)} \\times ${cStr},\\; ${HD.toFixed(2)}\\right)`,
    result: `c = ${cStr}${Number.isFinite(tr.c) ? `\\text{ ${u.length}}` : ''}, \\quad a = ${aD.toFixed(2)}\\text{ ${u.length}}`,
  };

  // Paso 3: Compatibilidad de deformaciones en el acero (ejemplo con barra extrema comprimida y traccionada)
  const firstBar = tr.bars.reduce((prev, curr) => (curr.di < prev.di ? curr : prev), tr.bars[0]!);
  const lastBar = tr.bars.reduce((prev, curr) => (curr.di > prev.di ? curr : prev), tr.bars[0]!);

  const step3 = {
    general:
      "\\varepsilon_{si} = \\varepsilon_{cu}\\frac{c - d_i}{c}, \\quad f_{si} = \\operatorname{clamp}(E_s \\varepsilon_{si}, -f_y, f_y), \\quad F_{si} = A_{si}\\bigl(f_{si} - \\delta_i \\cdot 0.85 f'_c\\bigr)",
    substituted: Number.isFinite(tr.c)
      ? `\\text{Barra sup. (${firstBar.barId}): } \\varepsilon_s = ${ecu}\\frac{${cStr} - ${toDisplayLength(firstBar.di, unitSystem).toFixed(2)}}{${cStr}} = ${firstBar.esi.toFixed(5)} \\implies f_s = ${toDisplayStress(firstBar.fsi, unitSystem).toFixed(1)}\\text{ ${u.stress}} \\\\[4pt] \\text{Barra ext. (${lastBar.barId}): } \\varepsilon_s = ${ecu}\\frac{${cStr} - ${toDisplayLength(lastBar.di, unitSystem).toFixed(2)}}{${cStr}} = ${lastBar.esi.toFixed(5)} \\implies f_s = ${toDisplayStress(lastBar.fsi, unitSystem).toFixed(1)}\\text{ ${u.stress}}`
      : `\\text{Estado límite uniforme en las } ${tr.bars.length} \\text{ barras: } f_{si} = ${tr.c === Infinity ? '+' : '-'}${fyD.toFixed(1)}\\text{ ${u.stress}}`,
    result: `\\sum_{i=1}^{${tr.bars.length}} F_{si} = ${sumFsiD.toFixed(2)}\\text{ ${u.force}}, \\quad \\sum_{i=1}^{${tr.bars.length}} F_{si}(y_c - d_i) = ${sumMsD.toFixed(2)}\\text{ ${u.moment}}`,
  };

  // Paso 4: Fuerza resultante del bloque de concreto Cc y brazo
  const ccAreaGeneral =
    shape === 'circular'
      ? "A_{\\text{comp}} = R^2(\\phi_c - \\sin\\phi_c\\cos\\phi_c), \\quad C_c = 0.85 f'_c A_{\\text{comp}}, \\quad M_c = C_c(y_c - \\bar{y}_{\\text{comp}})"
      : "A_{\\text{comp}} = b \\cdot a, \\quad C_c = 0.85 f'_c A_{\\text{comp}}, \\quad M_c = C_c\\left(y_c - \\frac{a}{2}\\right)";

  const step4 = {
    general: ccAreaGeneral,
    substituted: `C_c = 0.85 \\times (${fcD.toFixed(1)}\\text{ ${u.stress}}) \\times (${AcompD.toFixed(1)}\\text{ ${u.area}}) \\implies M_c = ${CcD.toFixed(2)} \\times (${ycD.toFixed(2)} - ${yBarCompD.toFixed(2)})`,
    result: `A_{\\text{comp}} = ${AcompD.toFixed(1)}\\text{ ${u.area}}, \\quad C_c = ${CcD.toFixed(2)}\\text{ ${u.force}}, \\quad M_c = ${McD.toFixed(2)}\\text{ ${u.moment}}`,
  };

  // Paso 5: Equilibrio interno nominal Pn y Mn
  const step5 = {
    general:
      'P_n = C_c + \\sum_{i=1}^{n} F_{si}, \\qquad M_n = C_c(y_c - \\bar{y}_{\\text{comp}}) + \\sum_{i=1}^{n} F_{si}(y_c - d_i)',
    substituted: `P_n = ${CcD.toFixed(2)} + (${sumFsiD.toFixed(2)}), \\qquad M_n = ${McD.toFixed(2)} + (${sumMsD.toFixed(2)})`,
    result: `P_n = ${PnD.toFixed(2)}\\text{ ${u.force}}, \\qquad M_n = ${MnD.toFixed(2)}\\text{ ${u.moment}}`,
  };

  // Paso 6: Deformación neta de tracción et y factor de reducción de resistencia phi (NSR-10 C.9.3.2)
  const phiCompVal = transverseType === 'spiral' ? 0.75 : 0.65;
  const zoneLabel =
    tr.zone === 'compression'
      ? 'Controlada\\ por\\ compresión'
      : tr.zone === 'tension'
        ? 'Controlada\\ por\\ tracción'
        : 'Zona\\ de\\ transición';
  const etStr = !Number.isFinite(tr.et) ? '\\infty' : tr.et.toFixed(5);

  const step6 = {
    general: `\\varepsilon_t = \\varepsilon_{cu}\\frac{d_t - c}{c}, \\qquad \\phi = \\begin{cases} ${phiCompVal.toFixed(2)} & \\varepsilon_t \\le \\varepsilon_y \\\\ ${phiCompVal.toFixed(2)} + (0.90 - ${phiCompVal.toFixed(2)})\\dfrac{\\varepsilon_t - \\varepsilon_y}{0.005 - \\varepsilon_y} & \\varepsilon_y < \\varepsilon_t < 0.005 \\\\ 0.90 & \\varepsilon_t \\ge 0.005 \\end{cases}`,
    substituted: Number.isFinite(tr.c)
      ? `\\varepsilon_t = ${ecu}\\frac{${dtD.toFixed(2)} - ${cStr}}{${cStr}} = ${etStr} \\quad (\\varepsilon_y = ${tr.ey.toFixed(5)})`
      : `\\varepsilon_t = ${etStr}`,
    result: `\\varepsilon_t = ${etStr} \\implies \\text{${zoneLabel}}, \\qquad \\phi = ${tr.phi.toFixed(4)}`,
  };

  // Paso 7: Resistencias de diseño phi*Pn (con límite superior C.10.3.6) y phi*Mn
  const alphaMax = transverseType === 'spiral' ? '0.85' : '0.80';
  const step7 = {
    general: `\\phi P_{n,\\text{máx}} = ${alphaMax}\\,\\phi_{\\text{comp}}\\bigl[0.85 f'_c(A_g - A_{st}) + f_y A_{st}\\bigr], \\qquad \\phi P_n = \\min(\\phi \\cdot P_n,\\; \\phi P_{n,\\text{máx}}), \\qquad \\phi M_n = \\phi \\cdot M_n`,
    substituted: `\\phi \\cdot P_n = ${tr.phi.toFixed(4)} \\times (${PnD.toFixed(2)}) = ${phiPnRawD.toFixed(2)}\\text{ ${u.force}} \\quad (\\text{Tope } \\phi P_{n,\\text{máx}} = ${phiPnMaxD.toFixed(2)}\\text{ ${u.force}}) \\\\[4pt] \\phi M_n = ${tr.phi.toFixed(4)} \\times (${MnD.toFixed(2)})`,
    result: `\\phi P_n = ${phiPnD.toFixed(2)}\\text{ ${u.force}}${tr.phiPnRaw > tr.phiPnMax + 1e-5 ? '\\;(\\text{Truncado por C.10.3.6})' : ''}, \\qquad \\phi M_n = ${phiMnD.toFixed(2)}\\text{ ${u.moment}}`,
  };

  return { step1, step2, step3, step4, step5, step6, step7 };
}

export const StepByStepPanel: React.FC = () => {
  const geometry = useColumnStore((s) => s.geometry);
  const materials = useColumnStore((s) => s.materials);
  const analysis = useColumnStore((s) => s.analysis);
  const activeAxis = useColumnStore((s) => s.activeAxis);
  const activeSense = useColumnStore((s) => s.activeSense);
  const unitSystem = useColumnStore((s) => s.unitSystem);
  const customNeutralAxisC = useColumnStore((s) => s.customNeutralAxisC);

  const setActiveAxis = useColumnStore((s) => s.setActiveAxis);
  const setActiveSense = useColumnStore((s) => s.setActiveSense);
  const setSelectedPointIndex = useColumnStore((s) => s.setSelectedPointIndex);
  const setCustomNeutralAxisC = useColumnStore((s) => s.setCustomNeutralAxisC);
  const getSelectedStateTrace = useColumnStore((s) => s.getSelectedStateTrace);

  const [cInputText, setCInputText] = useState<string>('');

  const { trace } = getSelectedStateTrace();
  const units = getUnitLabels(unitSystem);
  const diag = activeAxis === 'X' ? analysis.diagramX : analysis.diagramY;
  const notables = activeSense === 'positive' ? diag.notablePositive : diag.notableNegative;

  const derivations = useMemo(
    () =>
      buildStepDerivationsLatex(
        trace,
        materials.fc,
        materials.fy,
        materials.Es,
        materials.ecu,
        geometry.shape,
        geometry.b,
        geometry.shape === 'square' ? geometry.b : geometry.h,
        geometry.D,
        geometry.transverseType,
        unitSystem,
      ),
    [trace, materials, geometry, unitSystem],
  );

  const handleApplyCustomC = (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(cInputText);
    if (Number.isFinite(val) && val > 0) {
      setCustomNeutralAxisC(fromDisplayLength(val, unitSystem));
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto rounded-lg border border-cad-border bg-cad-bg p-4">
      {/* Barra superior de selección de estado o ingreso libre de eje neutro c */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-cad-border bg-cad-panel p-3 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-cad-muted">Eje y sentido:</span>
          <button
            type="button"
            onClick={() => setActiveAxis('X')}
            className={`rounded px-2 py-1 font-semibold ${
              activeAxis === 'X' ? 'bg-cad-accent text-white' : 'bg-cad-elevated text-cad-text'
            }`}
          >
            Mx
          </button>
          <button
            type="button"
            onClick={() => setActiveAxis('Y')}
            className={`rounded px-2 py-1 font-semibold ${
              activeAxis === 'Y' ? 'bg-cad-accent text-white' : 'bg-cad-elevated text-cad-text'
            }`}
          >
            My
          </button>
          <button
            type="button"
            onClick={() => setActiveSense(activeSense === 'positive' ? 'negative' : 'positive')}
            className="rounded border border-cad-border bg-cad-elevated px-2 py-1 font-mono text-cad-text"
          >
            {activeSense === 'positive' ? '+M (Comp. Sup/Der)' : '−M (Comp. Inf/Izq)'}
          </button>

          <span className="mx-1 text-cad-muted">|</span>
          {notables.map((nb) => (
            <button
              key={nb.key}
              type="button"
              onClick={() => {
                setSelectedPointIndex(nb.point.index);
                setCInputText('');
              }}
              className="rounded border border-cad-border bg-cad-elevated px-2 py-1 font-mono text-[11px] text-cad-text transition hover:border-sky-500 hover:text-sky-400"
            >
              {nb.shortLabel}
            </button>
          ))}
        </div>

        <form onSubmit={handleApplyCustomC} className="flex items-center gap-1.5">
          <label htmlFor="custom-c-input" className="text-cad-muted">
            Evaluar c ({units.length}):
          </label>
          <input
            id="custom-c-input"
            type="number"
            step="any"
            min="0.1"
            placeholder={
              Number.isFinite(trace.c) ? toDisplayLength(trace.c, unitSystem).toFixed(1) : '220'
            }
            value={cInputText}
            onChange={(e) => setCInputText(e.target.value)}
            className="w-24 rounded border border-cad-border bg-cad-elevated px-2 py-1 font-mono text-xs text-cad-text focus:border-sky-500 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded bg-sky-600 px-2.5 py-1 font-semibold text-white hover:bg-sky-500"
          >
            Calcular
          </button>
          {customNeutralAxisC !== null && (
            <button
              type="button"
              onClick={() => {
                setCustomNeutralAxisC(null);
                setCInputText('');
              }}
              className="rounded bg-cad-elevated px-2 py-1 text-cad-muted hover:text-cad-text"
            >
              Reset
            </button>
          )}
        </form>
      </div>

      {/* Desarrollo matemático paso a paso con KaTeX */}
      <div className="space-y-4">
        <DerivationStepCard
          stepNumber="1"
          title="Propiedades Geométricas, Cuantía y Parámetros del Material"
          clause="NSR-10 C.10.2.7.3 / C.10.9.1"
          generalTex={derivations.step1.general}
          substitutedTex={derivations.step1.substituted}
          resultTex={derivations.step1.result}
        />

        <DerivationStepCard
          stepNumber="2"
          title="Profundidad del Eje Neutro (c) y Bloque Rectangular Equivalente de Whitney (a)"
          clause="NSR-10 C.10.2.7.1"
          generalTex={derivations.step2.general}
          substitutedTex={derivations.step2.substituted}
          resultTex={derivations.step2.result}
        />

        {/* Tabla detallada barra por barra (Paso 3) */}
        <div className="rounded-lg border border-cad-border bg-cad-panel p-4 shadow-sm">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-cad-border pb-2">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded bg-sky-500/20 font-mono text-xs font-bold text-sky-400">
                3
              </span>
              <h3 className="text-sm font-semibold text-cad-text">
                Compatibilidad de Deformaciones, Esfuerzos y Momentos por Barra Longitudinal
              </h3>
            </div>
            <span className="rounded border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-mono text-[11px] text-sky-400">
              NSR-10 C.10.2.2 / C.10.2.4
            </span>
          </div>

          <div className="mb-3 grid gap-2 text-xs">
            <div className="rounded bg-cad-elevated/60 px-3 py-2">
              <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-cad-muted">
                1. Ecuaciones de Compatibilidad y Descuento de Concreto Desplazado
              </div>
              <KatexBlock tex={derivations.step3.general} />
            </div>
            <div className="rounded bg-cad-elevated/60 px-3 py-2">
              <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-cad-muted">
                2. Ejemplo de Sustitución en Capas Extremas
              </div>
              <KatexBlock tex={derivations.step3.substituted} />
            </div>
          </div>

          <div className="overflow-x-auto rounded border border-cad-border">
            <table className="w-full border-collapse text-left font-mono text-xs">
              <thead>
                <tr className="border-b border-cad-border bg-cad-elevated text-[11px] text-cad-muted">
                  <th className="px-2.5 py-2">Barra</th>
                  <th className="px-2.5 py-2">Tipo</th>
                  <th className="px-2.5 py-2">As ({units.area})</th>
                  <th className="px-2.5 py-2">di ({units.length})</th>
                  <th className="px-2.5 py-2">εsi</th>
                  <th className="px-2.5 py-2">fsi ({units.stress})</th>
                  <th className="px-2.5 py-2">Descuenta 0.85f'c</th>
                  <th className="px-2.5 py-2">Fsi ({units.force})</th>
                  <th className="px-2.5 py-2">yc − di ({units.length})</th>
                  <th className="px-2.5 py-2">Msi ({units.moment})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cad-border">
                {trace.bars.map((b) => (
                  <tr key={b.barId} className="hover:bg-cad-elevated/50">
                    <td className="px-2.5 py-1.5 font-semibold text-sky-400">{b.barId}</td>
                    <td className="px-2.5 py-1.5">{b.label}</td>
                    <td className="px-2.5 py-1.5">{toDisplayArea(b.Asi, unitSystem).toFixed(2)}</td>
                    <td className="px-2.5 py-1.5">{toDisplayLength(b.di, unitSystem).toFixed(1)}</td>
                    <td className="px-2.5 py-1.5">{b.esi.toFixed(5)}</td>
                    <td
                      className={`px-2.5 py-1.5 ${
                        b.fsi >= 0 ? 'text-amber-400' : 'text-emerald-400'
                      }`}
                    >
                      {toDisplayStress(b.fsi, unitSystem).toFixed(1)}
                    </td>
                    <td className="px-2.5 py-1.5 text-cad-muted">
                      {b.inCompressionBlock
                        ? `Sí (−${toDisplayStress(b.displacedConcreteStress, unitSystem).toFixed(1)})`
                        : 'No'}
                    </td>
                    <td className="px-2.5 py-1.5 font-semibold">
                      {toDisplayForce(b.Fsi, unitSystem).toFixed(2)}
                    </td>
                    <td className="px-2.5 py-1.5">
                      {toDisplayLength(b.leverArm, unitSystem).toFixed(1)}
                    </td>
                    <td className="px-2.5 py-1.5 font-semibold">
                      {toDisplayMoment(b.momentContribution, unitSystem).toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-cad-border bg-cad-elevated font-bold text-cad-text">
                  <td colSpan={7} className="px-2.5 py-2 text-right">
                    Sumatorias del Acero (ΣFsi y ΣMsi):
                  </td>
                  <td className="px-2.5 py-2 text-sky-400">
                    {toDisplayForce(trace.sumFsi, unitSystem).toFixed(2)}
                  </td>
                  <td className="px-2.5 py-2">—</td>
                  <td className="px-2.5 py-2 text-sky-400">
                    {toDisplayMoment(trace.sumSteelMoment, unitSystem).toFixed(2)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        <DerivationStepCard
          stepNumber="4"
          title="Resultante de Compresión del Concreto (Cc) y Brazo al Centroide Plástico"
          clause="NSR-10 C.10.2.7"
          generalTex={derivations.step4.general}
          substitutedTex={derivations.step4.substituted}
          resultTex={derivations.step4.result}
        />

        <DerivationStepCard
          stepNumber="5"
          title="Resistencia Axial Nominal (Pn) y Momento Nominal (Mn)"
          clause="NSR-10 C.10.2 / Equilibrio Estático"
          generalTex={derivations.step5.general}
          substitutedTex={derivations.step5.substituted}
          resultTex={derivations.step5.result}
        />

        <DerivationStepCard
          stepNumber="6"
          title="Deformación Neta de Tracción (εt), Clasificación y Factor φ"
          clause="NSR-10 C.9.3.2 / C.10.3.3 / C.10.3.4"
          generalTex={derivations.step6.general}
          substitutedTex={derivations.step6.substituted}
          resultTex={derivations.step6.result}
        />

        <DerivationStepCard
          stepNumber="7"
          title="Resistencias de Diseño (φPn y φMn) con Límite de Excentricidad Mínima"
          clause="NSR-10 C.10.3.6.1 / C.10.3.6.2"
          generalTex={derivations.step7.general}
          substitutedTex={derivations.step7.substituted}
          resultTex={derivations.step7.result}
        />
      </div>
    </div>
  );
};
