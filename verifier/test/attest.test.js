import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Wallet, verifyTypedData } from 'ethers';
import { attest } from '../src/attest.js';
import { DOMAIN } from '../src/chain.js';
import { makeServer } from '../src/server.js';

const ESCROW = '0x1613beB3B2C4f22Ee086B2b38C1476A3cE7f78E8';
const POST_ID = '2127681003841810652'; // 2026-12-01
const ZERO = '0x' + '0'.repeat(40);
const KOL = '0x90F79bf6EB2c4f870365E785982E1f101E93b906';
const signer = Wallet.createRandom();
const ATTEST = { Attestation: [{ name: 'dealId', type: 'uint256' }, { name: 'postId', type: 'uint64' }, { name: 'verdict', type: 'uint8' }, { name: 'checkedAt', type: 'uint64' }] };
const TRANCHE = { Tranche: [{ name: 'dealId', type: 'uint256' }, { name: 'postId', type: 'uint64' }, { name: 'index', type: 'uint8' }, { name: 'checkedAt', type: 'uint64' }] };
const domain = { ...DOMAIN, chainId: 196n, verifyingContract: ESCROW };

function rawDeal(over = {}) {
  const t = { kol: KOL, token: ZERO, amount: 500000000n, notBefore: 1700000000n, postBy: 1800000000n, handle: 'devbrief', link: 'web3.okx.com/xlayer', tag: '#TapeOut', text: '', at: [1810000000n, 1820000000n, 1830000000n], bps: [5000n, 3000n, 2000n], ...(over.terms || {}) };
  return { funder: ZERO, container: ZERO, circuitId: 1n, campaignId: 1n, released: 0n, okbLeft: 0n, createdAt: 1n, acceptedAt: 1790000000n, claimedAt: 0n, postId: BigInt(POST_ID), nextTranche: 0n, open: false, status: 2n, ...over, terms: t };
}

function ctx(deal, now) {
  const provider = { getBlock: async () => ({ timestamp: now }), getNetwork: async () => ({ chainId: 196n }) };
  const escrow = { getDeal: async () => deal, getAddress: async () => ESCROW, runner: { provider } };
  return { escrow, provider, signer };
}

/** Both public sources return the same post; `live=false` makes both say it is gone. */
function xStub({ live = true, author = 'devbrief', text = 'Build on X Layer #TapeOut https://web3.okx.com/xlayer' } = {}) {
  return async (url) => {
    const ok = (body) => ({ status: 200, ok: true, json: async () => body });
    if (!live) return { status: 404, ok: false, json: async () => ({}) };
    if (String(url).includes('syndication')) return ok({ id_str: POST_ID, user: { screen_name: author }, text, entities: { urls: [{ url: 'https://web3.okx.com/xlayer', expanded_url: 'https://web3.okx.com/xlayer' }], user_mentions: [], hashtags: [{ text: 'TapeOut' }] } });
    return ok({ tweet: { id: POST_ID, author: { screen_name: author }, text, raw_text: { facets: [{ type: 'url', replacement: 'https://web3.okx.com/xlayer' }, { type: 'hashtag', original: 'TapeOut' }] } } });
  };
}

test('tranche recheck before the payout date signs nothing', async () => {
  const r = await attest(ctx(rawDeal(), 1809999999), { dealId: 1, kind: 'tranche' }, xStub());
  assert.equal(r.verdict, 'none');
  assert.match(r.reasons[0], /payout #1 is due/);
  assert.equal(r.signature, undefined);
});

test('tranche recheck on/after the date signs tranche-ok for the next index', async () => {
  const deal = rawDeal({ nextTranche: 1n, released: 250000000n });
  const r = await attest(ctx(deal, 1820000005), { dealId: 7, kind: 'tranche' }, xStub());
  assert.equal(r.verdict, 'tranche-ok');
  assert.equal(r.index, 1);
  const who = verifyTypedData(domain, TRANCHE, { dealId: 7, postId: POST_ID, index: 1, checkedAt: 1820000005 }, r.signature);
  assert.equal(who, signer.address);
});

test('tranche recheck refuses an out-of-order index', async () => {
  const r = await attest(ctx(rawDeal(), 1820000005), { dealId: 1, kind: 'tranche', index: '2' }, xStub());
  assert.equal(r.verdict, 'none');
  assert.match(r.reasons[0], /next payout is #1/);
});

test('deleted post on a recheck signs a fail proof (refund of unreleased payouts)', async () => {
  const r = await attest(ctx(rawDeal(), 1810000100), { dealId: 3, kind: 'tranche' }, xStub({ live: false }));
  assert.equal(r.verdict, 'fail');
  const who = verifyTypedData(domain, ATTEST, { dealId: 3, postId: POST_ID, verdict: 3, checkedAt: 1810000100 }, r.signature);
  assert.equal(who, signer.address);
});

test('post check requires the author to equal the claimed handle', async () => {
  const deal = rawDeal({ status: 1n, open: true, claimedAt: 1790000000n, terms: { handle: 'devbrief' } });
  const bad = await attest(ctx(deal, 1790000100), { dealId: 2, kind: 'post', post: `https://x.com/squatter/status/${POST_ID}` }, xStub({ author: 'squatter' }));
  assert.equal(bad.verdict, 'none');
  assert.ok(bad.reasons.some((x) => /posted by @squatter, not @devbrief/.test(x)));
  const good = await attest(ctx(deal, 1790000100), { dealId: 2, kind: 'post', post: POST_ID }, xStub());
  assert.equal(good.verdict, 'post-ok');
});

test('post check refuses an unclaimed slot and a lapsed claim', async () => {
  const open = rawDeal({ status: 1n, open: true, terms: { kol: ZERO, handle: '' } });
  assert.match((await attest(ctx(open, 1790000100), { dealId: 2, kind: 'post', post: POST_ID }, xStub())).reasons[0], /not been claimed/);
  const lapsed = rawDeal({ status: 1n, open: true, claimedAt: 1790000000n });
  assert.match((await attest(ctx(lapsed, 1790000000 + 72 * 3600 + 1), { dealId: 2, kind: 'post', post: POST_ID }, xStub())).reasons[0], /lapsed/);
});

test('HTTP /attest?kind=tranche returns a signed recheck; bad kind is a 400', async () => {
  const srv = makeServer(ctx(rawDeal(), 1810000050), { fetchImpl: xStub() }).listen(0);
  await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const ok = await fetch(`${base}/attest?deal=9&kind=tranche&index=0`).then((r) => r.json());
    assert.equal(ok.verdict, 'tranche-ok');
    assert.equal(ok.index, 0);
    assert.match(ok.signature, /^0x[0-9a-f]{130}$/);
    const bad = await fetch(`${base}/attest?deal=9&kind=hold`);
    assert.equal(bad.status, 400);
    const html = await fetch(`${base}/attest?deal=9&kind=tranche&format=html`).then((r) => r.text());
    assert.match(html, /tranche-ok/);
  } finally { srv.close(); }
});
