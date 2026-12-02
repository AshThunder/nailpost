import deploy from '@/demo/deploy.json'
import * as demo from './demo'
import { DEAL_TYPES, TERMS_TYPES, decodeReturn, decodeTuple, encodeFun, formatUnits, parseUnits, formatEther, addrEq, type AbiType } from './abi'
import { rpc, injected, connectInjected, type Wallet, type Log, type Receipt, RpcError } from './rpc'

export { formatUnits, parseUnits, formatEther, addrEq, injected }
export const isDemo = demo.isDemo
export { skipHold, resetDemo, DEMO_PROJECT, DEMO_CREATOR, SAMPLE, onDemoChange, demoWallet } from './demo'
export type { Wallet }

export const cfg = deploy
export const STATUS = ['None', 'Funded', 'Live', 'Paid', 'Refunded'] as const
export type Status = (typeof STATUS)[number]
export const REFUND_REASON: Record<number, string> = { 1: 'Post broke the terms during the hold', 2: 'No accepted post before the deadline', 3: 'Payout not claimed in time' }

const sel = {
  setupFee: '0xa40b56b9', platformBps: '0xf76835e6', dealCount: '0xeadb3c9c', getDeal: '0x82fd5bac',
  createDeal: '0x795d7193', submitPost: '0x930b2bbb', claim: '0xa9e137f6', refundOnFail: '0x9eb4f361',
  refundTimeout: '0xda29af33',
}
const errSel = {
  BadSignature: '0x5cd5d233', BadStatus: '0x5c975bda', BadTerms: '0x8dc59921', EnforcedPause: '0xd93c0665',
  FeeTooLow: '0xf04f3db2', LowGas: '0x4a48966d', NotKol: '0xa622e324', TooEarly: '0x085de625', TooLate: '0xecdd1c29',
  ReentrancyGuardReentrantCall: '0x3ee5aeb5',
}
const evTopic = {
  DealCreated: '0x6643b99b679cd9a944df9201b8a5947665f4ddb2820f2fe57c9960d512aa1bf7',
  PostAccepted: '0x1d1bf8d8d944c20c554a12c24beeeb1b88677dfaa7a5e39eac6cc2d9ce4207fa',
  Paid: '0x59e5c638e8e7ab669e805847b18203cf00e4ab4d0688c3da8e486aba4cc4fed2',
  Refunded: '0x287f88c8d5bc1655d16bcc4bea7a21c8b723d315fe856a6e771c0caf0b1845be',
  ReceiptWritten: '0x9f1f7a67723c2f0b8c948b2c8c6be4108feb12a94fce3915e220c07e9d4bd0c7',
}
const topicName = Object.fromEntries(Object.entries(evTopic).map(([k, v]) => [v, k]))

const ERC20 = {
  approve: '0x095ea7b3', allowance: '0xdd62ed3e', balanceOf: '0x70a08231',
}
const REG_READ = '0xccaa7afb'

export const TOKENS: Record<string, { symbol: string; decimals: number }> = Object.fromEntries(
  Object.entries(cfg.tokens).map(([symbol, addr]) => [String(addr).toLowerCase(), { symbol, decimals: 6 }]),
)
export const tokenInfo = (a: string) => TOKENS[a.toLowerCase()] ?? { symbol: 'token', decimals: 18 }
export const fmtAmount = (token: string, v: bigint) => {
  const t = tokenInfo(token)
  const n = Number(formatUnits(v, t.decimals))
  return `${n.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${t.symbol}`
}

export type Terms = { kol: string; token: string; amount: bigint; notBefore: bigint; postBy: bigint; holdSecs: bigint; handle: string; link: string; tag: string; text: string }
export type Deal = { id: number; funder: string; container: string; circuitId: bigint; createdAt: bigint; holdEnds: bigint; postId: bigint; status: Status; terms: Terms }

