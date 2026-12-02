/** In-browser simulation used on the public demo. Nothing is sent to a chain; state lives in this tab. */
import type { Deal, DealEvent, ProofKind, Status, Terms, VerifierResult, Wallet } from './chain'
import type { Receipt } from './rpc'

export const isDemo = () => import.meta.env.VITE_DEMO !== '0'

export const DEMO_PROJECT = '0x000000000000000000000000000000000000a11c'
export const DEMO_CREATOR = '0x000000000000000000000000000000000000b0b1'
const USDC = '0x74b7f16337b8972027f6196a17a631ac6de26d22'
const ZERO = '0x0000000000000000000000000000000000000000'
const SETUP_BASE = 91300000000000000n // tape-out + margin
const RELEASE = 1300000000000000n
const BPS = 250n
const DAY = 86400
const KEY = 'nailpost-demo-v2'

type Row = { deal: Deal; events: DealEvent[]; files: Record<string, string>; held: bigint }
type State = { offset: number; nextId: number; nextCampaign: number; nextCircuit: number; rows: Row[]; names: Record<number, string> }

const listeners = new Set<() => void>()
const notify = () => { persist(); listeners.forEach((f) => f()) }
export const onDemoChange = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
export const demoNow = () => Math.floor(Date.now() / 1000) + state.offset

const revive = (_k: string, v: unknown) =>
  (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v as object).length === 1 && typeof (v as { __b?: unknown }).__b === 'string') ? BigInt((v as { __b: string }).__b) : v
const replace = (_k: string, v: unknown) => (typeof v === 'bigint' ? { __b: v.toString() } : v)
function load(): State {
  try { const raw = sessionStorage.getItem(KEY); if (raw) return JSON.parse(raw, revive) as State } catch { /* fresh */ }
  return seed()
}
function persist() { try { sessionStorage.setItem(KEY, JSON.stringify(state, replace)) } catch { /* private mode */ } }

const hex = (n: number) => Math.floor(Math.random() * 16 ** n).toString(16).padStart(n, '0')
const fakeTx = () => ('0x' + Array.from({ length: 8 }, () => hex(8)).join('')) as `0x${string}`
const rec = (): Receipt => ({ status: '0x1', transactionHash: fakeTx(), logs: [], blockNumber: '0x1', gasUsed: '0x5208' })
const ev = (name: string, time: number, args: Record<string, unknown> = {}): DealEvent => ({ name, args, block: 0, tx: fakeTx(), time })

function terms(over: Partial<Terms>): Terms {
  return { kol: ZERO, token: USDC, amount: 100_000000n, notBefore: 0n, postBy: 0n, handle: '', link: 'web3.okx.com/xlayer', tag: '#TapeOut', text: '', at: [], bps: [10000], ...over }
}

function receiptJson(r: Row, payout: number, at: number) {
  const d = r.deal
  return JSON.stringify({
    deal: d.id, campaign: d.campaignId, status: d.status === 'Paid' ? 'paid' : d.status === 'Refunded' ? 'refunded' : 'partial',
    payout, payouts: d.terms.at.length, post: d.postId.toString(), handle: d.terms.handle, amount: d.terms.amount.toString(),
    released: d.released.toString(), token: d.terms.token, kol: d.terms.kol.toLowerCase(), funder: d.funder.toLowerCase(), at,
  })
}

