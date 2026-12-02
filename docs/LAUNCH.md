# Nailpost launch checklist

Do not start this until Chris has approved a mainnet spend and funded a **plain EOA** deployer (no contract code, no EIP-7702 delegation). Three of the common Foundry test accounts already carry code on X Layer and will fail NAND mints.

Nothing in this document is permission to send a transaction, deploy, push, post, or submit the form.

**Chain:** X Layer mainnet, chain id 196, gas token OKB.  
**RPC:** `https://rpc.xlayer.tech` (or `https://xlayerrpc.okx.com`).  
**Deadline (provisional):** 7 December 2026, 23:59 UTC, which is 8 December 2026, 00:59 WAT. Recheck the [event page](https://web3.okx.com/xlayer/build-x-series) before sending anything.

## Budget to have on the deployer

Chris's planned fund is about **0.2 OKB + 1 USDC + 0.3 BEM**. That is enough for the work below, with a little headroom, at the fees measured on the fork in December 2026.

| Item | Asset | Amount | Notes |
| --- | --- | --- | --- |
| Processor `createCPU` | BEM | 0.1 | Factory `deployFee`. Paid with `transferFrom`, not `msg.value`. |
| NAND stock (about 50–100 gates) | BEM | ~0.15–0.2 | Confirm `mintPrice()` + `protocolFee()` after the processor exists. Stock once so each deal only pays OKB for tape-out and the container. |
| Site container: tape-out + `open` | OKB | 0.0813 | `TAPEOUT_FEE` 0.0013 + opener `FEE` 0.08 |
| Site upload (DeWEB, current ~397 KB dist) | OKB | ~0.002–0.004 | Fork upload of the larger 876 KB build used 198.6M gas, about 0.004 OKB at the then-current gas price. The shrunk build should cost less. |
| DealEscrow deploy + `setToken` / `stockNand` | OKB | well under 0.01 | L2 gas is cheap relative to protocol fees. |
| One demo deal setup fee | OKB | 0.0926 | 0.0013 tape-out + 0.08 open + 0.0013 reserved for the later `execute` + 0.01 margin, when NAND is in stock. |
| Demo deal principal | USDC | 1 (or more) | Locked in the deal's container. 1 USDC is enough to prove the path. |
| Verifier hosting | USD | host free tier, if it lasts | Fly or Render. Do not put a card on the account unless Chris approves. |

BEM token: call `bem()` on factory `0x1f09DAeFA827f02CBb40967cc91b259763760761`. It has 8 decimals. Buy or source it before deploy day; there is no testnet TapeOut.

The deployer must also hold a little extra OKB for retries. Check `cast code <deployer>` is `0x` on mainnet before the first send.

## Addresses you will record (public)

After deploy, store these in a local file (for example `.fork/mainnet.json` — still git-ignored). Do not put a private key in that file.

- Nailpost processor number, transistors, circuits
- `DealEscrow` address and deploy block
- Verifier address (the public address only)
- Site circuit id, container, `*.tape` name, and `https://<id>-2-<processor>.tapekit.org`
- Fee recipient (treasury)

Known TapeOut system contracts (already live):

- Factory `0x1f09DAeFA827f02CBb40967cc91b259763760761`
- Opener `0x536adD8F30f03b69f6fbF29d425A816A0dC50106`
- SiteRegistry `0xd6EFb7adCc9c83dC4924Ad56f6a8E4e969b9ADB6`
- USDC `0x74b7F16337b8972027F6196A17a631aC6dE26d22`
- USDT `0x1E4a5963aBFD975d8c9021ce480b42188849D41d`
- USDT0 `0x779Ded0c9e1022225f8E0630b35a9b54bE713736`

## Steps

### 1. Make a new verifier key

Generate a fresh key on the box. **Do not reuse `.fork/verifier.key`.** Do not print or commit it.

```sh
python3 - <<'PY'
from pathlib import Path
from eth_account import Account
p = Path.home() / '.nailpost-verifier.key'   # or another chmod-600 path outside git
assert not p.exists(), 'refusing to overwrite'
acct = Account.create()
p.write_text(acct.key.hex())
p.chmod(0o600)
print('verifier address:', acct.address)     # public; fine to record
print('key file:', p, 'mode 600')            # do not print the key
PY
```

Record the address. It goes into the escrow constructor.

### 2. Fund the deployer and confirm it is a plain EOA

Send ~0.2 OKB, ~0.3 BEM, and at least 1 USDC to the deployer. Then:

```sh
cast code $DEPLOYER --rpc-url https://rpc.xlayer.tech    # must be 0x
cast balance $DEPLOYER --rpc-url https://rpc.xlayer.tech
# also check BEM and USDC balances
```

### 3. Create the Nailpost processor

From a machine that has the deployer key (not in git):

```sh
# approve the factory to take 0.1 BEM, then:
# createCPU("Nailpost", "NAIL", "One circuit per paid post. Nailpost deal containers.", 210000, 0)
# record processorNumber = cpuCount() - 1, plus transistors and circuits
```

`createCPU` is not payable. If the price argument is too high the call reverts (`MAX_MINT_PRICE` is 1e12); `0` is the safe mint price for this processor.

### 4. Deploy DealEscrow and stock NAND

Constructor:

```
(transistors, circuits, opener, registry, processorNumber,
 verifier, feeRecipient, platformBps=250,
 setupMargin=0.01 ether, releaseFee=0.0013 ether)
```

Then, as the owner:

1. `setToken` USDC, USDT, USDT0 to `true`.
2. Transfer enough BEM to the escrow.
3. `stockNand(bem, n)` for a stock of 50–100 gates.
4. Confirm `setupFee()` is 0.0926 OKB when stock is non-zero.
5. Note the deploy block (needed for log queries in the app).

`scripts/fork-setup.mjs` is the fork-only version of this flow (it impersonates holders and must not be pointed at mainnet). A mainnet send needs a real key and no `anvil_*` calls.

### 5. Host the verifier

The app is a DeWEB site, so creators may not be able to fetch the verifier directly. Keep the paste-proof fallback. Host the service so `/attest?format=html` can be opened in a new tab.

```sh
cd verifier
# Fly:  fly launch --no-deploy
#        fly secrets set VERIFIER_KEY=... RPC_URL=https://rpc.xlayer.tech ESCROW=0x...
#        fly deploy
# Render: use render.yaml; set VERIFIER_KEY and ESCROW as dashboard secrets.
```

Check `GET /health` returns the verifier address, the escrow, and a chain time, and never a key. From a browser origin on `*.tapekit.org`, `GET /attest` must include CORS headers. From a random origin, it must not.

### 6. Build the UI against mainnet

```sh
# write a deploy file that contains only public fields (no keys), then:
APP_RPC=https://rpc.xlayer.tech VERIFIER_URL=https://<your-verifier-host> APP_NETWORK='X Layer' node scripts/sync-app.mjs
cd app && npm run build
```

Confirm `app/src/generated/deploy.json` has the live escrow, processor number, deploy block, and verifier URL. It is git-ignored.

### 7. Publish the site to DeWEB

`scripts/deweb-upload.mjs` currently talks to the local fork and will fund an anvil account. For mainnet, use the same SiteRegistry calls from the deployer (the site's circuit holder):

1. Mint one NAND on the Nailpost processor, `tapeout` the 1-gate netlist `0x00000002000002`, `open` the container (0.08 OKB).
2. `putFile` / `appendChunk` every file under `app/dist` (24,000-byte chunks, sha256 of the full file). Skip `.woff` if any remain; `.woff2` is enough.
3. `setFallback(container, "/index.html")`.
4. Read each file back and check the hash.
5. Record `<circuitId>.2.<processor>.tape` and `https://<circuitId>-2-<processor>.tapekit.org`.

The publisher wallet must be a plain EOA, same reason as step 2.

### 8. TapeKit gateway tests

Do these on the real gateway, not the local `scripts/deweb-serve.mjs` stand-in.

1. Open `https://<id>-2-<processor>.tapekit.org/` and `.../index.html`. The title should be "Nailpost: pay for posts that stay up".
2. Confirm JS, CSS, favicon, and the Bricolage Grotesque, Hanken Grotesk and JetBrains Mono `.woff2` files return 200. A hard refresh should still work (relative `./` asset paths).
3. Deep links: `#/new`, `#/deals`, `#/creator`, and later `#/campaign/1`, `#/c/1`, `#/d/1`, `#/r/1`.
4. In a clean profile, connect OKX Wallet (or any EIP-1193 wallet). The app should ask to switch to / add X Layer (chain 196).
5. From the project wallet, create a 1 USDC deal with a real public post's terms. Confirm the container's USDC balance is the principal and the circuit name is `<n>.2.<processor>.tape`.
6. From the creator wallet, paste the post link, check it, and submit the proof. If the gateway blocks the verifier fetch, the paste box and "Open verifier" link must appear; complete the path by pasting.
7. On the payout date (or a near date you set for the demo), recheck and claim the payout. Confirm the creator is paid net of 2.5%, the treasury received the fee, the container is empty, and `/receipt.json` is readable at `https://<dealCircuit>-2-<processor>.tapekit.org/receipt.json`.
8. Optionally run the timeout refund on a second deal that never gets a post.
9. Walk the same flow on a phone-width window.

If the gateway caches an old site, wait and re-check with a cache-busting query only if the gateway allows it; the on-chain files are the source of truth.

### 9. Record the demo and draft the form

Use `docs/DEMO_SCRIPT.md` and `docs/SUBMISSION.md`. Fill the placeholders with the live URL and addresses. Do not upload the video, make the repo public, or submit the Google Form until Chris approves that specific action.

## If something reverts

- `createCPU` with a value: it is not payable. Pay the BEM fee with `approve`.
- `price too high`: use mint price `0`.
- `ERC1155InvalidReceiver`: the deployer has contract code. Use a plain EOA.
- `ProtocolFeeTooLow` on container `execute`: the reserved 0.0013 OKB was not sent as `msg.value`. The contract does this itself on claim/refund; do not drain `reservedOkb` with `withdrawOkb`.
- Receipt missing after a payout: the caller must send enough gas; the contract reverts `LowGas` rather than settling without a receipt.

## After launch, leave running

- The verifier process (and its secret).
- The DeWEB site and the escrow owner key, offline.
- The fork demo in `/workspace/nailpost-shots` as a backup if the gateway is slow on judging day.
