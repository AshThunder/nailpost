# Nailpost verifier

Off-chain bot that checks a promo post on two public X sources and signs an EIP-712 attestation the creator submits on-chain.

The DeWEB app may not be able to fetch this service (the TapeKit gateway blocks off-chain requests by default). In that case the app opens `/attest?format=html` in a new tab and the creator pastes the proof back into Nailpost. Keep that fallback; do not remove it.

## Environment

See `.env.example`. The signing key comes from `VERIFIER_KEY_FILE` (a chmod 600 file) or `VERIFIER_KEY` (a host secret). Never print or commit the key. The fork key at `../.fork/verifier.key` is git-ignored and must not be reused on mainnet.

## Run locally

```sh
# uses .fork/deploy.json and .fork/verifier.key when those env vars are unset
npm start
curl -s localhost:8787/health
```

## Host (do not deploy until Chris approves)

A Dockerfile, `fly.toml` and `render.yaml` are in this folder. The process listens on `PORT` (default 8787). CORS allows `https://*.tapekit.org` and localhost. `/attest` is rate-limited (20 requests per IP per minute by default). `/health` reports the verifier address, escrow, and latest chain time — never the key.
