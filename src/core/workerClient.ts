import type { RebarSpec } from '../data/nsr10Bars';
import type { WorkerAnalysisRequest, WorkerAnalysisResponse } from './analysis.worker';
import AnalysisWorker from './analysis.worker?worker';
import { runFullColumnAnalysis } from './interactionSolver';
import type {
  FullAnalysisOutput,
  LoadCombination,
  MaterialProps,
  PlacedBar,
  SectionGeometry,
} from './types';

class AnalysisWorkerManager {
  private worker: Worker | null = null;
  private workerDisabled = false;
  private latestRequestId = 0;
  private listeners = new Map<
    number,
    {
      resolve: (out: FullAnalysisOutput) => void;
      fallbackInput: {
        geometry: SectionGeometry;
        materials: MaterialProps;
        bars: PlacedBar[];
        loads: LoadCombination[];
        catalog: RebarSpec[];
      };
    }
  >();

  private flushWithFallback() {
    this.workerDisabled = true;
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    const entries = Array.from(this.listeners.entries());
    this.listeners.clear();
    if (entries.length > 0) {
      const [, last] = entries[entries.length - 1]!;
      const out = runFullColumnAnalysis(
        last.fallbackInput.geometry,
        last.fallbackInput.materials,
        last.fallbackInput.bars,
        last.fallbackInput.loads,
        last.fallbackInput.catalog,
      );
      last.resolve(out);
    }
  }

  private ensureWorker(): Worker | null {
    if (this.workerDisabled) return null;
    if (this.worker) return this.worker;
    if (typeof Worker === 'undefined') return null;
    try {
      const w: Worker = new AnalysisWorker();
      this.worker = w;
      w.onmessage = (ev: MessageEvent<WorkerAnalysisResponse>) => {
        const { requestId, output } = ev.data;
        const entry = this.listeners.get(requestId);
        if (entry) {
          this.listeners.delete(requestId);
          entry.resolve(output);
        }
        for (const key of this.listeners.keys()) {
          if (key < requestId) {
            this.listeners.delete(key);
          }
        }
      };
      w.onerror = () => {
        this.flushWithFallback();
      };
      w.onmessageerror = () => {
        this.flushWithFallback();
      };
      return w;
    } catch {
      this.workerDisabled = true;
      return null;
    }
  }

  public analyze(
    geometry: SectionGeometry,
    materials: MaterialProps,
    bars: PlacedBar[],
    loads: LoadCombination[],
    catalog: RebarSpec[],
  ): Promise<FullAnalysisOutput> {
    const w = this.ensureWorker();
    if (!w) {
      return Promise.resolve(runFullColumnAnalysis(geometry, materials, bars, loads, catalog));
    }
    this.latestRequestId += 1;
    const reqId = this.latestRequestId;
    return new Promise<FullAnalysisOutput>((resolve) => {
      this.listeners.set(reqId, {
        resolve,
        fallbackInput: { geometry, materials, bars, loads, catalog },
      });
      try {
        const msg: WorkerAnalysisRequest = {
          requestId: reqId,
          geometry,
          materials,
          bars,
          loads,
          catalog,
        };
        w.postMessage(msg);
      } catch {
        this.flushWithFallback();
      }
    });
  }
}

export const analysisWorkerClient = new AnalysisWorkerManager();
