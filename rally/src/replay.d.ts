export const VERSION: number;
export const HZ: number;
export const MAX_TICKS: number;
export function validRecording(recording: unknown): recording is string;
export function verifyRun(
  recording: string,
  yieldThread: () => Promise<void>,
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
): (
  time: number,
) => Record<'x' | 'y' | 'z' | 'h' | 'p' | 'q' | 'gy' | 'st' | 'dist' | 'v' | 'buttons', number> & {
  finished: boolean;
};
