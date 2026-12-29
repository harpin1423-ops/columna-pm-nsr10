import type { UnitSystem } from './types';

export const G_STD = 9.80665; // 1 tf = 9.80665 kN; 1 kgf/cm^2 = 0.0980665 MPa

export interface UnitLabels {
  force: string;
  moment: string;
  stress: string;
  length: string;
  area: string;
  massPerLength: string;
}

export function getUnitLabels(system: UnitSystem): UnitLabels {
  if (system === 'MKS') {
    return {
      force: 'tf',
      moment: 'tf·m',
      stress: 'kgf/cm²',
      length: 'cm',
      area: 'cm²',
      massPerLength: 'kg/m',
    };
  }
  return {
    force: 'kN',
    moment: 'kN·m',
    stress: 'MPa',
    length: 'mm',
    area: 'mm²',
    massPerLength: 'kg/m',
  };
}

export function toDisplayForce(kN: number, system: UnitSystem): number {
  return system === 'MKS' ? kN / G_STD : kN;
}

export function fromDisplayForce(val: number, system: UnitSystem): number {
  return system === 'MKS' ? val * G_STD : val;
}

export function toDisplayMoment(kNm: number, system: UnitSystem): number {
  return system === 'MKS' ? kNm / G_STD : kNm;
}

export function fromDisplayMoment(val: number, system: UnitSystem): number {
  return system === 'MKS' ? val * G_STD : val;
}

export function toDisplayStress(MPa: number, system: UnitSystem): number {
  return system === 'MKS' ? MPa / 0.0980665 : MPa;
}

export function fromDisplayStress(val: number, system: UnitSystem): number {
  return system === 'MKS' ? val * 0.0980665 : val;
}

export function toDisplayLength(mm: number, system: UnitSystem): number {
  return system === 'MKS' ? mm / 10 : mm;
}

export function fromDisplayLength(val: number, system: UnitSystem): number {
  return system === 'MKS' ? val * 10 : val;
}

export function toDisplayArea(mm2: number, system: UnitSystem): number {
  return system === 'MKS' ? mm2 / 100 : mm2;
}

export function formatForce(kN: number, system: UnitSystem, decimals = 1): string {
  const v = toDisplayForce(kN, system);
  const u = getUnitLabels(system).force;
  return `${v.toFixed(decimals)} ${u}`;
}

export function formatMoment(kNm: number, system: UnitSystem, decimals = 1): string {
  const v = toDisplayMoment(kNm, system);
  const u = getUnitLabels(system).moment;
  return `${v.toFixed(decimals)} ${u}`;
}

export function formatStress(MPa: number, system: UnitSystem, decimals = 1): string {
  const v = toDisplayStress(MPa, system);
  const u = getUnitLabels(system).stress;
  return `${v.toFixed(decimals)} ${u}`;
}

export function formatLength(mm: number, system: UnitSystem, decimals?: number): string {
  const v = toDisplayLength(mm, system);
  const d = decimals ?? (system === 'MKS' ? 2 : 1);
  const u = getUnitLabels(system).length;
  return `${v.toFixed(d)} ${u}`;
}

export function formatArea(mm2: number, system: UnitSystem, decimals?: number): string {
  const v = toDisplayArea(mm2, system);
  const d = decimals ?? (system === 'MKS' ? 2 : 0);
  const u = getUnitLabels(system).area;
  return `${v.toFixed(d)} ${u}`;
}
