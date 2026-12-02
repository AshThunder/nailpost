# Nailpost

Escrow for paid promotional posts on X, built on X Layer and TapeOut. A project pays creators for posts, and the fee for each post is locked in a container that exists only for that deal. A verifier checks the post on two public sources (right author, link and tag present, still up), and the money is released only when that check passes. If the post never comes, or it comes down, the project gets the unreleased money back. A 2.5% platform fee is taken on each payout, never on a refund.

**Status: mainnet launch is pending.** Nothing has been deployed to X Layer mainnet or TapeKit. The public site is a labelled demo with simulated data. No real funds move.

- App (demo): https://nailpost.vercel.app
- Source: this repository

## The flow

1. **Campaign chat** (`#/new`). The project types a campaign as one sentence, for example "$500 for 5 creators over a month, must contain #TapeOut and web3.okx.com/xlayer". A server-side function (`api/parse.mjs`) turns it into a draft with Gemini; if the model is unavailable or rate-limited, a regex parser does it instead. Every field is validated and shown for editing. Nothing is funded until the project confirms.
2. **One deal per slot.** A campaign of N creators is N deals, each with its own TapeOut circuit and container. The setup fee for every slot is shown and paid up front.
3. **Claim link** (`#/c/<campaign>`). Slots can be pre-assigned to a handle or left open. A creator connects a wallet, enters an X handle and takes one open slot: one slot per wallet and per handle per campaign. A claim with no accepted post within 72 hours lapses and the slot reopens. The project can revoke a claim that has no post yet.
4. **Post and verify.** The creator posts and submits the link. The verifier signs only if the post's author is the claimed handle and the terms are met on both sources.
5. **Payout.** On the payout date the verifier rechecks the post live and signs; `claimTranche` releases the money, less 2.5%. A JSON receipt is written into the deal's container.

**Optional: pay in stages.** A deal can split its payout into up to three dated stages (for example 50/30/20 at 30, 60 and 90 days). Each stage needs its own fresh recheck. A failed recheck, or a stage left unclaimed for 3 days after its date, refunds the unreleased amount with no fee; stages already paid stay paid.

## How it uses TapeOut / X Layer

| TapeOut feature | What Nailpost does with it |
| --- | --- |
| Own processor (`createCPU`, BEM deploy fee) | A dedicated Nailpost processor (NAIL), so every deal and the site get `*.2.<processor>.tape` names |
| NAND transistors + circuit tape-out | Each deal tapes out its own 1-gate circuit; the escrow holds the circuit NFT |
| Opener / ERC-6551 container | Each deal's funds sit in that circuit's container, not in the escrow contract |
| Container `execute` | Payouts and refunds are pulled out of the container by the escrow (the circuit holder); nobody else can move them |
| SiteRegistry (DeWEB) | Each deal writes `/payout-N.json` for a partial payout and `/receipt.json` when it settles, into its own container |
| `.tape` naming / TapeKit gateway | Deal pages link to `<id>-2-<processor>.tapekit.org/receipt.json` |

## Demo mode

The hosted site runs with `VITE_DEMO=1`. A banner says it is a demo and that no funds move, and lets you switch between the project and creator views. Two seeded campaigns show a paid deal, a refunded deal, a live deal with a payout due, a staged deal and open slots. You can draft a campaign in the chat, fund it with simulated money, claim a slot, submit a post, skip the clock to a payout date, and release or refund. State stays in this browser tab (`sessionStorage`). There is no fake chain and no mainnet transaction.

Build it locally: `cd app && VITE_DEMO=1 npm run build && npm run preview`.

## Campaign chat function

`api/parse.mjs` is a Vercel function: `POST /api/parse {text}` returns `{source: "gemini" | "fallback", draft, errors, spans}`.

- The Gemini key is read from `GEMINI_API_KEY` in the Vercel environment. It never reaches the browser and is never logged. `GEMINI_MODEL` overrides the model (default `gemini-3.5-flash-lite`).
- Rate limits per instance: 6 requests a minute and 60 a day per IP, 60 a minute overall.
- The model's answer is checked against the sentence: handles, wallets, link, tag and required text that do not appear in it are dropped, then the draft is validated again. Any failure falls back to the regex parser.

## Run on a local fork of X Layer

You need Foundry (`anvil`, `forge`) and Node 22. This talks to a local fork only. It does not send mainnet transactions.

```sh
anvil --fork-url https://rpc.xlayer.tech --port 8546 --chain-id 196
(cd contracts && forge test --fork-url http://127.0.0.1:8546)
node scripts/fork-setup.mjs          # processor, escrow, NAND stock, test balances -> .fork/deploy.json
node scripts/sync-app.mjs            # ABI + public addresses into app/ and verifier/
node scripts/gen-selectors.mjs       # function, event and error selectors -> app/src/lib/sel.ts
node scripts/e2e.mjs                 # one campaign end to end with a real public post
(cd verifier && npm test && npm start)
node --test api/parse.test.mjs
(cd app && npm test && VITE_DEMO=0 npm run build && npm run preview)
```

The verifier key is generated into `.fork/verifier.key` (mode 600) and is never printed. `.fork/` is git-ignored.

## Layout

- `contracts/`: `DealEscrow.sol` (Foundry). Campaigns, open slots and claims, dated payouts, EIP-712 attestations (domain `Nailpost`, version `2`), timeouts, a setup fee per slot plus a 2.5% platform fee on payouts only, pause (refunds still work). 27 fork tests.
- `verifier/`: Node service that checks a post on X syndication and FxTwitter and signs. `/attest?kind=post|tranche|check`: `post` accepts a new post, `tranche` rechecks it live before a payout, `check` signs a refund if the post is gone. 12 tests. Ready to host but not deployed.
- `api/`: the campaign chat function and its tests.
- `app/`: static Vite + React UI. OKX Wallet or any EIP-1193 wallet on a live deploy; demo mode on the public site.
- `scripts/`: fork deploy, end-to-end run, selector generation, DeWEB upload.
- `docs/`: launch checklist, the campaign plan, demo video script, draft form answers. Do not submit or deploy to mainnet until that is approved.
