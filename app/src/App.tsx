import { Suspense, lazy, useEffect } from 'react'
import { isDemo, resetDemo } from '@/lib/chain'
import { short } from '@/lib/time'
import { WalletProvider, useHashRoute, useWallet } from '@/lib/wallet'
import { Check, Logo, Loading } from '@/components/bits'

const Landing = lazy(() => import('@/pages/Landing'))
const NewCampaign = lazy(() => import('@/pages/NewCampaign'))
const CampaignPage = lazy(() => import('@/pages/CampaignPage'))
const ClaimPage = lazy(() => import('@/pages/ClaimPage'))
const DealPage = lazy(() => import('@/pages/DealPage'))
const ReceiptPage = lazy(() => import('@/pages/ReceiptPage'))
const Deals = lazy(() => import('@/pages/Deals'))
const Inbox = lazy(() => import('@/pages/Inbox'))

function DemoBanner() {
  const w = useWallet()
  const role = (r: 'project' | 'creator', label: string) => (
    <button type="button" className="rb" aria-pressed={w.role === r} onClick={() => w.setRole?.(r)}><Check />{label}</button>
  )
  return (
    <div className="demo">
      <div className="wrap">
        <p><b>Demo: no real funds.</b> Click through a full campaign with simulated data. Nothing is sent to X Layer. Mainnet launch is pending.</p>
        <div className="roles" role="group" aria-label="Demo controls">
          <span>Viewing as</span>{role('project', 'Project')}{role('creator', 'Creator')}
          <button type="button" className="rb" onClick={() => { resetDemo(); location.hash = '#/' }}>Reset demo</button>
        </div>
      </div>
    </div>
  )
}

const NAV = [['#/', 'Home'], ['#/new', 'New campaign'], ['#/deals', 'Deals'], ['#/creator', 'Creator inbox']] as const

function Header({ route }: { route: string }) {
  const w = useWallet()
  const active = (h: string) => h === '#/' ? route === '/' : route.startsWith(h.slice(1)) || (h === '#/deals' && /^\/(d|r|campaign)\//.test(route)) || (h === '#/creator' && route.startsWith('/c/'))
  return (
    <header className="nav field-bg">
      <div className="wrap">
        <a className="logo" translate="no" href="#/"><Logo />Nailpost</a>
        <nav className="links" aria-label="Main">
          {NAV.map(([h, label]) => <a key={h} href={h} aria-current={active(h) ? 'page' : undefined}>{label}</a>)}
        </nav>
        <div className="right">
          {w.address
            ? <span className="who">{isDemo() ? (w.role === 'creator' ? 'Creator ' : 'Project ') : ''}{short(w.address)}</span>
            : <button type="button" className="btn y sm" onClick={w.connect} disabled={w.busy}>{w.busy ? 'Connecting…' : 'Connect wallet'}</button>}
          {route !== '/new' && <a className="btn y" href="#/new">Start a campaign</a>}
        </div>
      </div>
      {w.error && <div className="wrap"><p role="alert" className="alert" style={{ marginBottom: 12 }}>{w.error}</p></div>}
    </header>
  )
}

function Routes({ route }: { route: string }) {
  let m: RegExpMatchArray | null
  const page =
    (m = route.match(/^\/d\/(\d+)/)) ? <DealPage id={Number(m[1])} /> :
    (m = route.match(/^\/r\/(\d+)/)) ? <ReceiptPage id={Number(m[1])} /> :
    (m = route.match(/^\/campaign\/(\d+)/)) ? <CampaignPage id={Number(m[1])} /> :
    (m = route.match(/^\/c\/(\d+)/)) ? <ClaimPage id={Number(m[1])} /> :
    route.startsWith('/new') ? <NewCampaign /> :
    route.startsWith('/deals') ? <Deals /> :
    route.startsWith('/creator') ? <Inbox /> : <Landing />
  return (
    <main id="main" tabIndex={-1} key={route} className="page-enter">
      <Suspense fallback={<Loading />}>{page}</Suspense>
    </main>
  )
}

export default function App() {
  const route = useHashRoute()
  useEffect(() => { document.title = route === '/' ? 'Nailpost: pay creators for posts that stay up' : `Nailpost` }, [route])
  return (
    <WalletProvider>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus() }}>Skip to content</a>
      {isDemo() && <DemoBanner />}
      <Header route={route} />
      <Routes route={route} />
      <footer className="f">
        <div className="wrap">
          <div className="row">
            <p>{isDemo() ? 'This is a demo with simulated data. No transaction is sent and no funds move. Mainnet launch is pending.' : "Funds sit in each deal's own TapeOut container on X Layer. This page reads the chain directly."}</p>
            <p className="mono">nailpost.vercel.app</p>
          </div>
          <div className="giant" aria-hidden="true" data-t="Nailpost"></div>
        </div>
      </footer>
    </WalletProvider>
  )
}
