import { cn } from '@/lib/utils'

/** Flat radio group with a clear selected fill and a pressed state. Replaces the Radix toggle group. */
export function Choice({ value, onChange, options, label }: {
  value: string
  onChange: (v: string) => void
  options: { value: string; label: string }[]
  label: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex w-fit overflow-hidden rounded-md border border-input">
      {options.map((o) => {
        const on = o.value === value
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.value)}
            className={cn(
              'h-9 cursor-pointer border-r border-input px-3 text-sm last:border-r-0',
              on ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground hover:bg-muted active:bg-secondary',
            )}>
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
