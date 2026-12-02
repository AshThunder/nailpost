# Plan: split payouts, AI campaigns, open claim links, UI upgrade

Plan only. Nothing built. Deadline Dec 8 00:59 WAT (about 5.9 days from Dec 2 03:20 WAT).
Still out of scope: mainnet spend, TapeKit upload, form submission, public posts.

## 1. Approved choices

### a. Date-based tranches with live rechecks
- Terms gain a schedule of up to 3 tranches `(at, bps)`, e.g. 50/30/20 at month 1/2/3. Bps sum to 10000. The last date is the campaign end and replaces the single hold window.
- Flow: post accepted (post-ok proof, no payout) -> at each date, anyone asks the verifier to recheck that the post is still live and still meets the terms -> signed `tranche-ok(dealId, index, checkedAt >= at)` -> `claimTranche(dealId, index, sig)` pays the creator.
- Tranches must be paid in order. The 2.5% fee applies to each payout. Rounding dust goes to the last tranche.
- If any recheck fails, `refundOnFail` returns all unreleased tranches to the project with no fee. Released tranches stay paid. If a tranche goes unclaimed 3 days past its date, `refundTimeout` returns the remainder.
- Contract work: Terms schedule, `released` and `nextTranche` on the deal, `claimTranche`, a new EIP-712 type with the index, and a per-tranche receipt.
- Verifier work: a `tranche` kind.

### b. AI campaign chat
- Example input: "$500 for 10 creators over 3 months, post is for X, must contain Y".
- Parsed fields: total, token, slots, per-slot amount, start, end, schedule, link, tag, text, optional handles/wallets.
- Output: an editable draft. Nothing is funded until the project confirms.
- Gemini runs in a Vercel function `/api/parse` using `GEMINI_API_KEY` from Vercel env. It is never in the bundle, never printed, and never touches the NEAR key. It returns a JSON schema, which is re-validated client-side.
- Fallback: a deterministic regex parser (money, counts, durations, quoted text, URLs, @/#), used on timeout, error, or rate limit.
- Validation: slot count of 10 or fewer, at least 1 USDC per slot, bps sum, end after start, handle and address formats.

### c. Campaign = N independent deals
- Confirming funds N deals, one circuit and container each, with sequential txs and a progress list. Setup fee x N is shown up front.
- Campaign grouping uses the shared terms hash and a `campaignId` field on each deal (an event index; no new contract).

### d. Open claim link `#/c/<campaignId>`
- Open slots are funded deals with `kol = 0`.
- To claim, a creator connects a wallet, enters a handle, and signs. `claimSlot(dealId, handle)` binds `msg.sender` and the handle.
- Abuse controls:
  - one slot per wallet and per handle per campaign (on-chain mapping)
  - a claim expires if no post is accepted within 72h, and the slot reopens
  - the verifier requires the post author to equal the claimed handle, so a squatter cannot be paid for someone else's account
  - the project can revoke a claim before a post is accepted, and can pre-assign creators
  - the funds never move on a claim alone
- Default is first come. Project approval is a later toggle.

## 2. UI upgrade

### What we take from HireSyncly (studied Dec 2)
- A large, tight-tracked display hero (about 86px, -4% tracking).
- A calm warm off-white page with very dark ink.
- A thin sticky top nav with one solid primary CTA.
- Small mono eyebrow labels and numbered steps ("01 / 04").
- Big rounded cards with a soft 1px border and generous padding.
- A wide max-width with an airy vertical rhythm.
- Plain, confident copy.

### How Nailpost differs
- **Palette:** HireSyncly uses deep green on cream. Nailpost keeps its own flat palette: ink near-black, paper grey-white, brass accent (`#B8862B`), oxide red for refunds, and a signal green used only for "paid". No gradients and no photo hero.
- **Type:** HireSyncly uses Geist. Nailpost pairs Schibsted Grotesk for display with IBM Plex Sans for body and IBM Plex Mono for amounts and addresses.
- **Shape:** 8px radius with square-cornered buttons, not pills, and no arrow chips.
- **Signature details:**
  - a brass "nail" pin dot on live cards
  - receipt-ticket cards with a dashed tear line
  - the tranche schedule drawn as a dated ruler with pins
  - selected and pressed states as a solid ink fill plus a checkmark
- **Hero:** a typographic hero plus a live receipt card, with no illustration.

### Screens
Landing, Campaign chat to draft, Campaign page (slots, funding progress, share link), Claim page, Deal page (tranche ruler, rechecks), Receipt, Deals list, Creator inbox.

The demo banner stays on every screen. Demo mode simulates the chat (fallback parser plus canned replies), slots, claims, tranche date skips, and receipts.

## 3. Effort
- Contracts and tests: 1.5 days
- Verifier: 0.75 days
- Parser and Gemini: 0.75 days
- Campaign and claim: 1 day
- UI: 1.5 days
- Demo: 0.75 days
- Ship: 0.5 days

The total is about 6.75 days against 5.9 available. Cuts that bring it to about 5 days:
- batch create from the app instead of a contract batch
- 3 tranches max
- no approval mode
- reuse current page components

## 4. Open decisions
1. Should the live demo call real Gemini (cost and abuse; needs a rate limit) or use the fallback only?
2. Is the 72h claim expiry right?
3. Who pays setup fees for open slots: the project, upfront?
4. Is the grace period for unclaimed tranches 3 days?
5. Are the fonts and brass palette approved?
6. Is mainnet still after Dec 8?
