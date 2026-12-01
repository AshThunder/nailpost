// Publishes app/dist as a TapeOut DeWEB site: a circuit on the Nailpost processor, its container, and every
// file written through SiteRegistry (24 KB chunks, sha256 checked on read-back). Fork by default.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Contract, JsonRpcProvider, formatEther, parseUnits } from 'ethers';
import { ABIS, ROOT, X, provider, signer, loadDeploy, saveDeploy, tapeoutCircuit, fundFromHolder } from './lib.mjs';

const CHUNK = 24000;
const d = loadDeploy();
// Publisher: anvil dev account 4 (accounts 0, 1 and 5 carry EIP-7702 code on X Layer mainnet, so ERC-1155 mints to them fail).
const owner = await signer(Number(process.env.SITE_ACCOUNT ?? 4));
const dist = `${ROOT}app/dist`;
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', woff2: 'font/woff2', json: 'application/json', png: 'image/png' };
const walk = (dir) => readdirSync(dir).flatMap((f) => { const p = `${dir}/${f}`; return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk(dist).filter((p) => !p.endsWith('.woff')); // woff2 covers every current browser
let gas = 0n;
const send = async (p) => { const rc = await (await p).wait(); gas += rc.gasUsed; return rc; };

let site = d.site;
if (!site) {
  // One NAND gate from the Nailpost processor (BEM), then tape-out and open: the site gets its own *.tape name.
  const bem = new Contract(d.bem, ABIS.erc20, owner);
  await fundFromHolder(d.bem, owner.address, parseUnits('0.1', 8));
  await send(bem.approve(d.transistors, parseUnits('0.1', 8)));
  await send(new Contract(d.transistors, ABIS.transistors, owner).mint(0, 1));
  const c = await tapeoutCircuit(owner, d.transistors, d.circuits);
  const opener = new Contract(X.opener, ABIS.opener, owner);
  await send(opener.open(d.circuits, c.id, { value: await opener.FEE() }));
  site = { circuitId: c.id.toString(), container: await opener.accountOf(d.circuits, c.id) };
  site.name = `${site.circuitId}.2.${d.processorNumber}.tape`;
  site.gateway = `https://${site.circuitId}-2-${d.processorNumber}.tapekit.org`;
}
const reg = new Contract(X.registry, ABIS.registry, owner);
let bytes = 0;
for (const p of files) {
  const path = p.slice(dist.length);
  const data = readFileSync(p); bytes += data.length;
  const h = '0x' + createHash('sha256').update(data).digest('hex');
  const type = TYPES[path.split('.').pop()] || 'application/octet-stream';
  const chunks = []; for (let i = 0; i < data.length; i += CHUNK) chunks.push(data.subarray(i, i + CHUNK));
  await send(reg.putFile(site.container, path, type, h, chunks[0] ?? new Uint8Array()));
  for (let i = 1; i < chunks.length; i++) await send(reg.appendChunk(site.container, path, i, chunks[i]));
  const back = Buffer.from((await reg.read(site.container, path)).slice(2), 'hex');
  if (createHash('sha256').update(back).digest('hex') !== h.slice(2)) throw new Error(`hash mismatch ${path}`);
}
await send(reg.setFallback(site.container, '/index.html'));
d.site = site; saveDeploy(d);
const live = new JsonRpcProvider('https://rpc.xlayer.tech', 196, { staticNetwork: true });
const gp = (await live.getFeeData()).gasPrice;
console.log(JSON.stringify({ ...site, files: files.length, bytes, gasUsed: gas.toString(), mainnetGasPriceWei: gp.toString(), estMainnetOkb: formatEther(gas * gp) }, null, 2));
