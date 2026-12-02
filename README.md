# Nailpost

Escrow for paid promotional posts on X, built on X Layer and TapeOut. A project locks the fee for one post in a container that exists only for that deal. The creator posts, a verifier checks X from two public sources, and the money is released only if the post is still up when the hold window ends. If the post never comes, or it comes down, the project is refunded. A 2.5% platform fee is taken only on a successful payout.

**Status: mainnet launch is pending.** Nothing has been deployed to X Layer mainnet or TapeKit. The public site is a labelled demo: you can click through the full flow with simulated data. No real funds move.

- App (demo): see the repository homepage once the site is live
- Source: this repository

## How it works on TapeOut / X Layer

| TapeOut feature | What Nailpost does with it |
| --- | --- |
| Own processor (`createCPU`, BEM deploy fee) | A dedicated Nailpost processor (NAIL), so every deal and the site get `*.2.<processor>.tape` names |
| NAND transistors + circuit tape-out | Each deal tapes out its own 1-gate circuit; the escrow holds the circuit NFT |
| Opener / ERC-6551 container | Each deal's funds sit in that circuit's container, not in the escrow contract |
| Container `execute` | Payout and refund are pulled out of the container by the escrow (the circuit holder); nobody else can move them |
| SiteRegistry (DeWEB) | Every settled deal writes `/receipt.json` into its own container. The app itself is published as a DeWEB site |
| `.tape` naming / TapeKit gateway | Deal pages link to `<id>-2-<processor>.tapekit.org/receipt.json` |

The interface is a static page. It reads the chain directly (or, on the public demo, a simulation of that same UI). Because a TapeKit site may not be able to fetch an off-chain service, a creator can open the verifier in a new tab and paste the proof back in.

## Demo mode

The hosted site runs with `VITE_DEMO=1`. A banner states that it is a demo and that no funds move. You can fill a sample deal, lock simulated funds, switch to the creator, submit a post, skip the hold window, and release a payout. A receipt is shown in the same layout as a live deal. State stays in this browser tab only (`sessionStorage`). There is no fake chain and no mainnet transaction.

To build the demo locally: `cd app && VITE_DEMO=1 npm run build && npm run preview`.

## Run on a local fork of X Layer

You need Foundry (`anvil`, `forge`) and Node 22. This talks to a local fork only. It does not send mainnet transactions.

```sh
anvil --fork-url https://rpc.xlayer.tech --port 8546 --chain-id 196
(cd contracts && forge test --fork-url http://127.0.0.1:8546)
node scripts/fork-setup.mjs          # processor, escrow, NAND stock, test balances -> .fork/deploy.json
node scripts/sync-app.mjs            # ABI + public addresses into app/ and verifier/
VITE_DEMO=0   # use the fork addresses instead of demo mode
node scripts/e2e.mjs                 # real public post: create -> attest -> hold -> claim, then a timeout refund
(cd verifier && npm test && npm start)
(cd app && VITE_DEMO=0 npm run build && npm run preview)
```

The verifier key is generated into `.fork/verifier.key` (mode 600) and is never printed. `.fork/` is git-ignored.

## Layout

- `contracts/`: `DealEscrow.sol` (Foundry). EIP-712 attestations, timeouts, a flat setup fee plus a 2.5% platform fee on payouts only, pause (refunds still work). 16 fork tests.
- `verifier/`: Node bot that checks a post on X syndication and FxTwitter, signs an attestation, and serves `/attest`. Ready to host (Docker / Fly / Render configs) but not deployed.
- `app/`: static Vite + React UI. OKX Wallet or any EIP-1193 wallet on a live deploy; demo mode on the public site.
- `scripts/`: fork deploy, end-to-end run, DeWEB upload, UI run.
- `docs/`: launch checklist, demo video script, draft form answers. Do not submit or deploy to mainnet until that is approved.

The web app's JavaScript is about 270 KB (it was 736 KB before a shrink pass aimed at DeWEB hosting).
