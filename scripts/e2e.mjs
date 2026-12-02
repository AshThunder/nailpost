// End-to-end on a local X Layer fork with a real public X post. One campaign, run start to finish:
// project funds 2 open slots (3 dated payouts each) -> creator claims slot 1 with their handle -> verifier
// accepts the post -> 3 dated rechecks pay out in order (2.5% fee each) -> receipts in the container.
// Slot 2: a squatter claims it, the verifier refuses their post (wrong author), the claim lapses after 72h
// and is reopened, and the unclaimed slot is refunded after the deadline. Uses anvil dev accounts only.
import { Contract, parseUnits, formatUnits } from 'ethers';
import { ABIS, provider, signer, loadDeploy, artifact } from './lib.mjs';
import { attest } from '../verifier/src/attest.js';
import { loadSigner } from '../verifier/src/chain.js';

const POST = process.env.POST || 'https://x.com/TapeOutCF/status/2120843420050809214';
const d = loadDeploy();
const [project, creator, squatter, stranger] = await Promise.all([2, 3, 5, 4].map(signer));
const esc = new Contract(d.escrow, artifact('DealEscrow').abi, provider);
const usdc = new Contract(d.tokens.USDC, ABIS.erc20, provider);
const reg = new Contract(d.registry, ABIS.registry, provider);
const ctx = { provider, escrow: esc, signer: loadSigner() };
const now = async () => (await provider.getBlock('latest')).timestamp;
const warpTo = async (t) => { const n = await now(); if (t > n) { await provider.send('evm_increaseTime', [t - n]); } await provider.send('evm_mine', []); };
const usd = (v) => formatUnits(v, 6);
const read = async (c, path) => Buffer.from((await reg.read(c, path)).slice(2), 'hex').toString();
const log = (...a) => console.log(...a);
const DAY = 86400;
for (const a of [squatter, stranger]) await provider.send('anvil_setBalance', [a.address, '0x8AC7230489E80000']);

// 1. Project funds a campaign: 2 open slots x 100 USDC, payouts 50/30/20 at +30/+60/+90 days.
const t0 = await now();
const terms = {
  kol: '0x0000000000000000000000000000000000000000', token: d.tokens.USDC, amount: parseUnits('100', 6),
  notBefore: 1775000000, postBy: t0 + 5 * DAY, handle: '', link: 'web3.okx.com/zh-hans/xlayer/hackathon-voting', tag: '#TapeOut', text: 'Developer Leaderboard',
  at: [t0 + 30 * DAY, t0 + 60 * DAY, t0 + 90 * DAY], bps: [5000, 3000, 2000],
};
const fee = await esc.setupFee(3);
await (await usdc.connect(project).approve(d.escrow, terms.amount * 2n)).wait();
const ids = [];
let campaignId = 0n;
for (let i = 0; i < 2; i++) {
  const rc = await (await esc.connect(project).createDeal(terms, campaignId, { value: fee })).wait();
  const ev = rc.logs.map((l) => { try { return esc.interface.parseLog(l); } catch { return null; } }).find((p) => p?.name === 'DealCreated');
  campaignId = ev.args.campaignId;
  ids.push(Number(ev.args.dealId));
  log(`slot ${i + 1}: deal ${ev.args.dealId} campaign ${campaignId} container ${ev.args.container} holds ${usd(await usdc.balanceOf(ev.args.container))} USDC; setup fee ${formatUnits(fee, 18)} OKB; tx ${rc.hash}`);
}
const [a, b] = ids;

// 2. Creator claims slot 1 with their handle. No money moves.
let rc = await (await esc.connect(creator).claimSlot(a, 'tapeoutcf')).wait();
log(`claimSlot(${a}, tapeoutcf) by ${creator.address} tx ${rc.hash}; container still ${usd(await usdc.balanceOf((await esc.getDeal(a)).container))} USDC`);
try { await esc.connect(creator).claimSlot.staticCall(b, 'another'); log('UNEXPECTED: second slot allowed'); }
catch (e) { log('same wallet, second slot ->', esc.interface.parseError(e.data)?.name); }

