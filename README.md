# Nailpost

Escrow for paid X posts on X Layer. A project locks the fee for one post. The creator posts, and a verifier checks X from two sources. The money is released only if the post is still up when the hold window ends. If no post comes, or the post comes down, the project gets the funds back.

Working name. Everything here runs against a local fork of X Layer mainnet (chain 196). Nothing has been deployed live.

## TapeOut pieces it uses

| TapeOut feature | What Nailpost does with it |
| --- | --- |
| Own processor (`createCPU`, BEM deploy fee) | A dedicated "Nailpost" processor (NAIL), so every deal and the site get `*.2.<processor>.tape` names |
| NAND transistors + circuit tape-out | Each deal tapes out its own 1-gate circuit; the escrow holds the circuit NFT |
| Opener / ERC-6551 container | Each deal's funds sit in that circuit's container, not in the escrow contract |
| Container `execute` | Payout and refund are pulled out of the container by the escrow (the circuit holder); nobody else can move them |
| SiteRegistry (DeWEB) | Every settled deal writes `/receipt.json` into its own container. The app itself is published as a DeWEB site (`putFile`/`appendChunk`/`setFallback`) |
| `.tape` naming / TapeKit gateway | Deal pages link to `<id>-2-<processor>.tapekit.org/receipt.json`; the site is `<id>.2.<processor>.tape` |

## Layout

- `contracts/`: `DealEscrow.sol` (Foundry). Features: EIP-712 verifier attestations, post/hold/fail verdicts, timeouts, a flat setup fee plus a % platform fee on payouts only, and pause (refunds still work while paused). There are 16 fork tests.
- `verifier/`: Node + ethers bot.
  - Checks a post on X syndication and FxTwitter, and signs only when the two agree.
  - Enforces the hold window and serves `/attest` as JSON or as a copyable HTML page.
  - `watch.js` re-checks live deals.
- `app/`: static Vite + React + shadcn/ui (restyled flat) + Motion.
  - Reads only from the chain and supports OKX Wallet or any EIP-1193 wallet.
  - Builds with relative paths for DeWEB.
- `scripts/`: fork deploy, end-to-end run, DeWEB upload, a local chain-backed site server, and the UI run.

## Run on a fork

```sh
anvil --fork-url https://rpc.xlayer.tech --port 8546 --chain-id 196
(cd contracts && forge test --fork-url http://127.0.0.1:8546)
node scripts/fork-setup.mjs          # processor, escrow, NAND stock, test balances -> .fork/deploy.json
node scripts/sync-app.mjs            # ABI + public addresses into app/ and verifier/
node scripts/e2e.mjs                 # real public post, create -> attest -> hold -> claim, then a timeout refund
(cd verifier && npm test && npm start)
(cd app && npm run build) && node scripts/deweb-upload.mjs && node scripts/deweb-serve.mjs
```

The verifier key is generated into `.fork/verifier.key` (mode 600) and is never printed. `.fork/` is git-ignored.

The web app's JavaScript is about 270 KB after a shrink pass (it was 736 KB). That cut is for DeWEB hosting.

Launch prep, not yet permission to go live: `docs/LAUNCH.md`, `docs/DEMO_SCRIPT.md`, `docs/SUBMISSION.md`. The verifier's Docker / Fly / Render files are in `verifier/`; do not deploy them until Chris approves.
