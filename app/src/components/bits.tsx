import { motion } from 'motion/react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { Status } from '@/lib/chain'

/** The nail head: one dot that carries a deal's state everywhere it appears. */
export function Nail({ status, className }: { status: Status | 'Pending'; className?: string }) {
  const tone = {
    None: 'bg-muted border-input', Pending: 'bg-card border-input', Funded: 'bg-card border-brass-ink',
    Live: 'bg-brass border-brass-ink', Paid: 'bg-ok border-ok', Refunded: 'bg-muted-foreground border-muted-foreground',
  }[status]
  return <span aria-hidden className={cn('inline-block size-2.5 shrink-0 rounded-full border-2', tone, className)} />
}

const LABEL: Record<Status, string> = { None: 'Unknown', Funded: 'Waiting for post', Live: 'Holding', Paid: 'Paid', Refunded: 'Refunded' }
export function StatusTag({ status }: { status: Status }) {
  return (
    <motion.span layout="position" className="inline-flex items-center gap-2 text-sm font-medium">
      <Nail status={status} />
      <motion.span key={status} initial={{ opacity: 0, y: 3 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
        {LABEL[status]}
      </motion.span>
    </motion.span>
  )
}

export function Row({ k, children, mono }: { k: string; children: ReactNode; mono?: boolean }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] gap-4 border-t border-border py-2.5 text-sm first:border-t-0">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className={cn('min-w-0 break-words', mono && 'num text-[0.82rem]')}>{children}</dd>
    </div>
  )
}

export function Section({ title, aside, children, className }: { title: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-lg border border-border bg-card', className)}>
      <header className="flex items-baseline justify-between gap-4 border-b border-border px-5 py-3">
        <h2 className="text-[0.95rem] font-semibold">{title}</h2>
        {aside && <div className="text-sm text-muted-foreground">{aside}</div>}
      </header>
      <div className="px-5 py-4">{children}</div>
    </section>
  )
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'bad' | 'ok'; children: ReactNode }) {
  const t = { info: 'border-brass/60 bg-brass-wash text-brass-ink', bad: 'border-destructive/40 bg-bad-wash text-destructive', ok: 'border-ok/40 bg-ok-wash text-ok' }[tone]
  return (
    <motion.div role={tone === 'bad' ? 'alert' : 'status'} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.16 }}
      className={cn('rounded-md border px-3.5 py-2.5 text-sm', t)}>
      {children}
    </motion.div>
  )
}
