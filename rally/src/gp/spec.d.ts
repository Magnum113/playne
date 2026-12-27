export interface Setup {
  mode: 'formula' | 'asphalt';
  track: string;
  vehicle: number;
  laps: number;
  weather: 'dry' | 'mixed' | 'rain';
  tyre: 'S' | 'M' | 'H' | 'I' | 'W';
  manual: boolean;
  pro: boolean;
}
export const HZ: number;
export const circuits: { key: string; name: string; length: number }[];
export function settings(input?: Partial<Setup>): Setup;
export function labelCar(id: number): string;
export function lapLabel(laps: number): string;
