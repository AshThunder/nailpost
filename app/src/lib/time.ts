export const fmtDate = (s: bigint | number) => new Date(Number(s) * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
export const fmtDateTime = (s: bigint | number) => new Date(Number(s) * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
export function fmtSpan(secs: number) {
  const s = Math.abs(Math.round(secs))
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min`
  if (s < 86400 * 2) return `${Math.round(s / 3600)}h`
  return `${Math.round(s / 86400)} days`
}
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`