let rpcUrl = cfg.rpc
export const setRpcUrl = (u: string) => { rpcUrl = u }
const call = (to: string, data: string) => rpc(rpcUrl, 'eth_call', [{ to, data }, 'latest']) as Promise<string>
const viewUint = async (to: string, selector: string, types: AbiType[] = [], values: unknown[] = []) =>
  decodeReturn('uint256', await call(to, encodeFun(selector, types, values))) as bigint

export const circuitName = (id: bigint) => `${id}.2.${cfg.processorNumber}.tape`
export const gatewayUrl = (id: bigint) => demo.isDemo() ? '' : `https://${id}-2-${cfg.processorNumber}.tapekit.org`

function toDeal(id: number, fields: unknown[]): Deal {
  const t = fields[7] as unknown[]
  return {
    id,
    funder: fields[0] as string,
    container: fields[1] as string,
    circuitId: fields[2] as bigint,
    createdAt: fields[3] as bigint,
    holdEnds: fields[4] as bigint,
    postId: fields[5] as bigint,
    status: STATUS[Number(fields[6])],
    terms: {
      kol: t[0] as string, token: t[1] as string, amount: t[2] as bigint, notBefore: t[3] as bigint,
      postBy: t[4] as bigint, holdSecs: t[5] as bigint, handle: t[6] as string, link: t[7] as string, tag: t[8] as string, text: t[9] as string,
    },
  }
}

export const setupFee = () => demo.isDemo() ? demo.demoSetupFee() : viewUint(cfg.escrow, sel.setupFee)
export const platformBps = () => demo.isDemo() ? demo.demoPlatformBps() : viewUint(cfg.escrow, sel.platformBps)
export const dealCount = async () => demo.isDemo() ? demo.demoDealCount() : Number(await viewUint(cfg.escrow, sel.dealCount))
export async function readDeal(id: number) {
  if (demo.isDemo()) return demo.demoReadDeal(id)
  const raw = await call(cfg.escrow, encodeFun(sel.getDeal, ['uint256'], [BigInt(id)]))
  return toDeal(id, decodeReturn({ tuple: DEAL_TYPES }, raw) as unknown[])
}
export async function listDeals(): Promise<Deal[]> {
  if (demo.isDemo()) return demo.demoListDeals()
  const n = await dealCount()
  return Promise.all(Array.from({ length: n }, (_, i) => readDeal(n - i)))
}

export type DealEvent = { name: string; args: Record<string, unknown>; block: number; tx: string; time?: number }
export async function dealEvents(id: number): Promise<DealEvent[]> {
  if (demo.isDemo()) return demo.demoEvents(id)
  const topic1 = '0x' + id.toString(16).padStart(64, '0')
  const logs: Log[] = await rpc(rpcUrl, 'eth_getLogs', [{ address: cfg.escrow, topics: [null, topic1], fromBlock: '0x' + Number(cfg.deployBlock).toString(16), toBlock: 'latest' }])
  const out: DealEvent[] = []
  for (const l of logs) {
    const name = topicName[l.topics[0].toLowerCase()]
    if (!name) continue
    const args = decodeEvent(name, l)
    const block = await rpc(rpcUrl, 'eth_getBlockByNumber', [l.blockNumber, false])
    out.push({ name, args, block: Number(l.blockNumber), tx: l.transactionHash, time: block?.timestamp ? Number(block.timestamp) : undefined })
  }
  return out
}

