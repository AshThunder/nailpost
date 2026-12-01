import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Notice, Section } from '@/components/bits'
import { listDeals, revertReason, type Deal } from '@/lib/chain'
import { useWallet } from '@/lib/wallet'
import { DealTable } from './Deals'

export default function Creator() {
  const w = useWallet()
  const [deals, setDeals] = useState<Deal[] | null>(null)
  const [err, setErr] = useState<string>()
  useEffect(() => { listDeals().then(setDeals).catch((e) => setErr(revertReason(e))) }, [])
  const mine = (deals ?? []).filter((d) => w.address && d.terms.kol.toLowerCase() === w.address.toLowerCase())
  const todo = mine.filter((d) => d.status === 'Funded' || d.status === 'Live')
  return (
    <div className="grid gap-8">
      <div>
        <h1 className="text-[2rem] leading-tight font-semibold tracking-[-0.02em]">Your paid posts</h1>
        <p className="mt-3 max-w-[60ch] text-muted-foreground">
          Deals that name your wallet. Post on X, paste the link into the deal, keep it up through the hold window, then claim. The fee is already locked; nobody can pull it while you keep to the terms.
        </p>
      </div>
      <ol className="grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-3">
        {[['1', 'Post', 'Publish the post from the handle on the deal, with the link, mention and text it asks for.'],
          ['2', 'Submit', 'Paste the post link into the deal. The verifier checks it and gives you a signed proof to send.'],
          ['3', 'Claim', 'When the hold window ends and the post is still up, claim. The fee goes straight to your wallet.']].map(([n, h, p]) => (
          <li key={n} className="bg-card p-5">
            <p className="num text-sm text-brass-ink">{n}</p><p className="mt-1 font-semibold">{h}</p><p className="mt-1.5 text-sm text-muted-foreground">{p}</p>
          </li>
        ))}
      </ol>
      {!w.address ? (
        <Section title="Connect to see your deals"><div className="flex items-center justify-between gap-4"><p className="text-sm text-muted-foreground">Use the wallet the project named in the deal.</p><Button onClick={w.connect}>Connect wallet</Button></div></Section>
      ) : (
        <Section title="Deals for you" aside={`${todo.length} need action`}>
          {err ? <Notice tone="bad">{err}</Notice> : deals === null ? <p className="text-sm text-muted-foreground">Reading…</p> : <DealTable deals={mine} empty="No deal names this wallet yet." />}
        </Section>
      )}
    </div>
  )
}
