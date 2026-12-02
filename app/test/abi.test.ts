// Checks the hand-rolled ABI codec against ethers (from scripts/node_modules) and the compiled contract ABI.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { encodeFun, decodeReturn, DEAL_TYPES, TERMS_TYPES, parseUnits, formatUnits } from '../src/lib/abi.ts'
import { FN } from '../src/lib/sel.ts'

const require = createRequire(import.meta.url)
const { Interface, AbiCoder } = require('../../scripts/node_modules/ethers') as typeof import('ethers')
const art = JSON.parse(readFileSync(new URL('../../contracts/out/DealEscrow.sol/DealEscrow.json', import.meta.url), 'utf8'))
const iface = new Interface(art.abi)

const terms = [
  '0x0000000000000000000000000000000000000000', '0x74b7f16337b8972027f6196a17a631ac6de26d22', parseUnits('100', 6),
  1775000000n, 1775604800n, 'nitesh_on_chain', 'web3.okx.com/xlayer', '#TapeOut', 'Developer Leaderboard',
  [1777592800n, 1780184800n, 1782776800n], [5000, 3000, 2000],
]

test('selectors match the compiled ABI', () => {
  for (const [name, sel] of Object.entries(FN)) assert.equal(iface.getFunction(name)!.selector, sel, name)
})

test('encodes createDeal with dynamic tranche arrays the same way ethers does', () => {
  const ours = encodeFun(FN.createDeal, [{ tuple: TERMS_TYPES }, 'uint256'], [terms, 7n])
  assert.equal(ours.toLowerCase(), iface.encodeFunctionData('createDeal', [terms, 7n]).toLowerCase())
  const one = [...terms.slice(0, 9), [], []]
  assert.equal(encodeFun(FN.createDeal, [{ tuple: TERMS_TYPES }, 'uint256'], [one, 0n]).toLowerCase(), iface.encodeFunctionData('createDeal', [one, 0n]).toLowerCase())
})

test('encodes the other write calls the same way ethers does', () => {
  const sig = '0x' + 'ab'.repeat(65)
  const cases: [keyof typeof FN, string[], unknown[]][] = [
    ['claimSlot', ['uint256', 'string'], [6n, 'demo_creator']],
    ['revokeClaim', ['uint256'], [5n]],
    ['reopenLapsed', ['uint256'], [5n]],
    ['submitPost', ['uint256', 'uint64', 'uint64', 'bytes'], [1n, 2120843420050809214n, 1796248904n, sig]],
    ['claimTranche', ['uint256', 'uint8', 'uint64', 'bytes'], [4n, 1n, 1796248987n, sig]],
    ['refundOnFail', ['uint256', 'uint64', 'bytes'], [2n, 1796248987n, sig]],
    ['refundTimeout', ['uint256'], [2n]],
    ['getDeal', ['uint256'], [1n]],
  ]
  for (const [fn, types, vals] of cases) {
    const f = iface.getFunction(fn)!
    assert.equal(f.inputs.length, types.length, fn)
    assert.equal(encodeFun(FN[fn], types, vals).toLowerCase(), iface.encodeFunctionData(fn, vals).toLowerCase(), fn)
  }
})

test('decodes a getDeal result encoded by ethers', () => {
  const deal = ['0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc', '0xa3f914b26759546698f78e248072908ad5a9e609', 2n, 2n, parseUnits('48.75', 6),
    92600000000000000n, 1775000000n, 1775100000n, 1775050000n, 2120843420050809214n, 1, true, 2, terms]
  const raw = AbiCoder.defaultAbiCoder().encode([iface.getFunction('getDeal')!.outputs[0]], [deal])
  const d = decodeReturn({ tuple: DEAL_TYPES }, raw) as unknown[]
  assert.equal(d[0], '0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc')
  assert.deepEqual(d.slice(2, 13), [2n, 2n, 48750000n, 92600000000000000n, 1775000000n, 1775100000n, 1775050000n, 2120843420050809214n, 1n, true, 2n])
  const t = d[13] as unknown[]
  assert.equal(t[5], 'nitesh_on_chain')
  assert.equal(t[8], 'Developer Leaderboard')
  assert.deepEqual(t[9], [1777592800n, 1780184800n, 1782776800n])
  assert.deepEqual(t[10], [5000n, 3000n, 2000n])
})

test('parseUnits / formatUnits', () => {
  assert.equal(parseUnits('500', 6), 500000000n)
  assert.equal(parseUnits('0.0926', 18), 92600000000000000n)
  assert.equal(formatUnits(92600000000000000n, 18), '0.0926')
  assert.equal(formatUnits(487500000n, 6), '487.5')
})
