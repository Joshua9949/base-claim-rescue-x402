// Claim Rescue x402 seller for Base — POST /rescue/scan, $0.005 USDC/scan.
// Built by Joshua.
//
// Default: Base Sepolia testnet (eip155:84532) via the x402.org testnet
// facilitator — no keys needed. Mainnet (eip155:8453) is OFF unless
// X402_NETWORK=mainnet AND ALLOW_MAINNET=true AND CDP API keys are set
// (CDP facilitator https://api.cdp.coinbase.com/platform/v2/x402, JWT auth
// per request; keys from portal.cdp.coinbase.com — Joshua's login).
//
// USDC (Circle, verified 2026-12-22 developers.circle.com):
//   Base mainnet  0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913
//   Base Sepolia  0x036CbD53842c5426634e7929541eC2318f3dCF7e
// Payout: Joshua's address below. Buyer signs EIP-3009, facilitator
// settles onchain and pays gas; seller needs no ETH to receive.
//
// Builder Code (ERC-8021 schema 2): when BUILDER_CODE=bc_... is set, the
// route declares the x402 "builder-code" extension with info.a = code.
// The client echoes `a`, the facilitator CBOR-encodes {a,w,s} and appends
// the schema-2 suffix to the settlement tx calldata, so Base attributes
// each paid scan to the app. Same code as the game — one Builder Code.
import express from "express";
import { createSign, createPrivateKey, randomBytes } from "node:crypto";
import { x402ResourceServer, HTTPFacilitatorClient } from "@x402/core/server";
import { x402HTTPResourceServer } from "@x402/core/http";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { validateBody, scanAddresses } from "./scan.js";

const PORT = process.env.PORT || 4022;
const SELLER = process.env.SELLER_WALLET_ADDRESS || "0x64359a9dE7d4836BBAD0FB9EB0A21231d70DD741";
if (!/^0x[0-9a-fA-F]{40}$/.test(SELLER)) { console.error("SELLER_WALLET_ADDRESS invalid"); process.exit(1); }
const BUILDER_CODE = process.env.BUILDER_CODE || "bc_bki6omsm";
if (BUILDER_CODE && !/^bc_[a-z0-9]+$/.test(BUILDER_CODE)) { console.error("BUILDER_CODE malformed"); process.exit(1); }

const MAINNET = process.env.X402_NETWORK === "mainnet";
if (MAINNET && process.env.ALLOW_MAINNET !== "true") {
  console.error("FATAL: mainnet requested but ALLOW_MAINNET!=true. Refusing — mainnet needs Joshua's explicit approval.");
  process.exit(1);
}
const NETWORK = MAINNET ? "eip155:8453" : "eip155:84532";
const USDC = MAINNET
  ? "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"
  : "0x036CbD53842c5426634e7929541eC2318f3dCF7e";

// CDP facilitator auth: short-lived EdDSA JWT scoped to method+path,
// signed with the CDP API key secret (base64 Ed25519). Implemented with
// node:crypto so no extra SDK is needed; untested until Joshua's keys exist.
function cdpAuthHeaders() {
  const id = process.env.CDP_API_KEY_ID, secret = process.env.CDP_API_KEY_SECRET;
  if (!id || !secret) { console.error("FATAL: mainnet needs CDP_API_KEY_ID + CDP_API_KEY_SECRET (portal.cdp.coinbase.com)."); process.exit(1); }
  const seed = Buffer.from(secret, "base64").subarray(0, 32);
  const key = createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]), format: "der", type: "pkcs8" });
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const make = (method, path) => {
    const now = Math.floor(Date.now() / 1000);
    const head = b64({ alg: "EdDSA", typ: "JWT", kid: id, nonce: randomBytes(16).toString("hex") });
    const body = b64({ sub: id, iss: "cdp", aud: ["cdp_service"], nbf: now, exp: now + 120, uri: `${method} api.cdp.coinbase.com${path}` });
    const sig = createSign(null).update(`${head}.${body}`).sign(key).toString("base64url");
    return { Authorization: `Bearer ${head}.${body}.${sig}` };
  };
  return async () => ({
    verify: make("POST", "/platform/v2/x402/verify"),
    settle: make("POST", "/platform/v2/x402/settle"),
    supported: make("GET", "/platform/v2/x402/supported"),
  });
}

