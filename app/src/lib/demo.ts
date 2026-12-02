/** In-memory walkthrough used when there is no live escrow. Nothing is sent to a chain. */
import type { Deal, DealEvent, Proof, Status, Terms, Wallet } from './chain'
import type { Receipt } from './rpc'

export const isDemo = () => import.meta.env.VITE_DEMO !== '0'

export const DEMO_PROJECT = '0x000000000000000000000000000000000000a11c'
export const DEMO_CREATOR = '0x000000000000000000000000000000000000b0b1'
export const DEMO_TREASURY = '0x000000000000000000000000000000000000fee1'
const SETUP = 92600000000000000n
const BPS = 250n
const KEY = 'nailpost-demo-v1'
const CREATED = '0x6643b99b679cd9a944df9201b8a5947665f4ddb2820f2fe57c9960d512aa1bf7'

export const SAMPLE = {
  handle: 'TapeOutCF',
  kol: DEMO_CREATOR,
  amount: '500',
  link: 'web3.okx.com/zh-hans/xlayer/hackathon-voting',
  tag: '#TapeOut',
  text: 'Developer Leaderboard',
  post: 'https://x.com/TapeOutCF/status/2120843420050809214',
}

type Row = { deal: Deal; events: DealEvent[]; receipt: string | null; held: bigint }
type State = { now: number; nextId: number; nextCircuit: number; rows: Row[] }

const listeners = new Set<() => void>()
const notify = () => { persist(); listeners.forEach((f) => f()) }
export const onDemoChange = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }

const empty = (): State => ({ now: Math.floor(Date.now() / 1000), nextId: 1, nextCircuit: 1, rows: [] })

const revive = (_k: string, v: unknown) =>
  (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v as object).length === 1 && typeof (v as { __b?: unknown }).__b === 'string')
    ? BigInt((v as { __b: string }).__b)
    : v
const replace = (_k: string, v: unknown) => (typeof v === 'bigint' ? { __b: v.toString() } : v)

function load(): State {
  try {
    const raw = sessionStorage.getItem(KEY)
    if (!raw) return empty()
    return JSON.parse(raw, revive) as State
  } catch { return empty() }
}

function persist() {
  sessionStorage.setItem(KEY, JSON.stringify(state, replace))
}

let state = load()
const row = (id: number) => { const r = state.rows.find((x) => x.deal.id === id); if (!r) throw new Error(`There is no deal ${id} in this demo.`); return r }
const fakeTx = () => ('0x' + Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('').padEnd(64, '0')) as `0x${string}`
const pad = (n: bigint | number, bytes = 32) => n.toString(16).padStart(bytes * 2, '0')
const padAddr = (a: string) => a.slice(2).toLowerCase().padStart(64, '0')
const rec = (logs: Receipt['logs'] = []): Receipt => ({ status: '0x1', transactionHash: fakeTx() as Receipt['transactionHash'], logs, blockNumber: '0x1', gasUsed: '0x5208' })
const ev = (name: string, args: Record<string, unknown> = {}): DealEvent => ({ name, args, block: 0, tx: fakeTx(), time: state.now })

function writeReceipt(d: Deal, status: 'paid' | 'refunded') {
  return JSON.stringify({
    deal: d.id, status, post: d.postId.toString(), handle: d.terms.handle,
    amount: d.terms.amount.toString(), token: d.terms.token.toLowerCase(),
    kol: d.terms.kol.toLowerCase(), funder: d.funder.toLowerCase(), settledAt: state.now,
  })
}

export const demoSetupFee = async () => SETUP
export const demoPlatformBps = async () => BPS
export const demoDealCount = async () => state.rows.length
export const demoReadDeal = async (id: number) => row(id).deal
export const demoListDeals = async () => [...state.rows].map((r) => r.deal).sort((a, b) => b.id - a.id)
export const demoEvents = async (id: number) => row(id).events
export const demoReceipt = async (container: string) => state.rows.find((r) => r.deal.container.toLowerCase() === container.toLowerCase())?.receipt ?? null
export const demoChainTime = async () => BigInt(state.now)
export const demoBalance = async (_t: string, owner: string) => state.rows.find((r) => r.deal.container.toLowerCase() === owner.toLowerCase())?.held ?? 0n
export const demoAllowance = async () => 2n ** 256n - 1n

export function demoWallet(address: string): Wallet {
  return { address, request: async () => [], send: async () => rec() }
}

export function demoCreatedId(receipt: Receipt): number {
  const log = receipt.logs.find((l) => l.topics[0] === CREATED)
  if (!log) throw new Error('The deal was created but its id could not be read from the receipt.')
  return Number(BigInt(log.topics[1]))
}

