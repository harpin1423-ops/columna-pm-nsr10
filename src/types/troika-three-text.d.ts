declare module 'troika-three-text' {
  import * as THREE from 'three';

  export class Text extends THREE.Mesh {
    constructor();
    text: string;
    font: string | null;
    fontSize: number;
    color: number | string | THREE.Color;
    anchorX: number | 'left' | 'center' | 'right';
    anchorY: number | 'top' | 'top-baseline' | 'middle' | 'bottom-baseline' | 'bottom';
    outlineWidth: number | string;
    outlineColor: number | string | THREE.Color;
    fillOpacity: number;
    depthOffset: number;
    maxWidth: number;
    textAlign: 'left' | 'right' | 'center' | 'justify';
    sync(callback?: () => void): void;
    dispose(): void;
  }
}
