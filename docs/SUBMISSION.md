# Nailpost — Google Form draft (do not submit)

X Layer TapeOut Accelerate. Official form: https://forms.gle/EoDNbxQ65dev1wFd9  
Event page: https://web3.okx.com/xlayer/build-x-series

The form itself sits behind a Google account, so the exact field labels could not be confirmed in this pass. The answers below follow the published requirements: a project description that covers the product, target users and how to reach them, the revenue model, and why users would pay and stay; an access link for the app; the TapeOut features used; and, for circuits, the processor and circuit identifiers. A demo video of three minutes or less is recommended.

**Do not submit this form, publish the repo, or post the video until Chris approves that specific action.**

Replace every placeholder in square brackets after mainnet deploy.

---

## Project name

Nailpost

## One-line summary (if asked)

Escrow for paid posts on X: the fee is locked in a TapeOut container and released only if the post stays up.

## Project description

Paste this as the main description. It is written to hit the official brief in one block.

Nailpost is an escrow for paid promotional posts on X, built on X Layer and TapeOut.

A brand (or its agency) locks a stablecoin fee for one post. The fee does not sit in Nailpost’s wallet. Creating the deal tapes out a circuit on Nailpost’s own processor, opens that circuit’s ERC-6551 container, and moves the fee into the container. Only the escrow, which holds the circuit, can move the funds.

A campaign is written as one sentence in a chat, drafted server-side, checked field by field, and funded only when the project confirms; each creator slot becomes its own deal. Slots can be pre-assigned or taken through a single claim link (one per wallet and per handle; an unused claim lapses after 72 hours). The creator posts, then pastes the link into Nailpost. An off-chain verifier reads the post from two public sources (X syndication and FxTwitter) and signs an EIP-712 attestation only when both agree that the author is the claimed handle and the terms are met. On the payout date the verifier rechecks the post live; if it is still up, the creator receives the fee minus a 2.5% platform fee and a JSON receipt is written into the same container, on DeWEB. If the post never comes, misses the terms, or is gone at the recheck, the project gets the unreleased money back with no fee. A deal can optionally pay in up to three dated stages, each with its own recheck.

The interface is a static DeWEB site, also published from a circuit on the same processor, so the app and the receipts live next to the funds. The site reads the chain directly. Because the TapeKit gateway may block off-chain fetches, the creator can open the verifier in a new tab and paste the proof back into the app.

Nailpost is a new project built during this event. It is not generating revenue yet.

## Target users and how we reach them

Two sides of the same deal:

1. **Brands and marketing teams** who pay creators for a post and want the post to remain public for an agreed time. This includes teams already active in the X Layer and OKX ecosystems.
2. **Creators (KOLs)** who will post for a fee and want that fee locked before they publish.

We would reach the first users through the TapeOut and X Layer builder community, through creators who already talk about X Layer, and later through agencies that run paid X campaigns. The first deals can be small, public, and used as their own proof — each settled deal leaves a receipt at a `*.tape` URL.

## Revenue model and why users would pay and keep using it

The planned model is a **2.5% platform fee, taken only when a payout succeeds**, plus a flat OKB setup fee that covers the TapeOut costs of the deal (circuit tape-out, opening the container, and the later container call). The setup fee is paid when the deal is created. There is no platform fee on refunds.

Brands would pay because they no longer have to trust the creator or an agency to hold the money, and because a deleted post can still return the funds during the hold. Creators would accept it because the fee is already locked in a container they can inspect, on a circuit they can name, before they post. They would keep using it if the check is predictable (two public sources, a visible proof) and settlement is automatic once the window ends.

We are not charging this fee on mainnet until the product is live and Chris decides to turn it on; the 2.5% figure is what the contract is configured to take.

## TapeOut features used

These are load-bearing. If you removed them, the product would not run.

