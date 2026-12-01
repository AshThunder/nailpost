// Re-checks every live deal during its hold window. On a confirmed break (both sources agree) it signs a
// Fail attestation and, with --submit, sends refundOnFail itself (fork only: uses an unlocked dev account).
import { connect, loadSigner, readDeal } from './chain.js';
import { attest } from './attest.js';

const ctx = { ...connect(), signer: loadSigner() };
const submit = process.argv.includes('--submit');
const once = process.argv.includes('--once');
const every = Number(process.env.WATCH_SECONDS || 300) * 1000;

async function tick() {
  const n = Number(await ctx.escrow.dealCount());
  for (let id = 1; id <= n; id++) {
    const d = await readDeal(ctx.escrow, id);
    if (d.status !== 'Live') continue;
    const r = await attest(ctx, { dealId: id, kind: 'check' });
    console.log(new Date().toISOString(), `deal ${id}`, r.outcome, r.verdict, r.reasons.join('; '));
    if (r.verdict === 'fail' && submit) {
      const sender = await ctx.provider.getSigner(0);
      const tx = await ctx.escrow.connect(sender).refundOnFail(id, r.checkedAt, r.signature);
      console.log(`deal ${id} refunded in ${tx.hash}`);
      await tx.wait();
    }
  }
}

do { await tick(); if (!once) await new Promise((r) => setTimeout(r, every)); } while (!once);
