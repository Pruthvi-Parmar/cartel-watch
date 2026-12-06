// CartelCourt on a local anvil chain via viem. Same interface as MemoryChain.
import { spawn, execSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  createPublicClient, createWalletClient, http, parseEther, maxUint256,
  keccak256, toBytes, namehash, parseEventLogs, decodeErrorResult, BaseError, ContractFunctionRevertedError,
} from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { foundry } from "viem/chains";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CONTRACTS = path.join(ROOT_DIR, "contracts");

// Anvil's PUBLIC default dev mnemonic. Not a secret; these accounts only exist on a local anvil chain.
const ANVIL_DEV_MNEMONIC = "test test test test test test test test test test test junk";
const acct = (i) => mnemonicToAccount(ANVIL_DEV_MNEMONIC, { addressIndex: i });

export const ROLES = { guardian: 0, watchdog: 1, pool: 2, atlas: 3, borealis: 4, cobalt: 5, delta: 6 };
const STATUS = ["None", "Active", "Probation", "Suspended"];

function artifact(name) {
  const file = path.join(CONTRACTS, "out", `${name}.sol`, `${name}.json`);
  if (!existsSync(file)) execSync("forge build", { cwd: CONTRACTS, stdio: "ignore" });
  const j = JSON.parse(readFileSync(file, "utf8"));
  return { abi: j.abi, bytecode: j.bytecode.object };
}

export async function startAnvil(port = 18545) {
  const proc = spawn("anvil", ["--port", String(port), "--silent"], { stdio: "ignore" });
  const url = `http://127.0.0.1:${port}`;
  const client = createPublicClient({ chain: foundry, transport: http(url) });
  for (let i = 0; i < 50; i++) {
    try {
      await client.getChainId();
      return { proc, url };
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  proc.kill();
  throw new Error("anvil did not start");
}

export class AnvilChain {
  constructor(url, root, log = () => {}) {
    this.kind = "anvil";
    this.url = url;
    this.root = root;
    this.log = log;
    this.pub = createPublicClient({ chain: foundry, transport: http(url) });
    this.wallet = (role) => createWalletClient({ account: acct(ROLES[role]), chain: foundry, transport: http(url) });
    this.addr = (label) => acct(ROLES[label]).address;
    this.marketId = keccak256(toBytes(root));
    this.txs = [];
  }

  async send(role, address, abi, functionName, args, what) {
    const hash = await this.wallet(role).writeContract({ address, abi, functionName, args });
    const receipt = await this.pub.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`${what} reverted (${hash})`);
    this.txs.push({ what, hash, gas: receipt.gasUsed });
    return { hash, receipt };
  }

  async deploy(role, name, args) {
    const { abi, bytecode } = artifact(name);
    const hash = await this.wallet(role).deployContract({ abi, bytecode, args });
    const receipt = await this.pub.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`deploy ${name} failed`);
    this.txs.push({ what: `deploy ${name}`, hash, gas: receipt.gasUsed });
    return { address: receipt.contractAddress, abi, hash, gas: receipt.gasUsed };
  }

  async setup(labels) {
    const bond = await this.deploy("guardian", "CWBond", []);
    this.log({ type: "tx", what: `deploy CWBond @ ${bond.address}`, hash: bond.hash, gas: bond.gas });
    const court = await this.deploy("guardian", "CartelCourt", [bond.address, this.addr("guardian"), this.addr("pool")]);
    this.log({ type: "tx", what: `deploy CartelCourt @ ${court.address}`, hash: court.hash, gas: court.gas });
    this.bond = bond;
    this.court = court;

    let t = await this.send("guardian", bond.address, bond.abi, "mint", [this.addr("guardian"), parseEther("10000")], "mint bond");
    t = await this.send("guardian", bond.address, bond.abi, "approve", [court.address, maxUint256], "approve court");
    // maxSlash 50%, auto-approve up to 10%, cooldown 5 blocks (SPEC §7.5.5)
    t = await this.send("guardian", court.address, court.abi, "registerMarket", [this.marketId, this.addr("watchdog"), 5000, 1000, 5n], "registerMarket");
    this.log({ type: "tx", what: `registerMarket ${this.root} (watchdog ${this.addr("watchdog")})`, hash: t.hash });
    for (const l of labels) await this.issueLicense(l);
  }

  async issueLicense(label) {
    const t = await this.send("guardian", this.court.address, this.court.abi, "issueLicense",
      [this.marketId, this.addr(label), namehash(`${label}.${this.root}`), parseEther("1000")], `issueLicense ${label}`);
    this.log({ type: "tx", what: `issueLicense ${label}.${this.root} (bond 1000 CWB)`, hash: t.hash });
    return { tx: t.hash };
  }

  async statusOf(label) {
    const s = await this.pub.readContract({ address: this.court.address, abi: this.court.abi, functionName: "statusOf", args: [this.marketId, this.addr(label)] });
    return STATUS[Number(s)];
  }

  async bondOf(label) {
    return this.pub.readContract({ address: this.court.address, abi: this.court.abi, functionName: "bondOf", args: [this.marketId, this.addr(label)] });
  }

  async fileVerdict({ label, verdict, slashBps, evidenceHash, fromSeq, toSeq }) {
    const { hash, receipt } = await this.send("watchdog", this.court.address, this.court.abi, "fileVerdict",
      [this.marketId, this.addr(label), verdict, slashBps, evidenceHash, BigInt(fromSeq), BigInt(toSeq)], `fileVerdict ${label}`);
    const ev = parseEventLogs({ abi: this.court.abi, logs: receipt.logs, eventName: "VerdictFiled" })[0];
    return { tx: hash, caseId: ev.args.caseId, pending: ev.args.pending, gas: receipt.gasUsed };
  }

  async getCase(caseId) {
    return this.pub.readContract({ address: this.court.address, abi: this.court.abi, functionName: "getCase", args: [caseId] });
  }

  async approveCase(caseId) {
    const { hash, receipt } = await this.send("guardian", this.court.address, this.court.abi, "approveCase", [caseId], "approveCase");
    const ev = parseEventLogs({ abi: this.court.abi, logs: receipt.logs, eventName: "Slashed" })[0];
    return { tx: hash, slashed: ev ? ev.args.amount : 0n };
  }

  /** Try a call that the contract must reject; return the custom error name. */
  async expectRevert(role, functionName, args) {
    try {
      await this.pub.simulateContract({ account: acct(ROLES[role]), address: this.court.address, abi: this.court.abi, functionName, args });
      return { reverted: false };
    } catch (e) {
      if (e instanceof BaseError) {
        const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
        if (r?.data?.errorName) return { reverted: true, error: r.data.errorName, args: r.data.args };
      }
      return { reverted: true, error: e.shortMessage ?? String(e) };
    }
  }
}

export { decodeErrorResult };