function topicAddr(t: string) { return ('0x' + t.slice(26)).toLowerCase() }
function decodeEvent(name: string, l: Log): Record<string, unknown> {
  const data = l.data || '0x'
  if (name === 'DealCreated') {
    const [token, amount, circuitId, container] = decodeTuple(['address', 'uint256', 'uint256', 'address'], data) as [string, bigint, bigint, string]
    return { dealId: BigInt(l.topics[1]), funder: topicAddr(l.topics[2]), kol: topicAddr(l.topics[3]), token, amount, circuitId, container }
  }
  if (name === 'PostAccepted') {
    const [postId, holdEnds] = decodeTuple(['uint64', 'uint64'], data) as [bigint, bigint]
    return { dealId: BigInt(l.topics[1]), postId, holdEnds }
  }
  if (name === 'Paid') {
    const [net, fee] = decodeTuple(['uint256', 'uint256'], data) as [bigint, bigint]
    return { dealId: BigInt(l.topics[1]), kol: topicAddr(l.topics[2]), net, fee }
  }
  if (name === 'Refunded') {
    const [amount, reason] = decodeTuple(['uint256', 'uint8'], data) as [bigint, bigint]
    return { dealId: BigInt(l.topics[1]), funder: topicAddr(l.topics[2]), amount, reason }
  }
  if (name === 'ReceiptWritten') {
    const [container, ok] = decodeTuple(['address', 'bool'], data) as [string, boolean]
    return { dealId: BigInt(l.topics[1]), container, ok }
  }
  return {}
}

export async function readReceipt(container: string): Promise<string | null> {
  if (demo.isDemo()) return demo.demoReceipt(container)
  try {
    const raw = await call(cfg.registry, encodeFun(REG_READ, ['address', 'string'], [container, '/receipt.json']))
    const bytes = decodeReturn('bytes', raw) as string
    if (!bytes || bytes === '0x') return null
    const arr = new Uint8Array((bytes.length - 2) / 2)
    for (let i = 0; i < arr.length; i++) arr[i] = parseInt(bytes.slice(2 + i * 2, 4 + i * 2), 16)
    return new TextDecoder().decode(arr)
  } catch { return null }
}

export async function chainTime() {
  if (demo.isDemo()) return demo.demoChainTime()
  const b = await rpc(rpcUrl, 'eth_getBlockByNumber', ['latest', false])
  return BigInt(b.timestamp)
}

export async function tokenBalance(token: string, owner: string) {
  if (demo.isDemo()) return demo.demoBalance(token, owner)
  return decodeReturn('uint256', await call(token, encodeFun(ERC20.balanceOf, ['address'], [owner]))) as bigint
}
export async function tokenAllowance(token: string, owner: string, spender: string) {
  if (demo.isDemo()) return demo.demoAllowance()
  return decodeReturn('uint256', await call(token, encodeFun(ERC20.allowance, ['address', 'address'], [owner, spender]))) as bigint
}

export async function connectWallet() {
  if (demo.isDemo()) return demo.demoWallet(demo.DEMO_PROJECT)
  const w = await connectInjected(cfg.chainId, cfg.rpc, 'X Layer')
  return w
}

function termsTuple(t: Terms): unknown[] {
  return [t.kol, t.token, t.amount, t.notBefore, t.postBy, t.holdSecs, t.handle, t.link, t.tag, t.text]
}

export async function approveToken(w: Wallet, token: string, amount: bigint) {
  if (demo.isDemo()) return w.send({ to: token, data: '0x' })
  return w.send({ to: token, data: encodeFun(ERC20.approve, ['address', 'uint256'], [cfg.escrow, amount]) })
}
export async function createDealTx(w: Wallet, t: Terms, fee: bigint) {
  if (demo.isDemo()) return demo.demoCreate(w, t)
  return w.send({ to: cfg.escrow, data: encodeFun(sel.createDeal, [{ tuple: TERMS_TYPES }], [termsTuple(t)]), value: fee })
}
export async function submitPostTx(w: Wallet, dealId: number, postId: string | bigint, checkedAt: string | bigint, signature: string) {
  if (demo.isDemo()) return demo.demoSubmit(dealId, postId)
  return w.send({ to: cfg.escrow, data: encodeFun(sel.submitPost, ['uint256', 'uint64', 'uint64', 'bytes'], [BigInt(dealId), BigInt(postId), BigInt(checkedAt), signature]) })
}
export async function claimTx(w: Wallet, dealId: number, checkedAt: string | bigint, signature: string) {
  if (demo.isDemo()) return demo.demoClaim(dealId)
  return w.send({ to: cfg.escrow, data: encodeFun(sel.claim, ['uint256', 'uint64', 'bytes'], [BigInt(dealId), BigInt(checkedAt), signature]) })
}
export async function refundOnFailTx(w: Wallet, dealId: number, checkedAt: string | bigint, signature: string) {
  if (demo.isDemo()) return demo.demoRefundOnFail(dealId)
  return w.send({ to: cfg.escrow, data: encodeFun(sel.refundOnFail, ['uint256', 'uint64', 'bytes'], [BigInt(dealId), BigInt(checkedAt), signature]) })
}
export async function refundTimeoutTx(w: Wallet, dealId: number) {
  if (demo.isDemo()) return demo.demoRefundTimeout(dealId)
  return w.send({ to: cfg.escrow, data: encodeFun(sel.refundTimeout, ['uint256'], [BigInt(dealId)]) })
}