export async function demoCreate(w: Wallet, t: Terms): Promise<Receipt> {
  const id = state.nextId++
  const circuitId = BigInt(state.nextCircuit++)
  const container = '0x' + pad(circuitId + 0xc0n, 20)
  const deal: Deal = {
    id, funder: w.address, container, circuitId, createdAt: BigInt(state.now), holdEnds: 0n, postId: 0n, status: 'Funded', terms: { ...t },
  }
  const logs: Receipt['logs'] = [{
    address: '0x000000000000000000000000000000000000e5c0',
    topics: [CREATED, ('0x' + pad(BigInt(id))) as `0x${string}`, ('0x' + padAddr(w.address)) as `0x${string}`, ('0x' + padAddr(t.kol)) as `0x${string}`],
    data: '0x', blockNumber: '0x1', transactionHash: fakeTx(),
  }]
  const receipt = rec(logs)
  state.rows.push({ deal, held: t.amount, receipt: null, events: [ev('DealCreated', { dealId: BigInt(id), funder: w.address, kol: t.kol })] })
  notify()
  return receipt
}

function parsePostId(post?: string) {
  const m = (post || '').match(/status\/(\d+)/)
  if (!m) throw new Error('Paste a link like https://x.com/you/status/123.')
  return m[1]
}

const dummySig = '0x' + 'ab'.repeat(65)

export async function demoFetchProof(dealId: number, kind: 'post' | 'hold' | 'check', post?: string) {
  const r = row(dealId)
  const checkedAt = state.now
  if (kind === 'post') {
    if (r.deal.status !== 'Funded') return { dealId, kind, verdict: 'none', checkedAt, reasons: [`deal is ${r.deal.status}`] }
    const postId = parsePostId(post)
    return { dealId, kind, verdict: 'post-ok' as const, signature: dummySig, checkedAt, postId, reasons: [] as string[] }
  }
  const postId = r.deal.postId.toString()
  if (kind === 'hold') {
    if (state.now < Number(r.deal.holdEnds)) return { dealId, kind, verdict: 'none', checkedAt, postId, reasons: [`hold window ends at ${r.deal.holdEnds}`] }
    return { dealId, kind, verdict: 'hold-ok' as const, signature: dummySig, checkedAt, postId, reasons: [] as string[] }
  }
  return { dealId, kind, verdict: 'none', checkedAt, postId, reasons: ['The post is still up in this demo.'] }
}

export async function demoSubmit(dealId: number, postId: string | bigint) {
  const r = row(dealId)
  if (r.deal.status !== 'Funded') throw new Error('Bad Status')
  r.deal.postId = BigInt(postId)
  r.deal.holdEnds = BigInt(state.now + Number(r.deal.terms.holdSecs))
  r.deal.status = 'Live'
  r.events.push(ev('PostAccepted', { dealId: BigInt(dealId), postId: r.deal.postId, holdEnds: r.deal.holdEnds }))
  notify()
  return rec()
}

export async function demoClaim(dealId: number) {
  const r = row(dealId)
  if (r.deal.status !== 'Live') throw new Error('Bad Status')
  if (state.now < Number(r.deal.holdEnds)) throw new Error('Too Early')
  const fee = r.deal.terms.amount * BPS / 10000n
  r.held = 0n
  r.deal.status = 'Paid'
  r.receipt = writeReceipt(r.deal, 'paid')
  r.events.push(ev('Paid', { dealId: BigInt(dealId), kol: r.deal.terms.kol, net: r.deal.terms.amount - fee, fee }))
  r.events.push(ev('ReceiptWritten', { dealId: BigInt(dealId), container: r.deal.container, ok: true }))
  notify()
  return rec()
}

export async function demoRefundOnFail(dealId: number) {
  return demoRefund(dealId, 1)
}
export async function demoRefundTimeout(dealId: number) {
  const r = row(dealId)
  if (r.deal.status === 'Funded' && state.now > Number(r.deal.terms.postBy) + 86400) return demoRefund(dealId, 2)
  if (r.deal.status === 'Live' && state.now > Number(r.deal.holdEnds) + 3 * 86400) return demoRefund(dealId, 3)
  throw new Error('Too Early')
}
function demoRefund(dealId: number, reason: number) {
  const r = row(dealId)
  r.held = 0n
  r.deal.status = 'Refunded' as Status
  r.receipt = writeReceipt(r.deal, 'refunded')
  r.events.push(ev('Refunded', { dealId: BigInt(dealId), funder: r.deal.funder, amount: r.deal.terms.amount, reason: BigInt(reason) }))
  r.events.push(ev('ReceiptWritten', { dealId: BigInt(dealId), container: r.deal.container, ok: true }))
  notify()
  return rec()
}

/** Jump the demo clock to the end of the hold window so the payout can be released. */
export function skipHold(dealId: number) {
  const r = row(dealId)
  if (r.deal.status !== 'Live') throw new Error('The hold window has not started.')
  state.now = Math.max(state.now, Number(r.deal.holdEnds))
  notify()
}

export function resetDemo() {
  sessionStorage.removeItem(KEY)
  state = empty()
  notify()
}

export function dummyProof(p: { dealId: number; postId?: string; verdict: Proof['verdict']; checkedAt: number }): Proof {
  return { dealId: String(p.dealId), postId: p.postId, verdict: p.verdict, checkedAt: String(p.checkedAt), signature: dummySig }
}
