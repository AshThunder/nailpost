// End-to-end on the fork with a real public X post: create -> verifier attests post -> hold -> verifier attests hold -> claim.
// Second run: a deal whose post never comes is refunded on timeout. Uses the anvil dev accounts only.
import { Contract, parseUnits, formatUnits } from 'ethers';
import { ABIS, provider, signer, loadDeploy, artifact } from './lib.mjs';
import { attest } from '../verifier/src/attest.js';
import { loadSigner } from '../verifier/src/chain.js';

const POST = process.env.POST || 'https://x.com/TapeOutCF/status/2120843420050809214';
const d = loadDeploy();
const [project, kol, stranger] = await Promise.all([2, 3, 4].map(signer));
const esc = new Contract(d.escrow, artifact('DealEscrow').abi, provider);
const usdc = new Contract(d.tokens.USDC, ABIS.erc20, provider);
const ctx = { provider, escrow: esc, signer: loadSigner() };
const now = async () => (await provider.getBlock('latest')).timestamp;
const warp = async (s) => { await provider.send('evm_increaseTime', [s]); await provider.send('evm_mine', []); };
const log = (...a) => console.log(...a);
const terms = (over = {}) => ({ kol: kol.address, token: d.tokens.USDC, amount: parseUnits('500', 6), notBefore: 1775000000, postBy: 0, holdSecs: 86400,
  handle: 'tapeoutcf', link: 'web3.okx.com/zh-hans/xlayer/hackathon-voting', tag: '#TapeOut', text: 'Developer Leaderboard', ...over });

async function create(t) {
  await (await usdc.connect(project).approve(d.escrow, t.amount)).wait();
  const rc = await (await esc.connect(project).createDeal(t, { value: await esc.setupFee() })).wait();
  const ev = rc.logs.map((l) => { try { return esc.interface.parseLog(l); } catch { return null; } }).find((p) => p?.name === 'DealCreated');
  return { id: Number(ev.args.dealId), container: ev.args.container, circuitId: ev.args.circuitId, tx: rc.hash, gas: rc.gasUsed };
}

// Happy path
const t0 = await now();
const deal = await create(terms({ postBy: t0 + 3 * 86400 }));
log(`deal ${deal.id} created tx ${deal.tx} gas ${deal.gas}; circuit ${deal.circuitId}.2.${d.processorNumber}.tape container ${deal.container}`);
log(`container holds ${formatUnits(await usdc.balanceOf(deal.container), 6)} USDC; circuit owner is escrow:`,
  (await new Contract(d.circuits, ['function ownerOf(uint256) view returns (address)'], provider).ownerOf(deal.circuitId)) === d.escrow);

const a1 = await attest(ctx, { dealId: deal.id, post: POST, kind: 'post' });
log('post check:', a1.outcome, a1.verdict, JSON.stringify(a1.sources.map((s) => [s.source, s.found, s.truncated, s.unmet])));
if (!a1.signature) throw new Error('no post attestation');
let rc = await (await esc.connect(kol).submitPost(deal.id, a1.postId, a1.checkedAt, a1.signature)).wait();
const live = await esc.getDeal(deal.id);
log(`submitPost tx ${rc.hash}; status Live, hold ends ${new Date(Number(live.holdEnds) * 1000).toISOString()}`);

const early = await attest(ctx, { dealId: deal.id, kind: 'hold' });
log('hold check before window ends:', early.verdict, early.reasons);
await warp(86400 + 60);
const a2 = await attest(ctx, { dealId: deal.id, kind: 'hold' });
log('hold check after window:', a2.outcome, a2.verdict);
const kolBefore = await usdc.balanceOf(kol.address), feeBefore = await usdc.balanceOf(d.treasury);
rc = await (await esc.connect(stranger).claim(deal.id, a2.checkedAt, a2.signature)).wait();
log(`claim (sent by a third party) tx ${rc.hash}: KOL +${formatUnits((await usdc.balanceOf(kol.address)) - kolBefore, 6)} USDC, treasury +${formatUnits((await usdc.balanceOf(d.treasury)) - feeBefore, 6)} USDC, container left ${formatUnits(await usdc.balanceOf(deal.container), 6)}`);
const reg = new Contract(d.registry, ABIS.registry, provider);
log('receipt.json in container:', Buffer.from((await reg.read(deal.container, '/receipt.json')).slice(2), 'hex').toString());

// Refund path: no post arrives.
const t1 = await now();
const r = await create(terms({ postBy: t1 + 3600, amount: parseUnits('120', 6), handle: 'someone_else' }));
const bad = await attest(ctx, { dealId: r.id, post: POST, kind: 'post' });
log(`deal ${r.id}: wrong-account post check ->`, bad.outcome, bad.verdict, bad.reasons);
await warp(3600 + 86400 + 60);
const pb = await usdc.balanceOf(project.address);
rc = await (await esc.connect(stranger).refundTimeout(r.id)).wait();
log(`refundTimeout tx ${rc.hash}: project +${formatUnits((await usdc.balanceOf(project.address)) - pb, 6)} USDC`);
log('receipt.json:', Buffer.from((await reg.read(r.container, '/receipt.json')).slice(2), 'hex').toString());
