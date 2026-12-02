import type { ButtonHTMLAttributes, ReactElement } from 'react'
import { cloneElement, isValidElement } from 'react'
import { cn } from '@/lib/utils'

const variants: Record<string, string> = {
  default: 'bg-primary text-primary-foreground hover:bg-[oklch(0.32_0.008_260)] active:bg-[oklch(0.16_0.006_260)]',
  brass: 'bg-brass text-[oklch(0.2_0.02_70)] hover:bg-[oklch(0.68_0.12_76)] active:bg-[oklch(0.62_0.12_74)]',
  outline: 'border-input bg-card hover:bg-muted active:bg-secondary hover:text-foreground',
  secondary: 'bg-secondary text-secondary-foreground hover:bg-muted active:bg-secondary',
  ghost: 'hover:bg-muted hover:text-foreground active:bg-secondary',
  destructive: 'bg-destructive/10 text-destructive hover:bg-destructive/20 active:bg-destructive/25',
  link: 'text-primary underline-offset-4 hover:underline',
}
const sizes: Record<string, string> = {
  default: 'h-9 gap-1.5 px-3.5',
  sm: 'h-8 gap-1 px-2.5 text-[0.8rem]',
  lg: 'h-11 gap-2 px-5 text-[0.95rem]',
}

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof variants
  size?: keyof typeof sizes
  asChild?: boolean
}

export function Button({ className, variant = 'default', size = 'default', asChild, children, ...props }: Props) {
  const cls = cn(
    'inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md border border-transparent text-sm font-medium whitespace-nowrap transition-[background-color,border-color,color] duration-100 outline-none select-none focus-visible:border-ring disabled:pointer-events-none disabled:opacity-50',
    variants[variant], sizes[size], className,
  )
  if (asChild && isValidElement(children)) {
    const child = children as ReactElement<{ className?: string }>
    return cloneElement(child, { className: cn(cls, child.props.className) })
  }
  return <button data-slot="button" className={cls} {...props}>{children}</button>
}
