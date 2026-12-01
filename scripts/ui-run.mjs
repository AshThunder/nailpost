// Drives the built app against the fork in headless Chrome with a test wallet that forwards to anvil's
// unlocked dev accounts. Walks create -> submit post -> hold -> release, and saves screenshots.
import { createRequire } from 'node:module';
import { loadDeploy } from './lib.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const d = loadDeploy();
const APP = process.env.APP_URL || 'http://localhost:4173/';
const OUT = process.env.SHOTS || '/workspace/nailpost-shots';
const POST = 'https://x.com/TapeOutCF/status/2120843420050809214';
const rpc = (method, params = []) => fetch(d.rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }).then((r) => r.json());

const shim = ({ rpcUrl, chainId }) => {
  const send = (method, params) => fetch(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params }) })
    .then((r) => r.json()).then((j) => { if (j.error) { const e = new Error(j.error.message); e.code = j.error.code; e.data = j.error.data; throw e; } return j.result; });
  const acct = () => localStorage.getItem('testAcct');
  window.ethereum = {
    isTestWallet: true,
    on() {}, removeListener() {},
    async request({ method, params = [] }) {
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return acct() ? [acct()] : [];
      if (method === 'eth_chainId') return '0x' + chainId.toString(16);
      if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') return null;
      if (method === 'eth_sendTransaction') { const tx = { ...params[0], from: acct() }; return send(method, [tx]); }
      return send(method, params);
    },
  };
};

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
await page.addInitScript(shim, { rpcUrl: d.rpc, chainId: d.chainId });
page.on('pageerror', (e) => console.log('pageerror', e.message));
const as = async (addr, hash) => { await page.goto(APP + hash); await page.evaluate((a) => localStorage.setItem('testAcct', a), addr); await page.goto(APP + hash); await page.reload(); };
const shot = async (name, full = true) => { await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); console.log('shot', name); };

// 1. Project creates a deal.
await page.goto(APP + '#/');
await page.waitForSelector('text=No deals yet');
await shot('01-deals-empty', false);
await as(d.project, '#/new');
await page.waitForSelector('text=Lock funds and create deal');
await page.fill('#handle', '@TapeOutCF');
await page.fill('#kol', d.kol);
await page.fill('#amount', '500');
await page.fill('#notBefore', '2026-11-01T00:00');
await page.getByRole('radio', { name: '24 hours' }).click();
await page.fill('#link', 'web3.okx.com/zh-hans/xlayer/hackathon-voting');
await page.fill('#tag', '#TapeOut');
await page.fill('#text', 'Developer Leaderboard');
await page.locator('#tag').blur();
await shot('02-create-deal-filled');
// Show inline validation once on a touched field, then fix it.
await page.fill('#kol', '0x123'); await page.locator('#kol').blur();
await shot('03-create-deal-validation', false);
await page.fill('#kol', d.kol);
await page.click('text=Lock funds and create deal');
await page.waitForURL(/#\/d\/\d+/, { timeout: 120000 });
await page.waitForSelector('text=Where the money is');
await shot('04-deal-funded-project-view');

// 2. Creator submits the post.
const dealHash = new URL(page.url()).hash;
await as(d.kol, '#/creator');
await page.waitForSelector('text=Deals for you');
await shot('05-creator-view');
await page.goto(APP + dealHash);
await page.waitForSelector('#post');
await page.fill('#post', POST);
await page.click('text=Check post');
await page.waitForSelector('text=Submit post and start hold', { timeout: 60000 });
await shot('06-creator-proof-ready');
await page.click('text=Submit post and start hold');
await page.waitForSelector('text=must stay up for', { timeout: 60000 });
await shot('07-deal-holding');

// 3. DeWEB fallback: the verifier can't be fetched, so the page offers the verifier tab and a paste box.
await page.route('**/attest?**', (r) => r.abort());
await page.click('text=Check post now');
await page.waitForSelector('text=Paste the proof from the verifier page');
await shot('08-proof-fallback-paste');
await page.unroute('**/attest?**');
const vp = await browser.newPage({ viewport: { width: 900, height: 620 }, deviceScaleFactor: 2 });
await vp.goto(`http://127.0.0.1:8787/attest?deal=${dealHash.split('/').pop()}&kind=check&format=html`);
await vp.screenshot({ path: `${OUT}/09-verifier-page.png` }); console.log('shot 09-verifier-page');
await vp.close();

// 4. Hold window passes; anyone releases the payout.
await rpc('evm_increaseTime', [86400 + 120]); await rpc('evm_mine');
await page.reload();
await page.waitForSelector('text=Check post and get payout proof');
await page.click('text=Check post and get payout proof');
await page.waitForSelector('text=/^Release /', { timeout: 60000 });
await shot('10-ready-to-release');
await page.click('text=/^Release /');
await page.waitForSelector('text=On-chain receipt', { timeout: 60000 });
await shot('11-deal-paid-receipt');
await page.goto(APP + '#/');
await page.waitForSelector('td >> text=Paid');
await shot('12-deals-list', false);
await browser.close();
