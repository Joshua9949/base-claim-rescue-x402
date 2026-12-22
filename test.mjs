// Local tests: health, schema, 400 pre-payment, unpaid -> 402 accepts.
// Spawns server.js on a scratch port (Base Sepolia config, no keys).
import { spawn } from "node:child_process";
const PORT = 4029;
const env = { ...process.env, PORT: String(PORT), BUILDER_CODE: "bc_testcode1" };
delete env.X402_NETWORK; delete env.ALLOW_MAINNET;
const srv = spawn("node", ["server.js"], { env, cwd: new URL(".", import.meta.url).pathname });
let out = ""; srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
const base = `http://127.0.0.1:${PORT}`;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => { cond ? pass++ : fail++; console.log((cond ? "PASS" : "FAIL"), name, extra); };
try {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + "/health")).ok) break; } catch {} await new Promise((r) => setTimeout(r, 300)); }
  const health = await (await fetch(base + "/health")).json();
  check("health ok", health.ok === true, JSON.stringify(health));
  check("health network Base Sepolia", health.network === "eip155:84532");
  check("health USDC Base Sepolia", health.usdc === "0x036CbD53842c5426634e7929541eC2318f3dCF7e");
  const schema = await (await fetch(base + "/rescue/scan/schema")).json();
  check("schema price/payTo", schema.price === "$0.005 USDC" && schema.payTo === "0x64359a9dE7d4836BBAD0FB9EB0A21231d70DD741");

  const post = (body) => fetch(base + "/rescue/scan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  check("malformed body -> 400", (await post({})).status === 400);
  check("zero address -> 400 pre-payment", (await post({ addresses: ["0x0000000000000000000000000000000000000000"] })).status === 400);
  check("empty addresses -> 400", (await post({ addresses: [] })).status === 400);

  const unpaid = await post({ addresses: ["0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"] });
  check("unpaid -> 402", unpaid.status === 402, "status " + unpaid.status);
  const hdr = unpaid.headers.get("payment-required");
  check("PAYMENT-REQUIRED header present", !!hdr);
  if (hdr) {
    const req = JSON.parse(Buffer.from(hdr, "base64").toString());
    const a = req.accepts?.[0] || {};
    console.log("accepts:", JSON.stringify(a), "extensions:", JSON.stringify(req.extensions || null));
    check("accepts network eip155:84532", a.network === "eip155:84532");
    check("accepts amount 5000 ($0.005)", String(a.amount ?? a.maxAmountRequired) === "5000");
    check("accepts asset Base Sepolia USDC", (a.asset || "").toLowerCase() === "0x036cbd53842c5426634e7929541ec2318f3dcf7e");
    check("accepts payTo Joshua", (a.payTo || "").toLowerCase() === "0x64359a9de7d4836bbad0fb9eb0a21231d70dd741");
    check("builder-code extension declared", JSON.stringify(req.extensions || {}).includes("bc_testcode1"));
  }
} finally {
  srv.kill();
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) console.log("server output:\n" + out);
  process.exit(fail ? 1 : 0);
}
