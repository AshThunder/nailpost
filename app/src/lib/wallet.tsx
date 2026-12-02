import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { connectWallet, injected, isDemo, revertReason, DEMO_CREATOR, DEMO_PROJECT, demoWallet, onDemoChange, type Wallet } from './chain'

type Role = 'project' | 'creator'
type W = { address?: string; wallet?: Wallet; connect: () => Promise<void>; error?: string; busy: boolean; role?: Role; setRole?: (r: Role) => void }
const Ctx = createContext<W>({ connect: async () => {}, busy: false })
export const useWallet = () => useContext(Ctx)

const addr: Record<Role, string> = { project: DEMO_PROJECT, creator: DEMO_CREATOR }

export function WalletProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ address?: string; wallet?: Wallet; error?: string; role?: Role }>({})
  const [busy, setBusy] = useState(false)

  const setRole = useCallback((role: Role) => {
    const w = demoWallet(addr[role])
    setState({ address: w.address, wallet: w, role })
  }, [])

  const connect = useCallback(async () => {
    if (isDemo()) { setRole('project'); return }
    setBusy(true)
    try { const w = await connectWallet(); setState({ address: w.address, wallet: w }) }
    catch (e) { setState({ error: revertReason(e) }) }
    finally { setBusy(false) }
  }, [setRole])

  useEffect(() => {
    if (isDemo()) { setRole('project'); return onDemoChange(() => {}) }
    const eth = injected() as any
    if (!eth?.on) return
    const onAcc = () => { void connect() }
    eth.on('accountsChanged', onAcc)
    eth.request({ method: 'eth_accounts' }).then((a: string[]) => { if (a?.length) void connect() }).catch(() => {})
    return () => eth.removeListener?.('accountsChanged', onAcc)
  }, [connect, setRole])

  return <Ctx.Provider value={{ ...state, connect, busy, setRole }}>{children}</Ctx.Provider>
}

export function useHashRoute() {
  const [hash, setHash] = useState(() => location.hash || '#/')
  useEffect(() => { const f = () => { setHash(location.hash || '#/'); window.scrollTo(0, 0) }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  return hash.slice(1)
}