function seed(): State {
  const now = Math.floor(Date.now() / 1000)
  const s: State = { offset: 0, nextId: 1, nextCampaign: 1, nextCircuit: 4101, rows: [], names: {} }
  const add = (campaignId: number, t: Terms, createdAt: number) => {
    const id = s.nextId++
    const circuitId = BigInt(s.nextCircuit++)
    const deal: Deal = {
      id, funder: DEMO_PROJECT, container: '0x' + (0xc0de0000n + circuitId).toString(16).padStart(40, '0'), circuitId, campaignId,
      released: 0n, okbLeft: RELEASE * BigInt(t.at.length), createdAt: BigInt(createdAt), acceptedAt: 0n, claimedAt: 0n, postId: 0n,
      nextTranche: 0, open: t.kol === ZERO, status: 'Funded', terms: { ...t },
    }
    const r: Row = { deal, held: t.amount, files: {}, events: [ev('DealCreated', createdAt, { dealId: BigInt(id), campaignId: BigInt(campaignId), kol: t.kol })] }
    s.rows.push(r)
    return r
  }
  const claim = (r: Row, kol: string, handle: string, at: number) => {
    r.deal.terms.kol = kol; r.deal.terms.handle = handle; r.deal.claimedAt = BigInt(at)
    r.events.push(ev('SlotClaimed', at, { kol, handle }))
  }
  const accept = (r: Row, postId: string, at: number) => {
    r.deal.postId = BigInt(postId); r.deal.acceptedAt = BigInt(at); r.deal.status = 'Live'
    r.events.push(ev('PostAccepted', at, { postId: r.deal.postId }))
  }
  const pay = (r: Row, at: number) => {
    const i = r.deal.nextTranche
    const g = gross(r.deal.terms, i), fee = (g * BPS) / 10000n
    r.deal.released += g; r.held -= g; r.deal.nextTranche++
    if (r.deal.nextTranche === r.deal.terms.at.length) r.deal.status = 'Paid'
    r.events.push(ev('TranchePaid', at, { index: BigInt(i), net: g - fee, fee }))
    r.files[r.deal.status === 'Paid' ? '/receipt.json' : `/payout-${i + 1}.json`] = receiptJson(r, i + 1, at)
    r.events.push(ev('ReceiptWritten', at, { ok: true }))
  }

  // Campaign 1: finished a month-long run. One paid, one refunded (post deleted), one ready to collect.
  const c1 = s.nextCampaign++, t1 = now - 31 * DAY
  s.names[c1] = 'Builder week on X Layer'
  const base1 = terms({ amount: 120_000000n, notBefore: BigInt(t1 - 3600), postBy: BigInt(t1 + 7 * DAY), at: [BigInt(t1 + 30 * DAY)], bps: [10000], tag: '#BuildOnXLayer', link: 'web3.okx.com/xlayer' })
  const a = add(c1, { ...base1 }, t1), b = add(c1, { ...base1 }, t1), c = add(c1, { ...base1 }, t1)
  claim(a, '0x000000000000000000000000000000000000c4a1', 'chainpilled', t1 + 2 * 3600); accept(a, '2120843420050809214', t1 + 9 * 3600); pay(a, t1 + 30 * DAY + 1800)
  claim(b, '0x000000000000000000000000000000000000f11b', 'quickflip', t1 + 3 * 3600); accept(b, '2121998480394555466', t1 + DAY)
  const failAt = t1 + 6 * DAY
  b.held = 0n; b.deal.status = 'Refunded'
  b.events.push(ev('Refunded', failAt, { amount: b.deal.terms.amount, reason: 1n }))
  b.files['/receipt.json'] = receiptJson(b, 0, failAt)
  b.events.push(ev('ReceiptWritten', failAt, { ok: true }))
  claim(c, DEMO_CREATOR, 'devbrief', t1 + 5 * 3600); accept(c, '2122440011223344556', t1 + 20 * 3600)

  // Campaign 2: live now, paid in stages (optional). One posted, one claimed and waiting, three open.
  const c2 = s.nextCampaign++, t2 = now - 26 * 3600
  s.names[c2] = 'X Layer TapeOut launch'
  const base2 = terms({ amount: 100_000000n, notBefore: BigInt(t2 - 3600), postBy: BigInt(t2 + 7 * DAY), at: [BigInt(t2 + 30 * DAY), BigInt(t2 + 60 * DAY), BigInt(t2 + 90 * DAY)], bps: [5000, 3000, 2000], tag: '#TapeOut', link: 'web3.okx.com/xlayer' })
  const p = add(c2, { ...base2, kol: '0x000000000000000000000000000000000000d00d', handle: 'nitesh_on_chain' }, t2)
  p.events.push(ev('SlotClaimed', t2, { kol: p.deal.terms.kol, handle: 'nitesh_on_chain', preassigned: true }))
  accept(p, '2127681003841810652', t2 + 4 * 3600)
  const q = add(c2, { ...base2 }, t2)
  claim(q, '0x000000000000000000000000000000000000e1e1', 'layer_lena', now - 10 * 3600)
  for (let i = 0; i < 3; i++) add(c2, { ...base2 }, t2)
  return s
}

let state = load()
const row = (id: number) => { const r = state.rows.find((x) => x.deal.id === id); if (!r) throw new Error(`There is no deal ${id} in this demo.`); return r }
const clone = (d: Deal): Deal => ({ ...d, terms: { ...d.terms, at: [...d.terms.at], bps: [...d.terms.bps] } })
function gross(t: Terms, i: number) {
  if (i === t.at.length - 1) return t.amount - t.bps.slice(0, i).reduce((s, b) => s + (t.amount * BigInt(b)) / 10000n, 0n)
  return (t.amount * BigInt(t.bps[i])) / 10000n
}
const fail = (msg: string): never => { throw new Error(msg) }

