/** JSON-RPC and EIP-1193 helpers. Reads go to a public URL; writes go through the injected wallet. */
export type Hex = `0x${string}`
export type Log = { address: Hex; topics: Hex[]; data: Hex; blockNumber: Hex; transactionHash: Hex }
export type Receipt = { status: Hex; transactionHash: Hex; logs: Log[]; blockNumber: Hex; gasUsed: Hex }

export class RpcError extends Error {
  data?: string
  code?: number | string
  constructor(message: string, extra?: { data?: string; code?: number | string }) {
    super(message)
    this.data = extra?.data
    this.code = extra?.code
  }
}

export async function rpc(url: string, method: string, params: unknown[] = []): Promise<any> {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })
  const j = await res.json()
  if (j.error) throw new RpcError(j.error.message || 'RPC error', { data: j.error.data, code: j.error.code })
  return j.result
}

export const hexNum = (n: bigint | number) => ('0x' + BigInt(n).toString(16)) as Hex
export const fromHex = (h: string) => BigInt(h)

declare global { interface Window { okxwallet?: Eip1193; ethereum?: Eip1193 } }
export type Eip1193 = { request: (a: { method: string; params?: any[] }) => Promise<any>; on?: Function; removeListener?: Function }

export const injected = (): Eip1193 | undefined => (typeof window === 'undefined' ? undefined : window.okxwallet ?? window.ethereum)

export type Wallet = {
  address: string
  request: Eip1193['request']
  send: (tx: { to: string; data: string; value?: bigint }) => Promise<Receipt>
}

export async function waitReceipt(url: string, hash: string, tries = 80): Promise<Receipt> {
  for (let i = 0; i < tries; i++) {
    const r = await rpc(url, 'eth_getTransactionReceipt', [hash])
    if (r) return r as Receipt
    await new Promise((ok) => setTimeout(ok, 400))
  }
  throw new Error('The transaction was sent but not confirmed. Check your wallet and refresh.')
}

export async function connectInjected(chainId: number, rpcUrl: string, chainName = 'X Layer'): Promise<Wallet> {
  const eth = injected()
  if (!eth) throw new Error('No wallet found. Install OKX Wallet or open this page in a wallet browser.')
  const accounts: string[] = await eth.request({ method: 'eth_requestAccounts' })
  const address = accounts[0]
  if (!address) throw new Error('The wallet did not return an account.')
  const hex = hexNum(chainId)
  const current = await eth.request({ method: 'eth_chainId' })
  if (current !== hex && current !== hex.toLowerCase()) {
    try { await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hex }] }) }
    catch {
      await eth.request({ method: 'wallet_addEthereumChain', params: [{ chainId: hex, chainName, nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: [rpcUrl], blockExplorerUrls: ['https://www.oklink.com/xlayer'] }] })
    }
  }
  return {
    address,
    request: (a) => eth.request(a),
    async send(tx) {
      const hash: string = await eth.request({ method: 'eth_sendTransaction', params: [{ from: address, to: tx.to, data: tx.data, value: tx.value != null ? hexNum(tx.value) : undefined }] })
      const rec = await waitReceipt(rpcUrl, hash)
      if (rec.status === '0x0') throw new Error('The transaction reverted.')
      return rec
    },
  }
}
