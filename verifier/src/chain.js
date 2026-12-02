import { readFileSync, existsSync } from 'node:fs';
import { Contract, JsonRpcProvider, Wallet } from 'ethers';

const here = new URL('.', import.meta.url);
export const ABI = JSON.parse(readFileSync(new URL('./abi.json', here)));
export const Verdict = { PostOk: 1, HoldOk: 2, Fail: 3 };
export const Status = ['None', 'Funded', 'Live', 'Paid', 'Refunded'];

export function config() {
  const deployPath = process.env.DEPLOY_JSON || new URL('../../.fork/deploy.json', here).pathname;
  let deploy = {};
  try { deploy = JSON.parse(readFileSync(deployPath, 'utf8')); } catch {}
  return {
    rpc: process.env.RPC_URL || deploy.rpc || 'http://127.0.0.1:8546',
    escrow: process.env.ESCROW || deploy.escrow,
    keyFile: process.env.VERIFIER_KEY_FILE || new URL('../../.fork/verifier.key', here).pathname,
    // VERIFIER_KEY may hold the hex key (Fly/Render secret). Never log it.
    key: process.env.VERIFIER_KEY || undefined,
  };
}

export function connect(cfg = config()) {
  const provider = new JsonRpcProvider(cfg.rpc, undefined, { staticNetwork: true });
  const escrow = new Contract(cfg.escrow, ABI, provider);
  return { provider, escrow, cfg };
}

/** Loads the verifier key from VERIFIER_KEY or a chmod-600 file. The key is never logged. */
export function loadSigner(cfg = config()) {
  const key = (cfg.key || (cfg.keyFile && existsSync(cfg.keyFile) && readFileSync(cfg.keyFile, 'utf8')) || '').trim();
  if (!key) throw new Error('Verifier key missing. Set VERIFIER_KEY or VERIFIER_KEY_FILE.');
  return new Wallet(key);
}

export async function chainNow(provider) {
  const b = await provider.getBlock('latest');
  return Number(b.timestamp);
}

export async function readDeal(escrow, id) {
  const d = await escrow.getDeal(id);
  const t = d.terms;
  return {
    id: Number(id), funder: d.funder, container: d.container, circuitId: d.circuitId,
    createdAt: Number(d.createdAt), holdEnds: Number(d.holdEnds), postId: d.postId.toString(), status: Status[Number(d.status)],
    terms: { kol: t.kol, token: t.token, amount: t.amount, notBefore: Number(t.notBefore), postBy: Number(t.postBy), holdSecs: Number(t.holdSecs), handle: t.handle, link: t.link, tag: t.tag, text: t.text },
  };
}

export async function signAttestation(signer, escrow, { dealId, postId, verdict, checkedAt }) {
  const net = await escrow.runner.provider.getNetwork();
  const domain = { name: 'Nailpost', version: '1', chainId: net.chainId, verifyingContract: await escrow.getAddress() };
  const types = { Attestation: [
    { name: 'dealId', type: 'uint256' }, { name: 'postId', type: 'uint64' }, { name: 'verdict', type: 'uint8' }, { name: 'checkedAt', type: 'uint64' },
  ] };
  return signer.signTypedData(domain, types, { dealId, postId, verdict, checkedAt });
}
