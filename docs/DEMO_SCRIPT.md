# Nailpost demo video script (under 3 minutes)

> Note (Dec 2026): this script was written for the single-deal UI and needs re-recording. Current routes: `#/new` (campaign chat), `#/campaign/<id>`, `#/c/<id>` (claim link), `#/d/<id>`, `#/r/<id>`, `#/deals`, `#/creator` (creator inbox).

For X Layer TapeOut Accelerate. Official ask: show the problem, the core features, the target users and business model, and how the project uses TapeOut or related tools. Recommended length is no more than three minutes. Target **about 2:30**; hard stop at 2:50 so the file is safely under the cap.

This is a recorded walkthrough, not a slide deck. Record 16:9, browser zoom about 125%, bookmarks and notifications hidden. Narrate live or record audio in one take. No copyrighted music. The first 15 seconds should make the job obvious even on mute (title, then the first screen).

Existing screenshots in `/workspace/nailpost-shots/` are the shot list. Re-record against the live TapeKit URL once it exists; use the fork screens only as a backup and a framing guide.

Spoken length is about 380 words, roughly 2:20–2:30 at a calm pace.

---

## Shot list and narration

### 0:00–0:08 — Title

**Show:** A clean title card: “Nailpost — pay for the post only if it stays up.” No logo animation, no extra lines.

**Say:**
> This is Nailpost. It pays a creator for a promo post on X only if that post stays up.

### 0:08–0:22 — Problem

**Show:** `12-deals-list.png` framing, or the live deals page, already open. Do not linger on an empty marketing screen.

**Say:**
> Brands still pay influencers up front, then hope the post is not deleted the same day. Creators, on the other side, are asked to post before they have seen the money. Both sides are guessing.

### 0:22–0:40 — Solution, in one breath

**Show:** The notice card on the right of the create-deal screen (`02-create-deal-filled.png`): “500 USDC to @handle, for one post, kept up for 24 hours.” Point at the nail-head mark and the terms.

**Say:**
> Nailpost locks the fee in a container that exists only for that deal, on X Layer. A verifier checks the post from two public sources. If the post is still there when the hold window ends, the creator is paid. If it never goes up, or it comes down, the brand is refunded. We take a 2.5% fee only on a successful payout.

### 0:40–1:10 — Create a deal

**Show:** Walk `#/new` (`02-create-deal-filled.png`). Fill handle, wallet, amount, the link, mention, and required text. Hover the setup fee line (0.0926 OKB now, 2.5% later). Click “Lock funds and create deal.” Cut any wallet-spinner wait.

**Say:**
> A project sets the terms: who must post, what the post has to contain, and how long it must stay up. They sign twice — once to allow the token, once to create the deal. The fee moves into the deal’s own TapeOut container, not into our pocket.

### 1:10–1:32 — The locked deal

**Show:** `#/d/1` in the funded state (`04-deal-funded-project-view.png`). Hold on “Where the money is”: the USDC balance, the container address, the circuit name `2.2.468.tape` (use the live name), and the receipt link.

**Say:**
> Here is the deal. The money is sitting in this container. The escrow holds the circuit, so nobody else can move the funds. Each deal gets its own circuit on Nailpost’s processor, and a name like this — two dot 468 dot tape.

### 1:32–1:55 — Creator submits the post

**Show:** `#/creator` (`05-creator-view.png`), then the post field and “Both X sources agree…” (`06-creator-proof-ready.png`). Click “Submit post and start hold.” Then the holding timeline (`07-deal-holding.png`).

**Say:**
> The creator pastes the post. The verifier reads it on X’s syndication feed and on FxTwitter, and signs only if both sources agree the terms are met. That signature starts a hold window. Until it ends, a deleted or edited post can still send the money back.

### 1:55–2:12 — Payout and on-chain receipt

**Show:** Skip the clock (say so out loud if you time-travel on a demo fork). “Release … USDC” (`10-ready-to-release.png`), then the paid page (`11-deal-paid-receipt.png`). Leave the receipt on screen for two beats. Point at the activity line “Receipt written to container.”

**Say:**
> When the window ends, anyone can release the payout. The creator receives the fee minus 2.5%. A receipt is written into the same container, on DeWEB, so the result is public and stays with the deal.

### 2:12–2:22 — The DeWEB fallback, in one cut (optional if tight)

**Show:** The paste-proof panel (`08-proof-fallback-paste.png`) and, if time, the verifier page (`09-verifier-page.png`).

**Say:**
> TapeKit sites usually cannot fetch an off-chain service. If that happens, the creator opens the verifier, copies the proof, and pastes it back. The on-chain path is unchanged.

### 2:22–2:40 — Users, model, and TapeOut

**Show:** Back on the paid deal, or a simple four-line card if you must cut away: “Own processor. Per-deal circuit and container. DeWEB receipt and site. 2.5% on payouts only.”

**Say:**
> Nailpost is for brands and the creators they hire. We reach them through the X Layer and TapeOut community first. The product runs on TapeOut end to end: our own processor, one circuit and ERC-6551 container per deal, a DeWEB site for the app, and a receipt on each settled deal. We are not charging yet; the 2.5% fee is the planned model, and refunds stay free.

### 2:40–2:50 — Close

**Show:** The live TapeKit URL on screen, plus “Thank you.”

**Say:**
> Try it at [LIVE_SITE_URL]. Thanks for watching.

---

## Editing checklist

- [ ] First 15 seconds readable on mute
- [ ] No copyrighted music
- [ ] Wallet waits and “reading from chain” spinners cut
- [ ] Live URL and circuit names, not `localhost`, once mainnet is up
- [ ] Under 3:00; file finished processing on YouTube or Vimeo well before the deadline
- [ ] Public or unlisted only as the form requires; confirm the embed works
- [ ] Do not upload or post this video until Chris approves

## If the live site is not ready

Record the same script against the local fork (`scripts/deweb-serve.mjs` or Vite preview) and keep `/workspace/nailpost-shots` as stills. Say once, briefly, that the recording is from a mainnet fork of X Layer, then continue. Replace with a live-gateway take when step 8 of `LAUNCH.md` is done.
