import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Signer } from 'ethers'
import { connectWallet, injected, revertReason } from './chain'

type W = { address?: string; signer?: Signer; connect: () => Promise<void>; error?: string; busy: boolean }
const Ctx = createContext<W>({ connect: async () => {}, busy: false })
export const useWallet = () => useContext(Ctx)

export function WalletProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ address?: string; signer?: Signer; error?: string }>({})
  const [busy, setBusy] = useState(false)
  const connect = useCallback(async () => {
    setBusy(true)
    try { const r = await connectWallet(); setState({ address: r.address, signer: r.signer }) }
    catch (e) { setState({ error: revertReason(e) }) }
    finally { setBusy(false) }
  }, [])
  useEffect(() => {
    const eth = injected() as any
    if (!eth?.on) return
    const onAcc = () => { void connect() }
    eth.on('accountsChanged', onAcc)
    eth.request({ method: 'eth_accounts' }).then((a: string[]) => { if (a?.length) void connect() }).catch(() => {})
    return () => eth.removeListener?.('accountsChanged', onAcc)
  }, [connect])
  return <Ctx.Provider value={{ ...state, connect, busy }}>{children}</Ctx.Provider>
}

export function useHashRoute() {
  const [hash, setHash] = useState(() => location.hash || '#/')
  useEffect(() => { const f = () => { setHash(location.hash || '#/'); window.scrollTo(0, 0) }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  return hash.slice(1)
}
