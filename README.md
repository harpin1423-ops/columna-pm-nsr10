# Columna P–M NSR-10 — Plataforma de Diagramas de Interacción y Flexión Biaxial

Aplicación web profesional de ingeniería estructural para diseñar, detallar y verificar columnas de concreto reforzado (**cuadradas**, **rectangulares** y **circulares**) según el **Reglamento Colombiano de Construcción Sismo Resistente NSR-10 (Título C y Capítulo C.21, basado en ACI 318-08)**.

## Características Principales

- **Motor Gráfico Vectorial 2D Acelerado por GPU (Cero SVG)**:
  - Renderizado vectorial directo en **Skia vía CanvasKit (WASM + WebGL2)** con antialiasing, sombreados diagonales (hatch), flechas vectoriales, cotas automáticas CAD y *glyph shaping* Unicode real (`DejaVuSans` / `DejaVuSansMono`).
  - Zoom y paneo infinitos sin pérdida de calidad, *hit-testing* en tiempo real, *crosshair* interactivo y etiquetas ancladas dinámicamente a la geometría.
- **Colocación Dinámica del Acero Longitudinal y Transversal (NSR-10)**:
  - Base de datos interna editable con la serie en octavos de pulgada (`No. 2` a `No. 18`) y la serie métrica (`6M` a `55M`), permitiendo mezclar diámetros y paquetes de 2, 3 o 4 barras.
  - **Modo A (Plantillas)**: 4 esquinas, distribución perimetral `nx × ny`, dos caras opuestas (`X` o `Y`), distribución asimétrica y distribución circular equidistante con rotación inicial.
  - **Modo B (Manual directo en el lienzo Skia)**: clic para colocar, arrastrar para mover con *snapping* magnético al núcleo confinado, barras existentes y cuadrícula, espejado respecto a ejes `X`/`Y`, borrado con `Supr` y tabla numérica sincronizada.
  - Generación automática de estribos cerrados con ganchos sísmicos a `135°` y **ganchos suplementarios según NSR-10 C.7.10.5.3** (distancia libre ≤ 150 mm a barra arriostrada).
- **Motor Estructural Desacoplado en Web Worker**:
  - Compatibilidad de deformaciones ($\varepsilon_{cu} = 0.003$), bloque equivalente de Whitney ($a = \beta_1 c \le H$), descuento exacto del concreto desplazado por barras en compresión y centroide plástico exacto para secciones asimétricas.
  - Fórmula analítica exacta del segmento circular comprimido (validada contra integración por 6 000 fibras con diferencia < 0.02 %).
  - Factores $\phi$ según **NSR-10 C.9.3.2** ($0.65$ estribos / $0.75$ espiral, transición lineal entre $\varepsilon_y$ y $0.005$, $0.90$ tracción) y límite superior $\phi P_{n,\text{máx}}$ según **C.10.3.6**.
  - **Superficie de interacción biaxial 3D** ($0^\circ\text{–}360^\circ$) y verificación de cargas mayoradas $(P_u, M_{ux}, M_{uy})$ por método radial exacto y por método de **Bresler**.
  - Conmutación instantánea de unidades: **SI** (`kN, kN·m, MPa, mm`) ↔ **MKS** (`tf, tf·m, kgf/cm², cm`).
- **Visualización 3D (`Three.js` WebGPU / WebGL2 + `troika-three-text` SDF)**:
  - Columna extruida con concreto PBR semitransparente, modos Rayos X / Sólido / Alámbrico, plano de corte interactivo, estribos o espiral continua al paso real y superficie biaxial 3D.
- **Cálculo Paso a Paso (`KaTeX`) y Memoria Técnica Detallada**:
  - Cada ecuación se presenta en forma general, sustitución numérica y resultado con unidades y numeral NSR-10.
  - Exportación a **PDF multipágina en alta resolución (≥ 300 dpi)** con `pdf-lib` + `fontkit`, **HTML imprimible**, **CSV/Excel** de los puntos del diagrama y **JSON** del proyecto.

## Arquitectura Modular

```text
src/
├── data/          # Base de datos editable de barras NSR-10 (imperial y métrica) y cálculo de β1
├── core/          # Tipos, unidades SI/MKS, layouts/snapping, validaciones NSR-10, solver P-M/Biaxial, Web Worker y Zustand
│   └── __tests__/ # Suite Vitest validada contra 3 ejemplos resueltos manualmente (tolerancia <= 0.5 %)
├── render2d/      # Motor vectorial GPU Skia (CanvasKit WASM): sección, perfiles ε/f/F y diagrama P-M (sin SVG)
├── render3d/      # Motor 3D Three.js (WebGPU / WebGL2) + etiquetas SDF Troika: columna armada y superficie biaxial
├── report/        # Desarrollo matemático KaTeX paso a paso y exportadores PDF (300 DPI), HTML, CSV y JSON
└── ui/            # Paneles de entrada, resultados/chequeos en tiempo real y editor de catálogo NSR-10
```

## Instalación y Ejecución

```bash
npm install
npm run dev
```

### Pruebas Unitarias y Compilación de Producción

```bash
npm test
npm run build
```

## Supuestos Técnicos Adoptados

1. **Centroide de momentos**: Todos los momentos resistentes nominales y de diseño ($M_{nx}, M_{ny}$) se refieren al **Centroide Plástico** $(x_{pc}, y_{pc})$ de la sección compuesta para garantizar momento nulo en compresión uniforme pura $P_0$.
2. **Concreto desplazado**: Para toda barra cuyo centroide se ubique dentro del bloque comprimido de Whitney ($d_i \le a$), se descuenta el esfuerzo $0.85 f'_c$ sobre el área $A_{si}$ de la barra.
3. **Deformación de fluencia**: Se adopta $\varepsilon_y = f_y / E_s$ para el límite de control por compresión e inicio de la zona de transición de $\phi$ (NSR-10 C.9.3.2.2).
