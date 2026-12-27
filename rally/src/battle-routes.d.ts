export type BattleCircuit = { key: string; name: string; country: string; version: number };
export const battleCircuits: BattleCircuit[];
export function byCircuit(key: string): BattleCircuit | undefined;
export function byVersion(version: number): BattleCircuit | undefined;
export function battleUrl(key: string, query?: string): string;