export function createdDealId(rec: Receipt): number {
  if (demo.isDemo()) return demo.demoCreatedId(rec)
  const ev = rec.logs.find((l) => l.topics[0]?.toLowerCase() === evTopic.DealCreated && l.address.toLowerCase() === cfg.escrow.toLowerCase())
  if (!ev) throw new Error('The deal was created but its id could not be read from the receipt.')
  return Number(BigInt(ev.topics[1]))
}

export type Proof = { dealId: string; postId?: string; verdict: 'post-ok' | 'hold-ok' | 'fail'; checkedAt: string; signature: string }
export function parseProof(raw: string, dealId: number): Proof {
  let p: Proof
  try { p = JSON.parse(raw.trim()) } catch { throw new Error('Paste the whole proof, starting with { and ending with }.') }
  if (String(p.dealId) !== String(dealId)) throw new Error(`This proof is for deal ${p.dealId}, not deal ${dealId}.`)
  if (!/^0x[0-9a-fA-F]{130}$/.test(p.signature ?? '')) throw new Error('The proof has no valid signature.')
  return p
}

export async function fetchProof(dealId: number, kind: 'post' | 'hold' | 'check', post?: string) {
  if (demo.isDemo()) return demo.demoFetchProof(dealId, kind, post)
  const u = new URL('/attest', cfg.verifierUrl)
  u.searchParams.set('deal', String(dealId)); u.searchParams.set('kind', kind)
  if (post) u.searchParams.set('post', post)
  const res = await fetch(u, { signal: AbortSignal.timeout(20000) })
  const body = await res.json()
  if (!res.ok) throw new Error(body.error || 'Verifier error')
  return body as { verdict: string; signature?: string; checkedAt: number; postId?: string; reasons?: string[]; dealId: number }
}
export const verifierPage = (dealId: number, kind: string, post?: string) => {
  const u = new URL('/attest', cfg.verifierUrl)
  u.searchParams.set('deal', String(dealId)); u.searchParams.set('kind', kind); u.searchParams.set('format', 'html')
  if (post) u.searchParams.set('post', post)
  return u.toString()
}

const errName = Object.fromEntries(Object.entries(errSel).map(([k, v]) => [v, k]))
export function revertReason(e: any): string {
  const data: string | undefined = e?.data ?? e?.info?.error?.data ?? e?.error?.data ?? e?.error?.error?.data
  const hex = typeof data === 'string' && data.startsWith('0x') ? data.slice(0, 10).toLowerCase() : ''
  if (hex && errName[hex]) {
    const name = errName[hex]
    if (name === 'FeeTooLow' && data && data.length >= 138) {
      const sent = BigInt('0x' + data.slice(10, 74)), need = BigInt('0x' + data.slice(74, 138))
      return `Fee too low (sent ${formatEther(sent)} OKB, need ${formatEther(need)} OKB)`
    }
    return name.replace(/([a-z])([A-Z])/g, '$1 $2')
  }
  if (e?.code === 'ACTION_REJECTED' || e?.code === 4001 || /user rejected/i.test(e?.message || '')) return 'You rejected the request in your wallet.'
  if (e instanceof RpcError) return e.message
  return e?.shortMessage || e?.message || String(e)
}
