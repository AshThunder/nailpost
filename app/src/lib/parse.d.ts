export type Draft = {
  total: number; perSlot: number; token: 'USDC' | 'USDT' | 'USDT0'; slots: number; durationDays: number; postWindowDays: number
  stages: boolean; split: number[]; link: string; tag: string; text: string; about: string; handles: string[]; wallets: string[]
}
export type Span = { start: number; end: number; kind: 'amt' | 'cnt' | 'dur' | 'rule' }
export const TOKENS: string[]
export const MAX_SLOTS: number
export const DAY: number
export const SYSTEM_PROMPT: string
export function defaultDraft(): Draft
export function regexParse(input: string): { draft: Draft; spans: Span[] }
export function coerceDraft(raw: unknown): Draft
export function validateDraft(d: Draft): { ok: boolean; errors: Partial<Record<keyof Draft | 'rules', string>> }
export function schedule(d: Draft, now: number): { notBefore: number; postBy: number; at: number[]; bps: number[] }