| Feature | How Nailpost uses it |
| --- | --- |
| Own processor (`createCPU`, paid in BEM) | A dedicated Nailpost processor (symbol NAIL), so every deal and the site have `*.2.<processor>.tape` names. |
| NAND transistors and circuit tape-out | Each deal tapes out its own one-gate circuit. The escrow holds the circuit NFT. |
| Opener / ERC-6551 container | Each deal’s funds sit in that circuit’s container, not in the escrow contract. |
| Container `execute` | Payouts and refunds are pulled from the container by the escrow (the circuit holder). Nobody else can move the funds. |
| SiteRegistry (DeWEB) | Every settled deal writes `/receipt.json` into its own container. The app is published as a DeWEB site (`putFile` / `appendChunk` / `setFallback`). |
| `.tape` names and the TapeKit gateway | Deal pages link to `<id>-2-<processor>.tapekit.org/receipt.json`. The app is served at the site’s gateway URL. |

We do not use TapeCode, FabX, or TapeSend. They were not needed for this product. Interfaces and the X check run off-chain; the rules, the funds, and the receipts are on-chain.

## Access link (website / app)

[LIVE_SITE_URL]

Example of the shape, once published: `https://[SITE_CIRCUIT_ID]-2-[PROCESSOR].tapekit.org/`

The site is a static build. Use a wallet on X Layer (OKX Wallet or any EIP-1193 wallet) to create a deal or submit a post. Anyone can read deals without connecting.

## Processor, contracts, and circuit IDs

- X Layer chain id: `196`
- Nailpost processor number: `[PROCESSOR]`
- Transistors: `[TRANSISTORS]`
- Circuits: `[CIRCUITS]`
- DealEscrow: `[ESCROW]`
- Site circuit: `[SITE_CIRCUIT_ID]` (name `[SITE_CIRCUIT_ID].2.[PROCESSOR].tape`)
- Site container: `[SITE_CONTAINER]`
- Verifier (public address only): `[VERIFIER_ADDRESS]`
- Verifier URL: `[VERIFIER_URL]`
- Fee recipient: `[TREASURY]`
- Deployer (public address): `[DEPLOYER]`

Known system contracts used as-is: factory `0x1f09DAeFA827f02CBb40967cc91b259763760761`, opener `0x536adD8F30f03b69f6fbF29d425A816A0dC50106`, SiteRegistry `0xd6EFb7adCc9c83dC4924Ad56f6a8E4e969b9ADB6`. Allowed fee tokens include USDC `0x74b7F16337b8972027F6196A17a631aC6dE26d22`.

Each new deal adds a circuit id on the same processor. After a demo deal, add: demo deal `#1` circuit `[DEMO_CIRCUIT_ID].2.[PROCESSOR].tape`, receipt at `https://[DEMO_CIRCUIT_ID]-2-[PROCESSOR].tapekit.org/receipt.json`.

## Demo video

[DEMO_VIDEO_URL]

Script: `docs/DEMO_SCRIPT.md`. Length is under three minutes. Do not upload until Chris approves.

## Team

Solo. Chris Gold.

## Existing project? What was added during the event

This is a new project, started for this hackathon. Nothing was reused from a prior production repo. Work completed during the event includes the escrow contract, the dual-source verifier, the DeWEB app, and the fork end-to-end path.

## Anything else (if there is a free-text box)

A complete happy path has been run on a local fork of X Layer mainnet, including a real public X post, a third-party claim, a timeout refund, and an upload of the UI into a SiteRegistry container. Mainnet addresses and the live TapeKit URL will be this entry once deploy is approved: [LIVE_SITE_URL].

---

## After the live deploy, fill this table and paste into the form

| Placeholder | Value |
| --- | --- |
| `[LIVE_SITE_URL]` | |
| `[PROCESSOR]` | |
| `[TRANSISTORS]` | |
| `[CIRCUITS]` | |
| `[ESCROW]` | |
| `[SITE_CIRCUIT_ID]` | |
| `[SITE_CONTAINER]` | |
| `[VERIFIER_ADDRESS]` | |
| `[VERIFIER_URL]` | |
| `[TREASURY]` | |
| `[DEPLOYER]` | |
| `[DEMO_CIRCUIT_ID]` | |
| `[DEMO_VIDEO_URL]` | |
