import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Button } from '@/components/ui/button'
import { StatusTag, Notice } from '@/components/bits'
import { fmtAmount, listDeals, revertReason, type Deal } from '@/lib/chain'
import { fmtDate } from '@/lib/time'

export function DealTable({ deals, empty }: { deals: Deal[]; empty: string }) {
  if (!deals.length) return <p className="py-10 text-center text-sm text-muted-foreground">{empty}</p>
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-border text-left text-muted-foreground">
          <th className="py-2.5 pr-4 font-normal">Deal</th><th className="py-2.5 pr-4 font-normal">Creator</th>
          <th className="py-2.5 pr-4 text-right font-normal">Amount</th><th className="py-2.5 pr-4 font-normal">Status</th><th className="py-2.5 font-normal">Next date</th>
        </tr>
      </thead>
      <tbody>
        {deals.map((d) => (
          <motion.tr layout key={d.id} className="group cursor-pointer border-b border-border last:border-b-0 hover:bg-muted active:bg-secondary"
            onClick={() => { location.hash = `#/d/${d.id}` }}>
            <td className="py-3 pr-4"><a href={`#/d/${d.id}`} className="num font-medium group-hover:underline">#{d.id}</a></td>
            <td className="py-3 pr-4">@{d.terms.handle}</td>
            <td className="num py-3 pr-4 text-right">{fmtAmount(d.terms.token, d.terms.amount)}</td>
            <td className="py-3 pr-4"><StatusTag status={d.status} /></td>
            <td className="num py-3 text-muted-foreground">
              {d.status === 'Funded' ? `post by ${fmtDate(d.terms.postBy)}` : d.status === 'Live' ? `hold ends ${fmtDate(d.holdEnds)}` : 'settled'}
            </td>
          </motion.tr>
        ))}
      </tbody>
    </table>
  )
}

const FILTERS = { all: () => true, open: (d: Deal) => d.status === 'Funded' || d.status === 'Live', settled: (d: Deal) => d.status === 'Paid' || d.status === 'Refunded' }

export default function Deals() {
  const [deals, setDeals] = useState<Deal[] | null>(null)
  const [err, setErr] = useState<string>()
  const [filter, setFilter] = useState<keyof typeof FILTERS>('all')
  useEffect(() => { listDeals().then(setDeals).catch((e) => setErr(revertReason(e))) }, [])
  const shown = (deals ?? []).filter(FILTERS[filter])
  return (
    <div className="grid gap-10">
      <div className="grid items-end gap-6 md:grid-cols-[1fr_auto]">
        <div>
          <h1 className="text-[2rem] leading-tight font-semibold tracking-[-0.02em]">Pay for the post only if it stays up.</h1>
          <p className="mt-3 max-w-[60ch] text-muted-foreground">
            A project locks the fee in the deal's own container. The creator posts, a verifier checks X from two sources, and the money moves when the hold window ends. If the post never comes or comes down, it goes back.
          </p>
        </div>
        <Button size="lg" asChild><a href="#/new">New deal</a></Button>
      </div>

      <section>
        <div className="mb-3 flex items-center justify-between gap-4">
          <h2 className="font-semibold">Deals on this escrow</h2>
          <ToggleGroup type="single" variant="outline" size="sm" spacing={0} value={filter} onValueChange={(v) => v && setFilter(v as keyof typeof FILTERS)} aria-label="Filter deals">
            <ToggleGroupItem value="all">All</ToggleGroupItem>
            <ToggleGroupItem value="open">Open</ToggleGroupItem>
            <ToggleGroupItem value="settled">Settled</ToggleGroupItem>
          </ToggleGroup>
        </div>
        <div className="rounded-lg border border-border bg-card px-5">
          {err ? <div className="py-4"><Notice tone="bad">Could not read the chain: {err}</Notice></div>
            : deals === null ? <p className="py-10 text-center text-sm text-muted-foreground">Reading deals from X Layer…</p>
            : <DealTable deals={shown} empty={filter === 'all' ? 'No deals yet. Create the first one.' : 'Nothing here.'} />}
        </div>
      </section>
    </div>
  )
}
