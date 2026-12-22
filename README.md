# Claim Rescue — x402 seller on Base

Built by Joshua.

One paid endpoint agents need again and again: `POST /rescue/scan`,
**$0.005 USDC per scan**, settled over x402 on Base. Paste EVM
addresses, get back unclaimed Merkl rewards + redeemable Polymarket
winnings with honest counted totals (verified priced finds only) and
official claim links. Read-only — no wallet connect, no signing, ever.

- Unpaid request → `402` + `PAYMENT-REQUIRED` header (accepts: exact,
  Base, USDC, $0.005, payout to Joshua).
- Malformed body / zero address → `400` **before** any payment.
- Buyer signs EIP-3009; the facilitator settles onchain and pays gas.
  The seller needs no ETH to receive USDC.
- Its own Builder Code (separate app, separate account from the game):
  when `BUILDER_CODE=bc_...` is set, the
  route declares the x402 `builder-code` extension (`info.a`), and the
  facilitator appends the ERC-8021 schema-2 suffix to the settlement
  transaction calldata — every paid scan attributed to the app on Base.

## Networks

- Default: **Base Sepolia** `eip155:84532`, USDC
  `0x036CbD53842c5426634e7929541eC2318f3dCF7e`, x402.org testnet
  facilitator (no keys).
- Mainnet `eip155:8453`, USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`,
  CDP facilitator — **off** unless `X402_NETWORK=mainnet`,
  `ALLOW_MAINNET=true`, and CDP API keys are all set. The server refuses
  to start on mainnet without Joshua's explicit approval + his CDP keys
  (portal.cdp.coinbase.com).

Scan logic is the proven Rescue Scan from the Arc seller
(scan.js, unchanged).

## Live proof — Base Sepolia (2026-12-22)

- Builder Code: `bc_bki6omsm` (its own code, separate app/account).
- Paid test passed: unpaid `POST /rescue/scan` → 402; paid $0.005 test
  USDC → 200 scan result (2 finds, honest $0 counted total).
- Settlement tx: [`0x30f38f70…2f2e22`](https://sepolia.basescan.org/tx/0x30f38f70c69580e21f8fa6dc9d67064e97c5e06fd76d85ccaf29e955282f2e22)
  — ERC-8021 schema-2 suffix carrying `bc_bki6omsm` verified in the
  settlement calldata.
- Tests: 14/14 local. Payout address received the 0.005 test USDC.
- Status: **testnet proven, mainnet pending** Joshua's exact-amount
  approval + CDP facilitator keys. Default config is Base Sepolia;
  mainnet refuses to start without all gates set.

Built by Joshua.
