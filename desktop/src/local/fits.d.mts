import type { Variant } from './variants.mjs';
export interface Machine { memory: number; free?: number; cards?: { name?: string; memory: number; free?: number; shared?: boolean }[]; disk?: number }
export interface Model { id: string; name: string; total: number; downloads: number; likes: number; context?: number; sees: boolean; code: boolean; thinks: boolean; kind?: string; base?: string; works?: number; at?: string; versions?: Variant[] }
export interface Place { group: 'well' | 'push' | 'no'; need: number; where: 'card' | 'both' | 'processor' | 'none'; why: 'card' | 'shared' | 'experts' | 'mostly' | 'small' | 'spills' | 'full' | 'slow' | 'squeezed' | 'disk' | 'memory'; words?: number; busy?: 'card' | 'memory' }
export interface Verdict extends Place { quant: string; size: number; sure?: boolean }
export type Judged = Model & Verdict;
export function sizeAt(total: number, quant: string): number;
export function need(size: number, context?: number): number;
export function share(id: string, total?: number, kind?: string, base?: string): number;
export function experts(config: any): number;
export function place(size: number, pc: Machine, o?: { works?: number; context?: number }): Place;
export function room(pc: Machine): number;
export function judge(model: { id: string; total: number; kind?: string; base?: string; works?: number; versions?: Variant[] }, pc: Machine): Verdict;
export function familyOf(id: string): string;
export function gather(list: any[]): Model[];
export function sorted(models: Model[], pc: Machine): { well: Judged[]; push: Judged[]; no: Judged[] };
export function altered(id: string): boolean;
