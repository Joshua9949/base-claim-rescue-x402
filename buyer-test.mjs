// Paid end-to-end x402 test — Base Sepolia ONLY (eip155:84532), $0 real.
// Throwaway buyer key in .env (chmod 600). Never reuse on mainnet.
// Needs >=0.005 Base Sepolia test USDC in buyer (Circle faucet:
// faucet.circle.com, USDC, Base Sepolia, 20/2h, reCAPTCHA).
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { createPublicClient, http, erc20Abi, formatUnits } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { x402Client, x402HTTPClient } from "@x402/core/client";
import { registerExactEvmScheme } from "@x402/evm/exact/client";

const env = Object.fromEntries(readFileSync(new URL("./.env", import.meta.url), "utf8")
  .split("\n").filter(l => l.includes("=") && !l.startsWith("#"))
  .map(l => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));
if (!env.BUYER_PRIVATE_KEY) { console.error("No BUYER_PRIVATE_KEY in .env"); process.exit(1); }
if (!env.BUILDER_CODE) { console.error("No BUILDER_CODE in .env"); process.exit(1); }

const USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const PAYOUT = "0x64359a9dE7d4836BBAD0FB9EB0A21231d70DD741";
const account = privateKeyToAccount(env.BUYER_PRIVATE_KEY);
const pub = createPublicClient({ transport: http("https://sepolia.base.org") });
if (await pub.getChainId() !== 84532) { console.error("RPC not Base Sepolia"); process.exit(1); }
const bal = async a => pub.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [a] });
console.log("buyer:", account.address);
const buyerBefore = await bal(account.address), payoutBefore = await bal(PAYOUT);
console.log("buyer USDC before:", formatUnits(buyerBefore, 6), "| payout USDC before:", formatUnits(payoutBefore, 6));

const port = 4022, base = `http://localhost:${port}`;
const seller = spawn("node", ["server.js"], {
  env: { ...process.env, PORT: String(port), BUILDER_CODE: env.BUILDER_CODE, X402_NETWORK: "testnet", ALLOW_MAINNET: "false" },
  stdio: ["ignore", "pipe", "pipe"],
});
seller.stdout.on("data", d => process.stdout.write("[seller] " + d));
seller.stderr.on("data", d => process.stderr.write("[seller] " + d));
try {
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) { console.log("health:", JSON.stringify(await r.json())); break; } } catch {}
    await new Promise(r => setTimeout(r, 500));
  }
  const body = JSON.stringify({ addresses: ["0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"] });
  const unpaid = await fetch(`${base}/rescue/scan`, { method: "POST", headers: { "content-type": "application/json" }, body });
  console.log("unpaid status:", unpaid.status);
  const prHeader = unpaid.headers.get("payment-required");
  if (!prHeader) { console.error("no PAYMENT-REQUIRED header"); process.exitCode = 3; }
  else {
    const pr = JSON.parse(Buffer.from(prHeader, "base64").toString());
    console.log("payment-required:", JSON.stringify(pr, null, 1));
    if (buyerBefore < 5000n) {
      console.log(`NEEDS_FUNDING: buyer has ${formatUnits(buyerBefore, 6)} test USDC, needs >=0.005. Claim at https://faucet.circle.com (USDC, Base Sepolia) to ${account.address}`);
      process.exitCode = 2;
    } else {
      const client = new x402Client();
      registerExactEvmScheme(client, { signer: account, networks: ["eip155:84532"] });
      const httpClient = new x402HTTPClient(client);
      const payload = await httpClient.createPaymentPayload(pr);
      console.log("payment payload extensions:", JSON.stringify(payload.extensions ?? null));
      const headers = httpClient.encodePaymentSignatureHeader(payload);
      const paid = await fetch(`${base}/rescue/scan`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body });
      console.log("paid status:", paid.status);
      const settleHeader = paid.headers.get("payment-response") || paid.headers.get("x-payment-response");
      if (settleHeader) console.log("settle response:", Buffer.from(settleHeader, "base64").toString());
      const data = await paid.json().catch(() => null);
      console.log("scan finds:", data?.finds?.length, "errors:", JSON.stringify(data?.errors), "totalCountedUsd:", data?.totalCountedUsd);
      console.log("scan body:", JSON.stringify(data).slice(0, 1200));
      if (paid.status !== 200) process.exitCode = 3;
    }
  }
} finally { seller.kill(); }
console.log("buyer USDC after:", formatUnits(await bal(account.address), 6), "| payout USDC after:", formatUnits(await bal(PAYOUT), 6));