export const demoSetupFee = async (n: number) => SETUP_BASE + RELEASE * BigInt(n)
export const demoPlatformBps = async () => BPS
export const demoDealCount = async () => state.rows.length
export const demoReadDeal = async (id: number) => clone(row(id).deal)
export const demoListDeals = async () => state.rows.map((r) => clone(r.deal)).sort((a, b) => b.id - a.id)
export const demoEvents = async (id: number) => row(id).events
export const demoReceipt = async (container: string, path: string) => state.rows.find((r) => r.deal.container.toLowerCase() === container.toLowerCase())?.files[path] ?? null
export const demoBalance = async (_t: string, owner: string) => state.rows.find((r) => r.deal.container.toLowerCase() === owner.toLowerCase())?.held ?? 0n
export const demoCampaignName = (id: number) => state.names[id]
export function demoWallet(address: string): Wallet { return { address, request: async () => [], send: async () => rec() } }

export async function demoCreate(w: Wallet, t: Terms, campaignId: number, meta?: { name?: string }) {
  await new Promise((r) => setTimeout(r, 350))
  if (campaignId === 0) { campaignId = state.nextCampaign++; if (meta?.name) state.names[campaignId] = meta.name }
  const id = state.nextId++
  const circuitId = BigInt(state.nextCircuit++)
  const now = demoNow()
  const deal: Deal = {
    id, funder: w.address, container: '0x' + (0xc0de0000n + circuitId).toString(16).padStart(40, '0'), circuitId, campaignId,
    released: 0n, okbLeft: RELEASE * BigInt(t.at.length), createdAt: BigInt(now), acceptedAt: 0n, claimedAt: 0n, postId: 0n,
    nextTranche: 0, open: t.kol === ZERO, status: 'Funded', terms: { ...t, token: t.token.toLowerCase() },
  }
  state.rows.push({ deal, held: t.amount, files: {}, events: [ev('DealCreated', now, { dealId: BigInt(id), campaignId: BigInt(campaignId), kol: t.kol })] })
  notify()
  return { dealId: id, campaignId }
}

export async function demoClaimSlot(w: Wallet, dealId: number, handle: string) {
  const r = row(dealId), d = r.deal, now = demoNow()
  if (!d.open || d.status !== 'Funded') fail('This slot is not open.')
  if (now > Number(d.terms.postBy)) fail('Too late: the posting deadline passed.')
  if (w.address.toLowerCase() === d.funder.toLowerCase()) fail('The project cannot claim its own slot. Switch to Creator in the demo bar.')
  if (!/^[a-z0-9_]{1,15}$/.test(handle)) fail('X handles are 1 to 15 lowercase letters, numbers or _.')
  if (d.terms.kol !== ZERO) {
    if (now <= Number(d.claimedAt) + 72 * 3600) fail('That slot is taken.')
    demoReopen(dealId, 2)
  }
  const mates = state.rows.filter((x) => x.deal.campaignId === d.campaignId && x.deal.id !== dealId && x.deal.status !== 'Refunded')
  if (mates.some((x) => x.deal.terms.kol.toLowerCase() === w.address.toLowerCase())) fail('This wallet already holds a slot in this campaign.')
  if (mates.some((x) => x.deal.terms.handle === handle)) fail(`@${handle} already holds a slot in this campaign.`)
  d.terms.kol = w.address; d.terms.handle = handle; d.claimedAt = BigInt(now)
  r.events.push(ev('SlotClaimed', now, { kol: w.address, handle }))
  notify()
  return rec()
}

export function demoReopen(dealId: number, reason: 1 | 2, w?: Wallet) {
  const r = row(dealId), d = r.deal
  if (reason === 1 && w && w.address.toLowerCase() !== d.funder.toLowerCase()) fail('Only the project that funded this campaign can do that.')
  if (!d.open || d.status !== 'Funded' || d.terms.kol === ZERO) fail('There is no claim to clear on this slot.')
  if (reason === 2 && demoNow() <= Number(d.claimedAt) + 72 * 3600) fail('The claim has not lapsed yet.')
  r.events.push(ev('SlotReopened', demoNow(), { kol: d.terms.kol, reason: BigInt(reason) }))
  d.terms.kol = ZERO; d.terms.handle = ''; d.claimedAt = 0n
  notify()
  return Promise.resolve(rec())
}

function postParts(post?: string) {
  const m = (post || '').match(/(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d{5,25})/)
  if (!m) throw new Error('Paste a post link like https://x.com/you/status/123.')
  return { author: m[1].toLowerCase(), id: m[2] }
}
const SIG = '0x' + 'ab'.repeat(65)

