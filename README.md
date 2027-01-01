# Tangara Web Wallet & AI Agent Dashboard

A dark-mode, quantum-safe web wallet for the local Tangara devnet, built with
Next.js (App Router) and `@aptos-labs/ts-sdk`.

- **Post-quantum accounts** — every signer (owner, agent session key, gas-station
  sponsor) uses **SLH-DSA-SHA2-128s SingleKey** accounts, the only transaction
  authenticator accepted by the local Tangara node.
- **Gasless UX** — the gas station (`/api/sponsor`) co-signs as fee payer with a
  server-side sponsor key that is auto-funded from the local faucet.
- **AI agent guardrails** — register a delegated session key with per-tx limits,
  a daily budget cap and a module allowlist (`0x1::enshrined_clob`,
  `0x1::enshrined_lending`), monitored live from `0x1::agent_account::AgentAccount`.
- **Kill switch** — one-click owner-signed `0x1::agent_account::revoke_agent`,
  submitted through the sponsored gas station.
- **Trade simulator** — verifies a valid agent transfer on-chain and demonstrates
  the protocol rejecting an oversized transfer in the agent prologue.
- **Wallet** — Google Keyless login (OIDC + ZK proof) and a one-click
  **Quick Local Dev Account** (SLH-DSA keypair + 10 TGR auto-mint), live TGR
  balance, 1-click faucet (+5 TGR), address copy and the TGR hard cap
  (`0x1::aptos_coin::max_supply`).

## Prerequisites

1. Local Tangara node with faucet running:

   ```bash
   aptos node run-local-testnet --with-faucet --force-restart --assume-yes
   ```

   Fullnode: `http://localhost:8080/v1` · Faucet: `http://localhost:8081` ·
   Chain id `4`.

2. Node.js 22+ and dependencies installed (`npm install`).

## Run

```bash
npm run dev
# open http://localhost:3000
```

Production build:

```bash
npm run build
npm run start
```

## Environment variables

All optional for localnet — sensible defaults are used.

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_FULLNODE_URL` | Fullnode REST URL (default `http://localhost:8080/v1`) |
| `NEXT_PUBLIC_FAUCET_URL` | Faucet URL (default `http://localhost:8081`) |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Google OAuth Web client ID for Keyless login (redirect URI: `http://localhost:3000/`) |
| `NEXT_PUBLIC_PEPPER_API` / `NEXT_PUBLIC_PROVER_API` | Optional Keyless pepper/prover service overrides |
| `TANGARA_SPONSOR_PRIVATE_KEY` | AIP-80 SLH-DSA private key for the gas station. If unset, a key is generated and persisted to `.data/sponsor-key.txt` (git-ignored). |

> The local devnet enforces SLH-DSA SingleKey transaction auth, so Google
> Keyless accounts can hold funds but on-chain agent actions need a SLH-DSA
> account (Quick Local Dev Account).

## Architecture

- `src/lib/tangara.ts` — Aptos client config (`Network.LOCAL`, chain id 4), TGR
  helpers (`0x1::coin::balance`, `0x1::aptos_coin::max_supply`,
  `0x1::agent_account::AgentAccount`), SLH-DSA account helpers, faucet wrapper,
  sponsor/guardrail types and client-side guardrail math.
- `src/app/api/faucet/route.ts` — `POST { address, amountTgr }` proxy to the
  local faucet, waits for confirmation.
- `src/app/api/sponsor/route.ts` — `GET` sponsor info; `POST` gas station:
  deserializes the sender-signed `SimpleTransaction` or
  `MultiAgentTransaction`, verifies it is fee-payer sponsored, auto-funds the
  sponsor if low, signs as fee payer and submits.
- `src/components/WalletProvider.tsx` — wallet session, Keyless OAuth callback,
  balance/ledger/supply polling and activity log.
- `src/components/WalletConnect.tsx` — Google Keyless + Quick Local Dev Account
  flows, quantum-safe badge, address, balance, faucet and hard cap.
- `src/components/AgentDashboard.tsx` — agent session key, guardrail form,
  register/update/revoke transactions, live monitor and trade simulator.
- `src/components/ActivityLog.tsx`, `Header.tsx`, `CopyButton.tsx` — supporting UI.
- `src/app/page.tsx` — dashboard layout and protocol facts.

## How guardrails are enforced

The protocol charges `transfer_amount + gas_unit_price * max_gas_units` against
both `max_spend_per_tx` and the daily budget (`spent_today`), even when the
gas station pays the fee. Transactions are built with a `1.1 TGR` gas reserve
(`maxGasAmount: 1_100_000`, `gasUnitPrice: 100`), so a valid `2 TGR` transfer
records `3.1 TGR` of spend. Oversized transfers are rejected during the agent
prologue (`EMAX_SPEND_PER_TX_EXCEEDED` / `EDAILY_SPEND_LIMIT_EXCEEDED`); the
node surfaces this as VM error `2015`
(`UNEXPECTED_ERROR_FROM_KNOWN_MOVE_FUNCTION`), which the UI maps back to the
specific guardrail code and displays alongside the raw node error.
