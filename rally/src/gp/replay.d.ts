import type { Setup } from './spec.js';
export const GP_VERSION: number;
export const BOARD_VERSION: number;
export const MAX_BYTES: number;
export const MAX_WIRE_BYTES: number;
export const TIMEOUT: number;
export function boardKey(setup: Setup): string;
export function inspectRecording(bytes: Uint8Array): number;

export type Run = { id: string; vehicle: number; ms: number; name: string; frames: Uint8Array | string };
export function recordedCar(
  row: Run,
): Omit<Run, 'frames'> & {
  at(t: number): { s: number; d: number; v: number; gear: number; aero: number; flap: number };
};
export function verifyRecording(
  setup: Setup,
  bytes: Uint8Array,
  rivals?: ReturnType<typeof recordedCar>[],
  yieldTask?: () => Promise<void>,
): Promise<{
  ms: number;
  place: number;
  peak: number;
  lap: number;
  stops: number;
  frames: Uint8Array;
} | null>;
