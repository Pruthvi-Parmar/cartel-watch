// CartelCourt on the Hedera testnet EVM (via the Hashio JSON-RPC relay) and the
// HCS price tape (Hedera Consensus Service via @hashgraph/sdk).
//
// Credentials come from .env (never committed): HEDERA_OPERATOR_ID, HEDERA_OPERATOR_KEY (ECDSA).
// One funded operator key acts as deployer, guardian AND watchdog on testnet. Seller and pool
// addresses are placeholders that never sign anything.
import { readFileSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient, createWalletClient, http } from "viem";
import { privateKeyToAccount, mnemonicToAccount } from "viem/accounts";
import { hederaTestnet } from "viem/chains";
import { AnvilChain, ROLES } from "./chain.mjs";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const HASHIO_TESTNET = "https://testnet.hashio.io/api";
export const hashscan = {
  tx: (h) => `https://hashscan.io/testnet/transaction/${h}`,
  contract: (a) => `https://hashscan.io/testnet/contract/${a}`,
  topic: (t) => `https://hashscan.io/testnet/topic/${t}`,
  account: (a) => `https://hashscan.io/testnet/account/${a}`,
};

/** Minimal .env reader (no dependency). Values are never logged. */
export function loadEnv(file = path.join(ROOT_DIR, ".env")) {
  if (!existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    out[m[1]] = m[2].replace(/^["']|["']$/g, "").trim();
  }
  return out;
}

/** Accepts a raw 32-byte hex key (with or without 0x) or a DER-encoded ECDSA key; returns raw hex without 0x. */
export function rawEcdsaHex(key) {
  let k = key.trim().replace(/^0x/i, "");
  if (k.length > 64 && k.startsWith("30")) k = k.slice(-64); // DER: the private key is the trailing 32 bytes
  if (!/^[0-9a-fA-F]{64}$/.test(k)) throw new Error("HEDERA_OPERATOR_KEY is not a 32-byte ECDSA hex key");
  return k.toLowerCase();
}

// Placeholder addresses for sellers and the compensation pool (anvil's PUBLIC dev mnemonic,
// used only as distinct addresses here; nothing on testnet is signed with them).
const placeholder = (label) => mnemonicToAccount("test test test test test test test test test test test junk", { addressIndex: ROLES[label] }).address;

export class HederaChain extends AnvilChain {
  constructor(operatorKeyHex, root, log = () => {}) {
    super(HASHIO_TESTNET, root, log);
    this.kind = "hedera";
    const account = privateKeyToAccount(`0x${operatorKeyHex}`);
    this.operator = account;
    const transport = http(HASHIO_TESTNET, { retryCount: 3, timeout: 60_000 });
    this.pub = createPublicClient({ chain: hederaTestnet, transport, pollingInterval: 1_500 });
    const wallet = createWalletClient({ account, chain: hederaTestnet, transport });
    this.wallet = () => wallet;
    this.addr = (label) => (label === "guardian" || label === "watchdog" ? account.address : placeholder(label));
  }

  // Explicit gas limits: Hedera charges at least 80% of the limit, so keep them modest but safe.
  async send(role, address, abi, functionName, args, what) {
    const hash = await this.wallet(role).writeContract({ address, abi, functionName, args, gas: 400_000n });
    const receipt = await this.pub.waitForTransactionReceipt({ hash, timeout: 120_000 });
    if (receipt.status !== "success") throw new Error(`${what} reverted (${hashscan.tx(hash)})`);
    this.txs.push({ what, hash, gas: receipt.gasUsed });
    return { hash, receipt };
  }

  async deploy(role, name, args) {
    const file = path.join(ROOT_DIR, "contracts", "out", `${name}.sol`, `${name}.json`);
    if (!existsSync(file)) execSync("forge build", { cwd: path.join(ROOT_DIR, "contracts"), stdio: "ignore" });
    const j = JSON.parse(readFileSync(file, "utf8"));
    const abi = j.abi, bytecode = j.bytecode.object;
    const hash = await this.wallet(role).deployContract({ abi, bytecode, args, gas: 2_500_000n });
    const receipt = await this.pub.waitForTransactionReceipt({ hash, timeout: 120_000 });
    if (receipt.status !== "success") throw new Error(`deploy ${name} failed (${hashscan.tx(hash)})`);
    this.txs.push({ what: `deploy ${name}`, hash, gas: receipt.gasUsed });
    return { address: receipt.contractAddress, abi, hash, gas: receipt.gasUsed };
  }

  async expectRevert(role, functionName, args) {
    const account = this.addr(role);
    try {
      await this.pub.simulateContract({ account, address: this.court.address, abi: this.court.abi, functionName, args });
      return { reverted: false };
    } catch (e) {
      const r = e.walk?.((x) => x?.name === "ContractFunctionRevertedError");
      if (r?.data?.errorName) return { reverted: true, error: r.data.errorName, args: r.data.args };
      return { reverted: true, error: e.shortMessage ?? String(e) };
    }
  }
}

/** HCS price tape: one topic, one JSON message per round (plus the watchdog's verdict). */
export async function createTape({ operatorId, operatorKeyHex, memo }) {
  const { Client, AccountId, PrivateKey, TopicCreateTransaction, TopicMessageSubmitTransaction } = await import("@hashgraph/sdk");
  const client = Client.forTestnet().setOperator(AccountId.fromString(operatorId), PrivateKey.fromStringECDSA(operatorKeyHex));
  const created = await new TopicCreateTransaction().setTopicMemo(memo).execute(client);
  const receipt = await created.getReceipt(client);
  const topicId = receipt.topicId.toString();
  let queue = Promise.resolve();
  const published = [];
  return {
    topicId,
    createTxId: created.transactionId.toString(),
    /** Queue a message; messages are submitted in order without blocking the market loop. */
    publish(obj) {
      queue = queue.then(async () => {
        const tx = await new TopicMessageSubmitTransaction({ topicId, message: JSON.stringify(obj) }).execute(client);
        const r = await tx.getReceipt(client);
        published.push({ type: obj.type, r: obj.r ?? null, seq: Number(r.topicSequenceNumber), txId: tx.transactionId.toString() });
      }).catch((e) => published.push({ type: obj.type, r: obj.r ?? null, error: String(e.message ?? e) }));
      return queue;
    },
    async drain() { await queue; return published; },
    close() { client.close(); },
  };
}
