import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { WebGPURenderer } from 'three/webgpu';
import { getEffectiveDims } from '../core/rebarLayout';
import { useColumnStore } from '../core/store';
import {
  buildBiaxialSurface3DGroup,
  buildColumnCage3DGroup,
  type RenderStyle3D,
} from './scene3dBuilder';

type SceneMode3D = 'column' | 'biaxial';

export const Column3DViewer: React.FC = () => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [sceneMode, setSceneMode] = useState<SceneMode3D>('column');
  const [renderStyle, setRenderStyle] = useState<RenderStyle3D>('xray');
  const [cutPercent, setCutPercent] = useState<number>(100); // 100% = sin corte
  const [showNominalWire, setShowNominalWire] = useState<boolean>(true);
  const [sliceRatio, setSliceRatio] = useState<number>(0.55);
  const [enableSlice, setEnableSlice] = useState<boolean>(true);
  const [preferWebGPU, setPreferWebGPU] = useState<boolean>(false);
  const [webGpuSupported, setWebGpuSupported] = useState<boolean>(false);
  const [activeRendererBadge, setActiveRendererBadge] = useState<string>('Three.js WebGL2 + SDF');

  const geometry = useColumnStore((s) => s.geometry);
  const bars = useColumnStore((s) => s.bars);
  const analysis = useColumnStore((s) => s.analysis);
  const rebarCatalog = useColumnStore((s) => s.rebarCatalog);
  const selectedBarIds = useColumnStore((s) => s.selectedBarIds);
  const unitSystem = useColumnStore((s) => s.unitSystem);
  const theme = useColumnStore((s) => s.theme);

  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const contentCleanupRef = useRef<(() => void) | null>(null);
  const contentGroupRef = useRef<THREE.Group | null>(null);
  const clipPlaneRef = useRef<THREE.Plane>(new THREE.Plane(new THREE.Vector3(0, -1, 0), 100));

  // Detectar disponibilidad real de adaptador WebGPU en el navegador
  useEffect(() => {
    let mounted = true;
    if (typeof navigator !== 'undefined' && 'gpu' in navigator && navigator.gpu) {
      void navigator.gpu
        .requestAdapter()
        .then((adapter) => {
          if (mounted && adapter) {
            setWebGpuSupported(true);
          }
        })
        .catch(() => {
          if (mounted) setWebGpuSupported(false);
        });
    }
    return () => {
      mounted = false;
    };
  }, []);

  // Inicializar motor 3D (WebGPURenderer con respaldo automático a WebGL2 + OrbitControls)
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    let rafId = 0;

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const w = Math.max(200, container.clientWidth);
    const h = Math.max(200, container.clientHeight);

    const camera = new THREE.PerspectiveCamera(40, w / h, 0.04, 150);
    camera.position.set(2.4, 2.1, 2.8);
    cameraRef.current = camera;

    // Iluminación PBR de estudio ingenieril
    const ambient = new THREE.AmbientLight(0xffffff, 1.05);
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.65);
    keyLight.position.set(5, 9, 6);
    const fillLight = new THREE.DirectionalLight(0x38bdf8, 0.65);
    fillLight.position.set(-6, 4, -5);
    const rimLight = new THREE.DirectionalLight(0xf59e0b, 0.45);
    rimLight.position.set(0, -4, 5);
    scene.add(ambient, keyLight, fillLight, rimLight);

    const gridHelper = new THREE.GridHelper(4, 20, 0x334155, 0x1e293b);
    scene.add(gridHelper);

    let activeRenderer: THREE.WebGLRenderer | WebGPURenderer | null = null;
    let controls: OrbitControls | null = null;

    const setup = async () => {
      let useGpu = preferWebGPU && webGpuSupported;
      if (useGpu) {
        try {
          const gpuRenderer = new WebGPURenderer({ antialias: true });
          await gpuRenderer.init();
          if (disposed) {
            gpuRenderer.dispose();
            return;
          }
          gpuRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
          gpuRenderer.setSize(container.clientWidth, container.clientHeight);
          container.innerHTML = '';
          container.appendChild(gpuRenderer.domElement);
          activeRenderer = gpuRenderer;
          setActiveRendererBadge('Three.js WebGPU');
        } catch {
          useGpu = false;
        }
      }

      if (!useGpu && !disposed) {
        const glRenderer = new THREE.WebGLRenderer({
          antialias: true,
          powerPreference: 'high-performance',
        });
        glRenderer.localClippingEnabled = true;
        glRenderer.toneMapping = THREE.ACESFilmicToneMapping;
        glRenderer.toneMappingExposure = 1.1;
        glRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        glRenderer.setSize(container.clientWidth, container.clientHeight);
        container.innerHTML = '';
        container.appendChild(glRenderer.domElement);
        activeRenderer = glRenderer;
        setActiveRendererBadge(
          webGpuSupported ? 'Three.js WebGL2 + Troika SDF' : 'Three.js WebGL2 (Respaldo GPU) + SDF',
        );
      }

      if (!activeRenderer || disposed) return;

      controls = new OrbitControls(camera, activeRenderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controlsRef.current = controls;

      const animate = () => {
        if (disposed) return;
        rafId = requestAnimationFrame(animate);
        controls?.update();
        if (activeRenderer instanceof WebGPURenderer) {
          void activeRenderer.renderAsync(scene, camera);
        } else if (activeRenderer) {
          activeRenderer.render(scene, camera);
        }
      };
      animate();
    };

    void setup();

    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width < 20 || rect.height < 20 || !activeRenderer) return;
      camera.aspect = rect.width / rect.height;
      camera.updateProjectionMatrix();
      activeRenderer.setSize(rect.width, rect.height);
    });
    ro.observe(container);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls?.dispose();
      if (contentCleanupRef.current) {
        contentCleanupRef.current();
        contentCleanupRef.current = null;
      }
      activeRenderer?.dispose();
    };
  }, [preferWebGPU, webGpuSupported]);

  // Actualizar color de fondo según tema oscuro / claro
  useEffect(() => {
    if (!sceneRef.current) return;
    sceneRef.current.background = new THREE.Color(theme === 'dark' ? 0x0d1117 : 0xf8fafc);
  }, [theme]);

  // Actualizar plano de corte de sección en tiempo real
  useEffect(() => {
    const L_m = Math.max(0.4, geometry.L * 0.001);
    const maxH = cutPercent >= 99.5 ? L_m + 5 : (cutPercent / 100) * L_m;
    clipPlaneRef.current.constant = maxH;
  }, [cutPercent, geometry.L]);

  // Reencuadrar cámara suavemente cuando cambia el modo (Columna 3D <-> Superficie Biaxial 3D)
  useEffect(() => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    if (sceneMode === 'column') {
      const L_m = Math.max(0.4, geometry.L * 0.001);
      const dims = getEffectiveDims(geometry);
      const planM = Math.max(dims.b, dims.h, dims.D) * 0.001;
      const dist = Math.max(L_m * 1.25, planM * 3.0);
      cam.position.set(dist * 0.78, L_m * 0.72, dist * 0.88);
      ctrl.target.set(0, L_m * 0.48, 0);
    } else {
      cam.position.set(2.35, 1.75, 2.45);
      ctrl.target.set(0, 0.35, 0);
    }
    ctrl.update();
  }, [sceneMode]);

  // Reconstruir geometría 3D cuando cambian parámetros estructurales
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    if (contentGroupRef.current) {
      scene.remove(contentGroupRef.current);
      contentGroupRef.current = null;
    }
    if (contentCleanupRef.current) {
      contentCleanupRef.current();
      contentCleanupRef.current = null;
    }

    const useSdfText = !(preferWebGPU && webGpuSupported);

    if (sceneMode === 'column') {
      const built = buildColumnCage3DGroup({
        geometry,
        bars,
        detailing: analysis.detailing,
        validations: analysis.validations,
        catalog: rebarCatalog,
        selectedBarIds,
        style: renderStyle,
        useSdfText,
        unitSystem,
        isDark: theme === 'dark',
        clipPlane: clipPlaneRef.current,
      });
      scene.add(built.group);
      contentGroupRef.current = built.group;
      contentCleanupRef.current = built.dispose;
    } else {
      const built = buildBiaxialSurface3DGroup({
        surface: analysis.biaxialSurface,
        loadChecks: analysis.loadChecks,
        showNominalWireframe: showNominalWire,
        sliceAxialRatio: enableSlice ? sliceRatio : null,
        style: renderStyle,
        useSdfText,
        unitSystem,
        isDark: theme === 'dark',
      });
      scene.add(built.group);
      contentGroupRef.current = built.group;
      contentCleanupRef.current = built.dispose;
    }
  }, [
    sceneMode,
    geometry,
    bars,
    analysis,
    rebarCatalog,
    selectedBarIds,
    renderStyle,
    showNominalWire,
    enableSlice,
    sliceRatio,
    unitSystem,
    theme,
    preferWebGPU,
    webGpuSupported,
  ]);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden rounded-lg border border-cad-border bg-cad-panel">
      {/* Barra superior 3D */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cad-border bg-cad-elevated px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            id="btn-3d-column"
            type="button"
            onClick={() => setSceneMode('column')}
            className={`rounded px-2.5 py-1 font-semibold transition ${
              sceneMode === 'column'
                ? 'bg-cad-accent text-white'
                : 'bg-cad-panel text-cad-text hover:bg-cad-border'
            }`}
          >
            ▣ Columna Armada 3D
          </button>
          <button
            id="btn-3d-biaxial"
            type="button"
            onClick={() => setSceneMode('biaxial')}
            className={`rounded px-2.5 py-1 font-semibold transition ${
              sceneMode === 'biaxial'
                ? 'bg-cad-accent text-white'
                : 'bg-cad-panel text-cad-text hover:bg-cad-border'
            }`}
          >
            ◈ Superficie Biaxial 3D (P–Mx–My)
          </button>

          <span className="mx-1 text-cad-muted">|</span>
          {(['xray', 'solid', 'wireframe'] as RenderStyle3D[]).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setRenderStyle(st)}
              className={`rounded px-2 py-1 capitalize transition ${
                renderStyle === st
                  ? 'bg-sky-500/25 font-semibold text-sky-400'
                  : 'bg-cad-panel text-cad-muted hover:text-cad-text'
              }`}
            >
              {st === 'xray' ? 'Rayos X' : st === 'solid' ? 'Sólido PBR' : 'Alámbrico'}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {sceneMode === 'column' && !preferWebGPU && (
            <label className="flex items-center gap-1.5 text-cad-muted">
              <span>Corte sección:</span>
              <input
                type="range"
                min={10}
                max={100}
                value={cutPercent}
                onChange={(e) => setCutPercent(Number(e.target.value))}
                className="w-24 accent-sky-500"
              />
              <span className="w-9 font-mono text-cad-text">{cutPercent}%</span>
            </label>
          )}

          {sceneMode === 'biaxial' && (
            <>
              <label className="flex cursor-pointer items-center gap-1 text-cad-muted">
                <input
                  type="checkbox"
                  checked={showNominalWire}
                  onChange={(e) => setShowNominalWire(e.target.checked)}
                  className="accent-amber-500"
                />
                <span>Malla nominal</span>
              </label>
              <label className="flex cursor-pointer items-center gap-1 text-cad-muted">
                <input
                  type="checkbox"
                  checked={enableSlice}
                  onChange={(e) => setEnableSlice(e.target.checked)}
                  className="accent-sky-500"
                />
                <span>Contorno Pu:</span>
              </label>
              {enableSlice && (
                <input
                  type="range"
                  min={0.05}
                  max={0.99}
                  step={0.01}
                  value={sliceRatio}
                  onChange={(e) => setSliceRatio(Number(e.target.value))}
                  className="w-20 accent-amber-400"
                />
              )}
            </>
          )}

          {webGpuSupported && (
            <button
              type="button"
              onClick={() => setPreferWebGPU((v) => !v)}
              className="rounded border border-cad-border bg-cad-panel px-2 py-0.5 font-mono text-[11px] text-cad-text hover:border-sky-500"
              title="Alternar entre WebGPU nativo y WebGL2 con etiquetas SDF Troika"
            >
              {preferWebGPU ? 'Usar WebGL2+SDF' : 'Probar WebGPU'}
            </button>
          )}
          <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] text-emerald-400">
            {activeRendererBadge}
          </span>
        </div>
      </div>

      {/* Viewport Three.js */}
      <div className="relative flex-1 overflow-hidden">
        <div ref={mountRef} className="h-full w-full" />
        {sceneMode === 'biaxial' && (
          <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap gap-2 rounded border border-cad-border bg-cad-panel/90 px-3 py-1.5 text-[11px]">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-sky-500" />
              Compresión (φ={geometry.transverseType === 'spiral' ? '0.75' : '0.65'})
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-amber-500" />
              Transición
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" />
              Tracción (φ=0.90)
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
