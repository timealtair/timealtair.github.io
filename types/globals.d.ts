// Ambient types for the debug/observability surface that main.js attaches to
// `window` (gated behind ?debug). Dev-only metadata: never shipped, never
// imported at runtime, so the app stays plain JS with no build step.
export {};

interface ClothStatus {
  ok: boolean;
  error?: string;
  adapter?: { vendor: string; architecture: string } | null;
  grid?: number;
  vertexCount?: number;
  numConstraints?: number;
  numColors?: number;
  corners?: number[];
  driven?: number;
  frame?: number;
  time?: number;
  gravityOn?: boolean;
}

interface ClothDebug {
  advance(n: number): number;
  sample(indices: number[]): Promise<{
    time: number;
    nan: boolean;
    positions: Record<number, number[]>;
  } | null>;
}

declare global {
  interface Window {
    __status: ClothStatus;
    __debug?: ClothDebug;
  }
}
