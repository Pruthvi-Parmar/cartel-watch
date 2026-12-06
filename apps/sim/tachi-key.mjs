// Create (once) and inspect the Tachi Signet key used by `npm run demo:tachi`.
// Prints ONLY public data: x-only pubkey, EVM address, spendable sats, and free simulations of
// both contract deploys on Signet (evmCall commits nothing and needs no funds).
//   node apps/sim/tachi-key.mjs          create the key if missing, then show status
import { existsSync, writeFileSync, chmodSync, mkdirSync } from "node:fs";
import path from "node:path";
import { schnorr } from "@noble/curves/secp256k1.js";
import { TachiClient, evmAddressFromPubKey } from "@tachibtc/tachi-sdk-ts";
import { encodeDeployData, parseEther } from "viem";
import { KEY_FILE, TACHI_SIGNET_RPC, loadTachiKey } from "./tachi.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

if (!existsSync(KEY_FILE)) {
  mkdirSync(path.dirname(KEY_FILE), { recursive: true });
  const sk = schnorr.utils.randomSecretKey();
  const pub = Buffer.from(schnorr.getPublicKey(sk)).toString("hex");
  writeFileSync(KEY_FILE, JSON.stringify({
    network: "tachi-signet", note: "TESTNET ONLY. Never commit.",
    privateKeyHex: Buffer.from(sk).toString("hex"), xOnlyPubKey: pub, evmAddress: evmAddressFromPubKey(pub),
  }, null, 2));
  chmodSync(KEY_FILE, 0o600);
  console.log(`Created ${KEY_FILE} (gitignored)`);
}

const key = loadTachiKey();
const pub = Buffer.from(schnorr.getPublicKey(Uint8Array.from(Buffer.from(key.privateKeyHex, "hex")))).toString("hex");
const me = evmAddressFromPubKey(pub);
const client = new TachiClient({ baseUrl: TACHI_SIGNET_RPC });

console.log(`Tachi Signet  ${TACHI_SIGNET_RPC}  (health: ${(await client.getHealth()).status})`);
console.log(`x-only pubkey ${pub}   <- VTXOs must be owned by this key`);
console.log(`EVM address   ${me}   <- msg.sender for deploys and calls`);

const { vtxos } = await client.getAddressVtxos(pub);
const spendable = vtxos.filter((v) => !v.spent && !v.locked);
const sats = spendable.reduce((s, v) => s + v.amount, 0);
console.log(`Spendable     ${sats} sats in ${spendable.length} VTXO(s)`);

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const art = (n) => JSON.parse(readFileSync(path.join(ROOT_DIR, "contracts", "out", `${n}.sol`, `${n}.json`), "utf8"));
const bond = art("CWBond"), court = art("CartelCourt");
const simBond = await client.evmCall({ from: me, data: encodeDeployData({ abi: bond.abi, bytecode: bond.bytecode.object, args: [] }) });
const simCourt = await client.evmCall({
  from: me,
  data: encodeDeployData({ abi: court.abi, bytecode: court.bytecode.object, args: [me, me, "0x0000000000000000000000000000000000000001"] }),
});
console.log(`Simulated deploy CWBond      status=${simBond.status} gas=${simBond.gas_used}${simBond.error ? ` error=${simBond.error}` : ""}`);
console.log(`Simulated deploy CartelCourt status=${simCourt.status} gas=${simCourt.gas_used}${simCourt.error ? ` error=${simCourt.error}` : ""}  (cap 1,000,000)`);
// Rough budget for `npm run demo:tachi`: 2 deploys + ~13 calls at gasPrice 1 (1,000 gas = 1 sat),
// plus each tx needs gasLimit/1000 sats free up front (refunded if unused).
console.log(`Budget        demo:tachi needs about 3,000 sats of gas; fund >= 20,000 sats for headroom.`);
void parseEther;
