export type BarSeries = 'imperial' | 'metric';

export interface RebarSpec {
  id: string;
  label: string;
  series: BarSeries;
  nominalLabel: string;
  db: number; // mm
  area: number; // mm^2
  mass: number; // kg/m
}

/**
 * Base de datos oficial de barras corrugadas de refuerzo según NSR-10
 * Título C — Tabla C.3.5.3-1 (designación en octavos de pulgada) y Tabla C.3.5.3-2 (serie métrica M).
 */
export const NSR10_IMPERIAL_BARS: RebarSpec[] = [
  { id: 'No.2', label: 'No. 2', series: 'imperial', nominalLabel: '1/4"', db: 6.4, area: 32, mass: 0.250 },
  { id: 'No.3', label: 'No. 3', series: 'imperial', nominalLabel: '3/8"', db: 9.5, area: 71, mass: 0.560 },
  { id: 'No.4', label: 'No. 4', series: 'imperial', nominalLabel: '1/2"', db: 12.7, area: 129, mass: 0.994 },
  { id: 'No.5', label: 'No. 5', series: 'imperial', nominalLabel: '5/8"', db: 15.9, area: 199, mass: 1.552 },
  { id: 'No.6', label: 'No. 6', series: 'imperial', nominalLabel: '3/4"', db: 19.1, area: 284, mass: 2.235 },
  { id: 'No.7', label: 'No. 7', series: 'imperial', nominalLabel: '7/8"', db: 22.2, area: 387, mass: 3.042 },
  { id: 'No.8', label: 'No. 8', series: 'imperial', nominalLabel: '1"', db: 25.4, area: 510, mass: 3.973 },
  { id: 'No.9', label: 'No. 9', series: 'imperial', nominalLabel: '1-1/8"', db: 28.7, area: 645, mass: 5.060 },
  { id: 'No.10', label: 'No. 10', series: 'imperial', nominalLabel: '1-1/4"', db: 32.3, area: 819, mass: 6.404 },
  { id: 'No.11', label: 'No. 11', series: 'imperial', nominalLabel: '1-3/8"', db: 35.8, area: 1006, mass: 7.907 },
  { id: 'No.14', label: 'No. 14', series: 'imperial', nominalLabel: '1-3/4"', db: 43.0, area: 1452, mass: 11.380 },
  { id: 'No.18', label: 'No. 18', series: 'imperial', nominalLabel: '2-1/4"', db: 57.3, area: 2581, mass: 20.240 },
];

export const NSR10_METRIC_BARS: RebarSpec[] = [
  { id: '6M', label: '6M', series: 'metric', nominalLabel: '6.0 mm', db: 6.0, area: 28.3, mass: 0.222 },
  { id: '8M', label: '8M', series: 'metric', nominalLabel: '8.0 mm', db: 8.0, area: 50.3, mass: 0.395 },
  { id: '10M', label: '10M', series: 'metric', nominalLabel: '10.0 mm', db: 10.0, area: 78.5, mass: 0.617 },
  { id: '12M', label: '12M', series: 'metric', nominalLabel: '12.0 mm', db: 12.0, area: 113.1, mass: 0.888 },
  { id: '16M', label: '16M', series: 'metric', nominalLabel: '16.0 mm', db: 16.0, area: 201.1, mass: 1.578 },
  { id: '18M', label: '18M', series: 'metric', nominalLabel: '18.0 mm', db: 18.0, area: 254.5, mass: 1.998 },
  { id: '20M', label: '20M', series: 'metric', nominalLabel: '20.0 mm', db: 20.0, area: 314.2, mass: 2.466 },
  { id: '22M', label: '22M', series: 'metric', nominalLabel: '22.0 mm', db: 22.0, area: 380.1, mass: 2.984 },
  { id: '25M', label: '25M', series: 'metric', nominalLabel: '25.0 mm', db: 25.0, area: 490.9, mass: 3.853 },
  { id: '32M', label: '32M', series: 'metric', nominalLabel: '32.0 mm', db: 32.0, area: 804.2, mass: 6.313 },
  { id: '45M', label: '45M', series: 'metric', nominalLabel: '45.0 mm', db: 45.0, area: 1590.4, mass: 12.485 },
  { id: '55M', label: '55M', series: 'metric', nominalLabel: '55.0 mm', db: 55.0, area: 2375.8, mass: 18.650 },
];

export const DEFAULT_REBAR_CATALOG: RebarSpec[] = [
  ...NSR10_IMPERIAL_BARS,
  ...NSR10_METRIC_BARS,
];

export const CONCRETE_FC_PRESETS = [21, 24, 28, 35, 42, 49, 56];

export function getBarById(barId: string, catalog: RebarSpec[] = DEFAULT_REBAR_CATALOG): RebarSpec {
  const found = catalog.find((b) => b.id === barId);
  if (found) return found;
  return catalog[6]!; // fallback No. 8
}

/**
 * Calcula beta_1 según NSR-10 C.10.2.7.3:
 * - Para f'c <= 28 MPa: beta_1 = 0.85
 * - Para f'c > 28 MPa: disminuye a razón de 0.05 por cada 7 MPa por encima de 28 MPa, sin ser menor que 0.65.
 */
export function computeBeta1(fcMPa: number): number {
  if (fcMPa <= 28) return 0.85;
  const reduced = 0.85 - (0.05 * (fcMPa - 28)) / 7;
  return Math.max(0.65, Number(reduced.toFixed(6)));
}
