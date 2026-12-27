export type Vehicle = {
  id: number;
  key: string;
  name: string;
  speed: number;
  power: number;
  grip: number;
};
export const vehicles: Vehicle[];
export function grid(vehicle: number): number[];
