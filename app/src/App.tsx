import { Suspense, lazy } from 'react'
import { Button } from '@/components/ui/button'
import { cfg, isDemo, resetDemo } from '@/lib/chain'
import { short } from '@/lib/time'
import { WalletProvider, useHashRoute, useWallet } from '@/lib/wallet'
import { cn } from '@/lib/utils'

const Deals = lazy(() => import('@/pages/Deals'))
const NewDeal = lazy(() => import('@/pages/NewDeal'))
const DealPage = lazy(() => import('@/pages/DealPage'))
const Creator = lazy(() => import('@/pages/Creator'))

function DemoBanner() {
  const w = useWallet()
  return (
    <div className="border-b border-brass/40 bg-brass-wash">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-6 py-2.5 text-sm text-brass-ink">
        <p className="min-w-0 flex-1">
          <strong className="font-semibold">Demo — no real funds.</strong> You can click through a full deal here. Nothing is sent to X Layer. Mainnet launch is pending.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs">Viewing as</span>
          <button type="button" onClick={() => w.setRole?.('project')}
            className={`h-8 cursor-pointer rounded-md border px-2.5 ${w.role === 'project' ? 'border-foreground bg-primary text-primary-foreground' : 'border-input bg-card hover:bg-muted active:bg-secondary'}`}>Project</button>
          <button type="button" onClick={() => w.setRole?.('creator')}
            className={`h-8 cursor-pointer rounded-md border px-2.5 ${w.role === 'creator' ? 'border-foreground bg-primary text-primary-foreground' : 'border-input bg-card hover:bg-muted active:bg-secondary'}`}>Creator</button>
          <button type="button" onClick={() => { resetDemo(); location.hash = '#/' }}
            className="h-8 cursor-pointer rounded-md border border-input bg-card px-2.5 hover:bg-muted active:bg-secondary">Reset demo</button>
        </div>
      </div>
    </div>
  )
}

const NAV = [['#/', 'Deals'], ['#/new', 'New deal'], ['#/creator', 'For creators']] as const

function Header({ route }: { route: string }) {
  const w = useWallet()
  const active = (h: string) => (h === '#/' ? route === '/' || route.startsWith('/d/') : route.startsWith(h.slice(1)))
  return (
    <header className="border-b border-border bg-card">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-8 px-6">
        <a href="#/" className="flex items-center gap-2.5 text-[1.05rem] font-semibold tracking-[-0.01em]">
          <span aria-hidden className="size-3.5 rounded-full border-[3px] border-foreground bg-brass" />
          Nailpost
        </a>
        <nav aria-label="Main" className="flex gap-1">
          {NAV.map(([h, label]) => (
            <a key={h} href={h} aria-current={active(h) ? 'page' : undefined}
              className={cn('relative rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground active:bg-secondary',
                active(h) && 'font-medium text-foreground after:absolute after:inset-x-3 after:-bottom-[13px] after:h-[2px] after:bg-foreground')}>
              {label}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-4">
          <span className="hidden text-sm text-muted-foreground sm:inline">{cfg.network}</span>
          {isDemo()
            ? <span className="num flex h-9 items-center gap-2 rounded-md border border-input px-3 text-[0.82rem]"><span className="size-2 rounded-full bg-brass" aria-hidden />{w.role === 'creator' ? 'Creator' : 'Project'} {w.address ? short(w.address) : ''}</span>
            : w.address
            ? <span className="num flex h-9 items-center gap-2 rounded-md border border-input px-3 text-[0.82rem]"><span className="size-2 rounded-full bg-ok" aria-hidden />{short(w.address)}</span>
            : <Button onClick={w.connect} disabled={w.busy}>{w.busy ? 'Connecting…' : 'Connect wallet'}</Button>}
        </div>
      </div>
      {w.error && <p role="alert" className="mx-auto max-w-6xl px-6 pb-3 text-sm text-destructive">{w.error}</p>}
    </header>
  )
}

function Routes({ route }: { route: string }) {
  const m = route.match(/^\/d\/(\d+)/)
  const page = m ? <DealPage id={Number(m[1])} /> : route.startsWith('/new') ? <NewDeal /> : route.startsWith('/creator') ? <Creator /> : <Deals />
  return (
    <main key={m ? 'deal' + m[1] : route} className="page-enter mx-auto max-w-6xl px-6 py-10">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>{page}</Suspense>
    </main>
  )
}

export default function App() {
  const route = useHashRoute()
  return (
    <WalletProvider>
      <Header route={route} />
      {isDemo() && <DemoBanner />}
      <Routes route={route} />
      <footer className="mx-auto max-w-6xl border-t border-border px-6 py-6 text-xs text-muted-foreground">
        {isDemo()
          ? 'This is a walkthrough with simulated data. No transaction is sent and no funds move. Mainnet launch is pending.'
          : "Funds sit in each deal's own TapeOut container on X Layer. This page reads the chain directly; nothing is stored on a server."}
      </footer>
    </WalletProvider>
  )
}
