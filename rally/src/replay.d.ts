export const VERSION: number;
export const CITY_VERSION: number;
export const SNOW_MANUAL: number;
export const CITY_MANUAL: number;
export const SNOW_SUSPENSION: number;
export const CITY_SUSPENSION: number;
export const SNOW_CONTACT: number;
export const CITY_CONTACT: number;
export const SNOW_BATTLE: number;
export const CITY_BATTLE: number;
export { battleCircuits, byCircuit, byVersion } from "./battle-routes.js";
export function isBattle(version: number): boolean;
export function editions(version: number): number[];
export const versions: number[];
export function legacy(version: number): number;
export function validSetup(version: unknown, vehicle: unknown): boolean;
export const HZ: number;
export const MAX_TICKS: number;
export const MAX_RECORDING: number;
export function recordingTicks(recording: unknown): number;
export function validRecording(recording: unknown): recording is string;
export function raceLine(frames: Float32Array): Float32Array;
export function rivalTrack(
  data: Float32Array,
  ms: number,
  version: number,
): (time: number) => Record<'x' | 'z' | 's' | 'd' | 'h' | 'v' | 'st' | 'skid' | 'buttons', number>;
export function verifyRun(
  recording: string,
  yieldThread: () => Promise<void>,
  version?: number,
  vehicle?: number,
  rivals?: { vehicle: number; ms: number; at: ReturnType<typeof rivalTrack> }[],
): Promise<{
  ms: number;
  place: number;
  peak: number;
  frames: Float32Array;
} | null>;
export function encodeInput(
  input: Partial<Record<'gas' | 'brake' | 'left' | 'right' | 'hand', boolean>>,
  recover?: boolean,
): string;
export function ghostTrack(
  data: Float32Array,
  ms: number,
  version?: number,
): (time: number) => Record<
  'x' | 'y' | 'z' | 'h' | 'p' | 'q' | 'gy' | 'st' | 'dist' | 'v' | 'buttons',
  number
> & {
  finished: boolean;
  s?: number;
  d?: number;
  damage?: number;
  brake?: number;
  rollFL?: number;
  rollFR?: number;
  rollRL?: number;
  rollRR?: number;
  sl?: number;
  skid?: number;
  travelFL?: number;
  travelFR?: number;
  travelRL?: number;
  travelRR?: number;
  frontL?: number;
  frontR?: number;
  sideL?: number;
  sideR?: number;
  backL?: number;
  backR?: number;
};