// 3. Verifier accepts the real post (author must equal the claimed handle).
const p = await attest(ctx, { dealId: a, post: POST, kind: 'post' });
log('post check:', p.outcome, p.verdict, JSON.stringify(p.sources.map((s) => [s.source, s.found, s.unmet])));
if (!p.signature) throw new Error('no post attestation');
rc = await (await esc.connect(creator).submitPost(a, p.postId, p.checkedAt, p.signature)).wait();
log(`submitPost tx ${rc.hash}; status ${['None', 'Funded', 'Live', 'Paid', 'Refunded'][Number((await esc.getDeal(a)).status)]}`);

// 4. Dated rechecks pay out in order.
const early = await attest(ctx, { dealId: a, kind: 'tranche' });
log('recheck before payout #1 date:', early.verdict, early.reasons.join('; '));
const container = (await esc.getDeal(a)).container;
for (let i = 0; i < 3; i++) {
  await warpTo(terms.at[i] + 60);
  const r = await attest(ctx, { dealId: a, kind: 'tranche' });
  log(`recheck payout #${i + 1}:`, r.outcome, r.verdict, `index ${r.index}`);
  if (!r.signature || r.verdict !== 'tranche-ok') throw new Error('no tranche attestation');
  const kb = await usdc.balanceOf(creator.address), fb = await usdc.balanceOf(d.treasury);
  rc = await (await esc.connect(stranger).claimTranche(a, r.index, r.checkedAt, r.signature)).wait();
  log(`  claimTranche(${a}, ${r.index}) sent by a third party tx ${rc.hash}: creator +${usd((await usdc.balanceOf(creator.address)) - kb)}, treasury +${usd((await usdc.balanceOf(d.treasury)) - fb)}, container left ${usd(await usdc.balanceOf(container))}`);
}
log('payout-1.json:', await read(container, '/payout-1.json'));
log('receipt.json:', await read(container, '/receipt.json'));

// 5. Slot 2: a squatter claims, cannot be paid for someone else's post, claim lapses, slot refunds.
// (Chain time is now past the post deadline, so run this on a fresh slot in a second campaign.)
const t1 = await now();
const t2 = { ...terms, postBy: t1 + 5 * DAY, at: [t1 + 6 * DAY], bps: [10000] };
await (await usdc.connect(project).approve(d.escrow, t2.amount)).wait();
const rc2 = await (await esc.connect(project).createDeal(t2, 0, { value: await esc.setupFee(1) })).wait();
const c = Number(rc2.logs.map((l) => { try { return esc.interface.parseLog(l); } catch { return null; } }).find((x) => x?.name === 'DealCreated').args.dealId);
await (await esc.connect(squatter).claimSlot(c, 'someone_else')).wait();
const sq = await attest(ctx, { dealId: c, post: POST, kind: 'post' });
log(`deal ${c}: squatter @someone_else submits @TapeOutCF's post ->`, sq.outcome, sq.verdict, sq.reasons.join('; '));
await warpTo((await now()) + 72 * 3600 + 60);
rc = await (await esc.connect(stranger).reopenLapsed(c)).wait();
log(`reopenLapsed(${c}) tx ${rc.hash}; kol now ${(await esc.getDeal(c)).terms.kol}`);
await warpTo(t2.postBy + DAY + 60);
const pb = await usdc.balanceOf(project.address);
rc = await (await esc.connect(stranger).refundTimeout(c)).wait();
log(`refundTimeout(${c}) tx ${rc.hash}: project +${usd((await usdc.balanceOf(project.address)) - pb)} USDC`);
// Unused slot b of campaign 1 also refunds (its post deadline passed long ago).
const pb2 = await usdc.balanceOf(project.address);
await (await esc.connect(stranger).refundTimeout(b)).wait();
log(`refundTimeout(${b}) unclaimed slot: project +${usd((await usdc.balanceOf(project.address)) - pb2)} USDC; reservedOkb ${formatUnits(await esc.reservedOkb(), 18)}`);
