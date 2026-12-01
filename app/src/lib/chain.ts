import { BrowserProvider, Contract, JsonRpcProvider, Interface, formatUnits, type Eip1193Provider, type Provider } from 'ethers'
import abi from '@/generated/abi.json'
import deploy from '@/generated/deploy.json'

export const cfg = deploy
export const iface = new Interface(abi)
export const STATUS = ['None', 'Funded', 'Live', 'Paid', 'Refunded'] as const
export type Status = (typeof STATUS)[number]
export const REFUND_REASON: Record<number, string> = { 1: 'Post broke the terms during the hold', 2: 'No accepted post before the deadline', 3: 'Payout not claimed in time' }

export const TOKENS: Record<string, { symbol: string; decimals: number }> = Object.fromEntries(
  Object.entries(cfg.tokens).map(([symbol, addr]) => [String(addr).toLowerCase(), { symbol, decimals: 6 }]),
)
export const tokenInfo = (a: string) => TOKENS[a.toLowerCase()] ?? { symbol: 'token', decimals: 18 }
export const fmtAmount = (token: string, v: bigint) => {
  const t = tokenInfo(token)
  const n = Number(formatUnits(v, t.decimals))
  return `${n.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${t.symbol}`
}

export const ERC20 = ['function approve(address,uint256) returns (bool)', 'function allowance(address,address) view returns (uint256)', 'function balanceOf(address) view returns (uint256)']
export const REGISTRY = ['function read(address,string) view returns (bytes)']

export type Terms = { kol: string; token: string; amount: bigint; notBefore: bigint; postBy: bigint; holdSecs: bigint; handle: string; link: string; tag: string; text: string }
export type Deal = { id: number; funder: string; container: string; circuitId: bigint; createdAt: bigint; holdEnds: bigint; postId: bigint; status: Status; terms: Terms }

declare global { interface Window { okxwallet?: Eip1193Provider; ethereum?: Eip1193Provider } }
export const injected = (): Eip1193Provider | undefined => window.okxwallet ?? window.ethereum

// Reads go straight to the chain: through the wallet when it is on X Layer, otherwise to the public RPC.
let readProvider: Provider = new JsonRpcProvider(cfg.rpc, cfg.chainId, { staticNetwork: true })
export const setReadProvider = (p: Provider) => { readProvider = p }
export const reader = () => readProvider
export const escrow = (runner: Provider | import('ethers').Signer = readProvider) => new Contract(cfg.escrow, abi, runner)

export const circuitName = (id: bigint) => `${id}.2.${cfg.processorNumber}.tape`
export const gatewayUrl = (id: bigint) => `https://${id}-2-${cfg.processorNumber}.tapekit.org`

export function toDeal(id: number, d: any): Deal {
  const t = d.terms
  return {
    id, funder: d.funder, container: d.container, circuitId: d.circuitId, createdAt: d.createdAt, holdEnds: d.holdEnds, postId: d.postId,
    status: STATUS[Number(d.status)],
    terms: { kol: t.kol, token: t.token, amount: t.amount, notBefore: t.notBefore, postBy: t.postBy, holdSecs: t.holdSecs, handle: t.handle, link: t.link, tag: t.tag, text: t.text },
  }
}

export async function readDeal(id: number) { return toDeal(id, await escrow().getDeal(id)) }

export async function listDeals(): Promise<Deal[]> {
  const n = Number(await escrow().dealCount())
  const ids = Array.from({ length: n }, (_, i) => n - i)
  return Promise.all(ids.map(readDeal))
}

export type DealEvent = { name: string; args: Record<string, unknown>; block: number; tx: string; time?: number }
export async function dealEvents(id: number): Promise<DealEvent[]> {
  const p = reader()
  const topic = '0x' + id.toString(16).padStart(64, '0')
  const logs = await p.getLogs({ address: cfg.escrow, topics: [null, topic], fromBlock: cfg.deployBlock, toBlock: 'latest' })
  const out: DealEvent[] = []
  for (const l of logs) {
    const parsed = iface.parseLog(l)
    if (!parsed) continue
    const args: Record<string, unknown> = {}
    parsed.fragment.inputs.forEach((inp, i) => { args[inp.name] = parsed.args[i] })
    const b = await p.getBlock(l.blockNumber)
    out.push({ name: parsed.name, args, block: l.blockNumber, tx: l.transactionHash, time: b?.timestamp })
  }
  return out
}

export async function readReceipt(container: string): Promise<string | null> {
  try {
    const bytes: string = await new Contract(cfg.registry, REGISTRY, reader()).read(container, '/receipt.json')
    if (!bytes || bytes === '0x') return null
    return new TextDecoder().decode(Uint8Array.from((bytes.slice(2).match(/../g) ?? []).map((h) => parseInt(h, 16))))
  } catch { return null }
}

export async function chainTime() { return BigInt((await reader().getBlock('latest'))!.timestamp) }

export async function connectWallet() {
  const eth = injected()
  if (!eth) throw new Error('No wallet found. Install OKX Wallet or open this page in a wallet browser.')
  await eth.request({ method: 'eth_requestAccounts' })
  const hex = '0x' + cfg.chainId.toString(16)
  const current = await eth.request({ method: 'eth_chainId' })
  if (current !== hex) {
    try { await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hex }] }) }
    catch {
      await eth.request({ method: 'wallet_addEthereumChain', params: [{ chainId: hex, chainName: 'X Layer', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: [cfg.rpc], blockExplorerUrls: ['https://www.oklink.com/xlayer'] }] })
    }
  }
  const bp = new BrowserProvider(eth, cfg.chainId)
  setReadProvider(bp)
  const signer = await bp.getSigner()
  return { signer, address: await signer.getAddress() }
}

export type Proof = { dealId: string; postId?: string; verdict: 'post-ok' | 'hold-ok' | 'fail'; checkedAt: string; signature: string }
export function parseProof(raw: string, dealId: number): Proof {
  let p: Proof
  try { p = JSON.parse(raw.trim()) } catch { throw new Error('Paste the whole proof, starting with { and ending with }.') }
  if (String(p.dealId) !== String(dealId)) throw new Error(`This proof is for deal ${p.dealId}, not deal ${dealId}.`)
  if (!/^0x[0-9a-fA-F]{130}$/.test(p.signature ?? '')) throw new Error('The proof has no valid signature.')
  return p
}

/** Ask the verifier for a proof. DeWEB pages usually cannot fetch off-chain, so callers fall back to opening the verifier page. */
export async function fetchProof(dealId: number, kind: 'post' | 'hold' | 'check', post?: string) {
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

export function revertReason(e: any): string {
  const data = e?.data ?? e?.info?.error?.data ?? e?.error?.data
  if (data) { try { const p = iface.parseError(data); if (p) return p.name.replace(/([a-z])([A-Z])/g, '$1 $2') } catch { /* fallthrough */ } }
  if (e?.code === 'ACTION_REJECTED') return 'You rejected the request in your wallet.'
  return e?.shortMessage || e?.message || String(e)
}
