import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { encodeFun, decodeReturn, DEAL_TYPES, TERMS_TYPES, parseUnits, formatUnits } from '../src/lib/abi.ts'

const fix = JSON.parse(readFileSync('/tmp/abi-fix.json', 'utf8'))

test('encodes createDeal the same way ethers does', () => {
  const terms = {
    kol: '0x90F79bf6EB2c4f870365E785982E1f101E93b906',
    token: '0x74b7F16337b8972027F6196A17a631aC6dE26d22',
    amount: parseUnits('500', 6),
    notBefore: 1775000000n,
    postBy: 1775260000n,
    holdSecs: 86400,
    handle: 'tapeoutcf',
    link: 'web3.okx.com/zh-hans/xlayer/hackathon-voting',
    tag: '#TapeOut',
    text: 'Developer Leaderboard',
  }
  const data = encodeFun('0x795d7193', [{ tuple: TERMS_TYPES }], [[
    terms.kol, terms.token, terms.amount, terms.notBefore, terms.postBy, terms.holdSecs,
    terms.handle, terms.link, terms.tag, terms.text,
  ]])
  assert.equal(data.toLowerCase(), fix.createData.toLowerCase())
})

test('encodes the other write and ERC-20 calls', () => {
  assert.equal(encodeFun('0x930b2bbb', ['uint256', 'uint64', 'uint64', 'bytes'], [1n, 2120843420050809214n, 1796248904n, '0x' + 'ab'.repeat(65)]).toLowerCase(), fix.submit.toLowerCase())
  assert.equal(encodeFun('0xa9e137f6', ['uint256', 'uint64', 'bytes'], [1n, 1796248987n, '0x' + 'cd'.repeat(65)]).toLowerCase(), fix.claim.toLowerCase())
  assert.equal(encodeFun('0xda29af33', ['uint256'], [2n]).toLowerCase(), fix.refundTimeout.toLowerCase())
  assert.equal(encodeFun('0x095ea7b3', ['address', 'uint256'], ['0x1613beB3B2C4f22Ee086B2b38C1476A3cE7f78E8', parseUnits('500', 6)]).toLowerCase(), fix.approve.toLowerCase())
  assert.equal(encodeFun('0x82fd5bac', ['uint256'], [1n]).toLowerCase(), fix.getDealData.toLowerCase())
})

test('decodes a real getDeal result from the fork', () => {
  const raw = readFileSync('/tmp/getdeal.hex', 'utf8').trim()
  const d = decodeReturn({ tuple: DEAL_TYPES }, raw) as unknown[]
  assert.equal(d[0], '0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc')
  assert.equal(d[1], '0xa3f914b26759546698f78e248072908ad5a9e609')
  assert.equal(d[2], 2n)
  assert.equal(d[6], 3n) // Paid
  const t = d[7] as unknown[]
  assert.equal(t[6], 'tapeoutcf')
  assert.equal(t[7], 'web3.okx.com/zh-hans/xlayer/hackathon-voting')
  assert.equal(t[8], '#TapeOut')
  assert.equal(t[9], 'Developer Leaderboard')
  assert.equal(t[2], 500000000n)
})

test('parseUnits / formatUnits', () => {
  assert.equal(parseUnits('500', 6), 500000000n)
  assert.equal(parseUnits('0.0926', 18), 92600000000000000n)
  assert.equal(formatUnits(92600000000000000n, 18), '0.0926')
  assert.equal(formatUnits(487500000n, 6), '487.5')
})
