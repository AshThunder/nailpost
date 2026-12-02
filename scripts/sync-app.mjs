// Copies the escrow ABI and the public deploy addresses into the app and verifier. No keys are copied.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { ROOT, artifact, loadDeploy } from './lib.mjs';

const abi = artifact('DealEscrow').abi;
const d = loadDeploy();
const pub = {
  chainId: d.chainId, rpc: process.env.APP_RPC || d.rpc, escrow: d.escrow, processorNumber: d.processorNumber,
  circuits: d.circuits, registry: d.registry, tokens: d.tokens, deployBlock: d.deployBlock || 0,
  verifierUrl: process.env.VERIFIER_URL || 'http://127.0.0.1:8787', network: process.env.APP_NETWORK || 'X Layer fork',
};
mkdirSync(`${ROOT}app/src/generated`, { recursive: true });
writeFileSync(`${ROOT}app/src/generated/abi.json`, JSON.stringify(abi));
writeFileSync(`${ROOT}app/src/generated/deploy.local.json`, JSON.stringify(pub, null, 2));
writeFileSync(`${ROOT}verifier/src/abi.json`, JSON.stringify(abi));
console.log('synced', pub.escrow);
