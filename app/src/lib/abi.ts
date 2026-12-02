/** Minimal ABI encode/decode for the Nailpost escrow. Avoids shipping ethers in the app bundle. */
export type AbiType = 'address' | 'uint256' | 'uint128' | 'uint64' | 'uint32' | 'uint16' | 'uint8' | 'bool' | 'string' | 'bytes' | { tuple: AbiType[] } | { array: AbiType }

// Terms: kol, token, amount, notBefore, postBy, handle, link, tag, text, at[], bps[]
export const TERMS_TYPES: AbiType[] = ['address', 'address', 'uint256', 'uint64', 'uint64', 'string', 'string', 'string', 'string', { array: 'uint64' }, { array: 'uint16' }]
// Deal: funder, container, circuitId, campaignId, released, okbLeft, createdAt, acceptedAt, claimedAt, postId, nextTranche, open, status, terms
export const DEAL_TYPES: AbiType[] = ['address', 'address', 'uint256', 'uint256', 'uint256', 'uint128', 'uint64', 'uint64', 'uint64', 'uint64', 'uint8', 'bool', 'uint8', { tuple: TERMS_TYPES }]

const isDyn = (t: AbiType): boolean => t === 'string' || t === 'bytes' || (typeof t === 'object' && ('array' in t || t.tuple.some(isDyn)))
const word = (n: bigint) => n.toString(16).padStart(64, '0')
const strip = (h: string) => (h.startsWith('0x') || h.startsWith('0X') ? h.slice(2) : h).toLowerCase()
const readWord = (hex: string, byteOff: number) => BigInt('0x' + (hex.slice(byteOff * 2, byteOff * 2 + 64) || '0'))

function encBytes(b: Uint8Array) {
  let data = ''
  for (const x of b) data += x.toString(16).padStart(2, '0')
  return word(BigInt(b.length)) + data + '0'.repeat((64 - (data.length % 64)) % 64)
}

function encStatic(t: AbiType, v: unknown): string {
  if (t === 'address') return strip(String(v)).padStart(64, '0')
  if (t === 'bool') return word(v ? 1n : 0n)
  if (typeof t === 'string' && t.startsWith('uint')) return word(BigInt(v as bigint | number | string))
  throw new Error(`not a static type: ${JSON.stringify(t)}`)
}

function encDynamic(t: AbiType, v: unknown): string {
  if (t === 'string') return encBytes(new TextEncoder().encode(String(v)))
  if (t === 'bytes') {
    const h = strip(String(v))
    const b = new Uint8Array(h.length / 2)
    for (let i = 0; i < b.length; i++) b[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16)
    return encBytes(b)
  }
  if (typeof t === 'object' && 'array' in t) {
    const arr = v as unknown[]
    if (isDyn(t.array)) throw new Error('arrays of dynamic types are not supported')
    return word(BigInt(arr.length)) + arr.map((x) => encStatic(t.array, x)).join('')
  }
  if (typeof t === 'object') return encodeTuple(t.tuple, v as unknown[])
  throw new Error('not a dynamic type')
}

export function encodeTuple(types: AbiType[], values: unknown[]): string {
  const heads: string[] = []
  const tails: string[] = []
  // Head size is 32 bytes per top-level component (all of our static types fit in one word).
  let tailAt = types.length * 32
  for (let i = 0; i < types.length; i++) {
    const t = types[i]
    if (isDyn(t)) {
      heads.push(word(BigInt(tailAt)))
      const enc = encDynamic(t, values[i])
      tails.push(enc)
      tailAt += enc.length / 2
    } else {
      heads.push(encStatic(t, values[i]))
    }
  }
  return heads.join('') + tails.join('')
}

export function encodeFun(selector: string, types: AbiType[], values: unknown[]): string {
  return selector + encodeTuple(types, values)
}

function decBytes(hex: string, abs: number): string {
  const len = Number(readWord(hex, abs))
  return '0x' + hex.slice((abs + 32) * 2, (abs + 32) * 2 + len * 2)
}

function decDynamic(t: AbiType, hex: string, abs: number): unknown {
  if (t === 'bytes') return decBytes(hex, abs)
  if (t === 'string') {
    const b = decBytes(hex, abs)
    const arr = new Uint8Array((b.length - 2) / 2)
    for (let i = 0; i < arr.length; i++) arr[i] = parseInt(b.slice(2 + i * 2, 4 + i * 2), 16)
    return new TextDecoder().decode(arr)
  }
  if (typeof t === 'object' && 'array' in t) {
    const n = Number(readWord(hex, abs))
    return decodeTuple(Array.from({ length: n }, () => t.array), hex, abs + 32)
  }
  if (typeof t === 'object') return decodeTuple(t.tuple, hex, abs)
  throw new Error('not a dynamic type')
}

export function decodeTuple(types: AbiType[], hex: string, base = 0): unknown[] {
  const h = strip(hex)
  const out: unknown[] = []
  let head = base
  for (const t of types) {
    if (isDyn(t)) {
      const rel = Number(readWord(h, head))
      out.push(decDynamic(t, h, base + rel))
    } else if (t === 'address') {
      out.push(('0x' + h.slice(head * 2 + 24, head * 2 + 64)).toLowerCase())
    } else if (t === 'bool') {
      out.push(readWord(h, head) !== 0n)
    } else {
      out.push(readWord(h, head))
    }
    head += 32
  }
  return out
}

/** Decode a single dynamic return value (a struct or `bytes`). */
export function decodeReturn(t: AbiType, hex: string): unknown {
  const h = strip(hex)
  if (!isDyn(t)) return decodeTuple([t], h, 0)[0]
  const rel = Number(readWord(h, 0))
  return decDynamic(t, h, rel)
}

export function parseUnits(v: string, decimals: number): bigint {
  const t = v.trim()
  if (!/^\d+(\.\d+)?$/.test(t)) throw new Error('Enter a positive number.')
  const [w, f = ''] = t.split('.')
  if (f.length > decimals) throw new Error('Too many decimal places.')
  return BigInt(w) * 10n ** BigInt(decimals) + BigInt((f + '0'.repeat(decimals)).slice(0, decimals) || '0')
}

export function formatUnits(v: bigint, decimals: number): string {
  const neg = v < 0n
  const s = (neg ? -v : v).toString().padStart(decimals + 1, '0')
  const frac = s.slice(-decimals).replace(/0+$/, '')
  return `${neg ? '-' : ''}${s.slice(0, -decimals)}${frac ? '.' + frac : ''}`
}

export function formatEther(v: bigint) { return formatUnits(v, 18) }

export const addrEq = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase()