const facilitator = new HTTPFacilitatorClient(
  MAINNET
    ? { url: "https://api.cdp.coinbase.com/platform/v2/x402", createAuthHeaders: cdpAuthHeaders() }
    : { url: process.env.FACILITATOR_URL || "https://x402.org/facilitator" }
);
const resourceServer = new x402ResourceServer(facilitator).register(NETWORK, new ExactEvmScheme());
const routes = {
  "POST /rescue/scan": {
    accepts: { scheme: "exact", network: NETWORK, payTo: SELLER, price: "$0.005" },
    description: "Claim Rescue scan: unclaimed Merkl rewards + redeemable Polymarket winnings for EVM addresses. Read-only, official claim links only.",
    mimeType: "application/json",
    ...(BUILDER_CODE ? { extensions: { "builder-code": { info: { a: BUILDER_CODE } } } } : {}),
  },
};
const httpServer = new x402HTTPResourceServer(resourceServer, routes);
let initError = null;
try { await httpServer.initialize(); } catch (e) { initError = e; console.error("facilitator initialize failed:", e.message); }

const app = express();
app.use(express.json({ limit: "16kb" }));
app.get("/health", (_req, res) => res.json({
  ok: !initError, service: "claim-rescue-x402-base", network: NETWORK, usdc: USDC,
  price: "$0.005", builderCode: BUILDER_CODE || null,
  facilitator: MAINNET ? "cdp" : "x402.org-testnet",
  ...(initError ? { facilitatorError: String(initError.message) } : {}),
}));
app.get("/rescue/scan/schema", (_req, res) => res.json({
  method: "POST", path: "/rescue/scan", price: "$0.005 USDC", network: NETWORK, asset: USDC, payTo: SELLER,
  payment: "x402 exact (EIP-3009); unpaid request returns 402 with PAYMENT-REQUIRED header",
  request: { addresses: ["0x... (1-10 EVM addresses; zero address rejected pre-payment)"] },
  response: { finds: "array (source, chain, amount, usd|null, counted, verdict, official claimUrl)", totalCountedUsd: "counted finds only", errors: "named partial failures", scannedAt: "ISO timestamp" },
}));

app.post("/rescue/scan", async (req, res) => {
  // Pre-payment validation: malformed bodies get 400 before any payment.
  const v = validateBody(req.body);
  if (v.error) return res.status(400).json({ error: v.error });
  if (initError) return res.status(503).json({ error: "Facilitator unavailable: " + initError.message });
  const adapter = {
    getHeader: (n) => req.get(n), getMethod: () => req.method, getPath: () => req.path,
    getUrl: () => req.originalUrl, getAcceptHeader: () => req.get("accept") || "",
    getUserAgent: () => req.get("user-agent") || "", getQueryParams: () => req.query,
  };
  const ctx = { adapter, path: req.path, method: req.method,
    paymentHeader: req.get("payment-signature") || req.get("x-payment") };
  let result;
  try { result = await httpServer.processHTTPRequest(ctx); }
  catch (e) { console.error("payment processing failed", e); return res.status(500).json({ error: "Payment processing failed." }); }
  if (result.type === "payment-error") {
    for (const [k, val] of Object.entries(result.response.headers || {})) res.set(k, val);
    return res.status(result.response.status).json(result.response.body ?? {});
  }
  if (result.type !== "payment-verified") return res.status(500).json({ error: "Unexpected payment state." });
  try {
    const scan = await scanAddresses(v.addresses);
    const settle = await httpServer.processSettlement(
      result.paymentPayload, result.paymentRequirements, result.declaredExtensions,
      { request: ctx }, undefined, result.beforeHandlerSettlement);
    for (const [k, val] of Object.entries(settle.headers || {})) res.set(k, val);
    if (!settle.success) return res.status(402).json({ error: "Settlement failed: " + (settle.errorReason || "unknown") });
    console.log("paid scan settled", JSON.stringify({ tx: settle.transaction ?? null, network: NETWORK }));
    return res.json(scan);
  } catch (e) {
    console.error("scan/settle failed", e);
    return res.status(500).json({ error: "Scan failed unexpectedly. If payment settled, contact seller with the payment nonce before retrying." });
  }
});
app.use((err, _req, res, _next) => {
  if (err?.type === "entity.parse.failed") return res.status(400).json({ error: "Malformed JSON body." });
  res.status(500).json({ error: "Internal error." });
});
if (!process.env.VERCEL) app.listen(PORT, () => console.log(`claim-rescue x402 (Base) on :${PORT} seller=${SELLER} network=${NETWORK} price=$0.005 builderCode=${BUILDER_CODE || "unset"}`));

export default app;
