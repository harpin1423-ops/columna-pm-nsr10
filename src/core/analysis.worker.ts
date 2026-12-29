import type { RebarSpec } from '../data/nsr10Bars';
import { runFullColumnAnalysis } from './interactionSolver';
import type {
  FullAnalysisOutput,
  LoadCombination,
  MaterialProps,
  PlacedBar,
  SectionGeometry,
} from './types';

export interface WorkerAnalysisRequest {
  requestId: number;
  geometry: SectionGeometry;
  materials: MaterialProps;
  bars: PlacedBar[];
  loads: LoadCombination[];
  catalog: RebarSpec[];
}

export interface WorkerAnalysisResponse {
  requestId: number;
  output: FullAnalysisOutput;
}

self.onmessage = (event: MessageEvent<WorkerAnalysisRequest>) => {
  const { requestId, geometry, materials, bars, loads, catalog } = event.data;
  const output = runFullColumnAnalysis(geometry, materials, bars, loads, catalog);
  const response: WorkerAnalysisResponse = { requestId, output };
  self.postMessage(response);
};