export async function demoFetchProof(dealId: number, kind: ProofKind, post?: string): Promise<VerifierResult> {
  await new Promise((r) => setTimeout(r, 450))
  const d = row(dealId).deal, checkedAt = demoNow()
  const none = (reasons: string[], extra = {}) => ({ dealId, verdict: 'none', checkedAt, reasons, ...extra })
  if (kind === 'post') {
    if (d.status !== 'Funded') return none([`deal is ${d.status}`])
    if (d.terms.kol === ZERO) return none(['this slot has not been claimed yet'])
    const p = postParts(post)
    if (p.author !== d.terms.handle) return none([`posted by @${p.author}, not @${d.terms.handle}`])
    return { dealId, verdict: 'post-ok', signature: SIG, checkedAt, postId: p.id, reasons: [] }
  }
  if (d.status !== 'Live') return none([`deal is ${d.status}`])
  if (kind === 'tranche') {
    const i = d.nextTranche
    if (checkedAt < Number(d.terms.at[i])) return none([`payout ${i + 1} is not due yet`], { index: i })
    return { dealId, verdict: 'tranche-ok', signature: SIG, checkedAt, postId: d.postId.toString(), index: i, reasons: [] }
  }
  return none(['the post is still up and on terms'])
}

/** Demo only: the verifier finds the post deleted on a recheck and signs a fail proof. */
export async function demoFailProof(dealId: number): Promise<VerifierResult> {
  await new Promise((r) => setTimeout(r, 450))
  return { dealId, verdict: 'fail', signature: SIG, checkedAt: demoNow(), postId: row(dealId).deal.postId.toString(), reasons: ['post not found (deleted or private)'] }
}

export async function demoSubmit(w: Wallet, dealId: number, postId: string | bigint) {
  const r = row(dealId), d = r.deal, now = demoNow()
  if (d.status !== 'Funded') fail('The deal is not waiting for a post.')
  if (w.address.toLowerCase() !== d.terms.kol.toLowerCase()) fail('Only the creator bound to this slot can do that.')
  if (d.open && now > Number(d.claimedAt) + 72 * 3600) fail('The claim lapsed (72h without an accepted post).')
  d.postId = BigInt(postId); d.acceptedAt = BigInt(now); d.status = 'Live'
  r.events.push(ev('PostAccepted', now, { postId: d.postId }))
  notify()
  return rec()
}

export async function demoClaimTranche(dealId: number, index: number) {
  const r = row(dealId), d = r.deal, now = demoNow()
  if (d.status !== 'Live' || index !== d.nextTranche) fail('The deal is not in the right state for that.')
  if (now < Number(d.terms.at[index])) fail('Too early for that yet.')
  const g = gross(d.terms, index), fee = (g * BPS) / 10000n
  d.released += g; r.held -= g; d.nextTranche++
  if (d.nextTranche === d.terms.at.length) d.status = 'Paid'
  r.events.push(ev('TranchePaid', now, { index: BigInt(index), net: g - fee, fee }))
  r.files[d.status === 'Paid' ? '/receipt.json' : `/payout-${index + 1}.json`] = receiptJson(r, index + 1, now)
  r.events.push(ev('ReceiptWritten', now, { ok: true }))
  notify()
  return rec()
}

export function demoRefund(dealId: number, reason: number) {
  const r = row(dealId), d = r.deal, now = demoNow()
  const left = d.terms.amount - d.released
  r.held = 0n; d.status = 'Refunded' as Status
  r.events.push(ev('Refunded', now, { amount: left, reason: BigInt(reason) }))
  r.files['/receipt.json'] = receiptJson(r, 0, now)
  r.events.push(ev('ReceiptWritten', now, { ok: true }))
  notify()
  return Promise.resolve(rec())
}

export async function demoRefundTimeout(dealId: number) {
  const d = row(dealId).deal, now = demoNow()
  if (d.status === 'Funded' && now > Number(d.terms.postBy) + DAY) return demoRefund(dealId, 2)
  if (d.status === 'Live' && now > Number(d.terms.at[d.nextTranche]) + 3 * DAY) return demoRefund(dealId, 3)
  return fail('Too early for that yet.')
}

/** Moves the demo clock forward to `t` (never backwards). */
export function skipTo(t: number) {
  const now = demoNow()
  if (t > now) { state.offset += t - now; notify() }
}

export function resetDemo() {
  try { sessionStorage.removeItem(KEY) } catch { /* ignore */ }
  state = seed()
  notify()
}
