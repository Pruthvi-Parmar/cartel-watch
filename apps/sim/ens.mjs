// ENS as the market's control plane, on Sepolia ENSv2 (docs.ens.domains, "Sepolia runs the ENSv2
// contracts"). Testnet only: this module refuses any chain other than Sepolia.
//
//   <root>                     ENS_ROOT_NAME (default pruthvi.eth), registered on Sepolia ENSv2
//   ├─ resolver                a per-account Permissioned Resolver (VerifiableFactory proxy)
//   ├─ subregistry             a per-name UserRegistry holding the seller subnames
//   ├─ atlas/borealis/cobalt/delta.<root>
//   │     text cartelwatch.license = active | suspended | inactive
//   └─ the watchdog holds ONLY the right to set the `cartelwatch.license` text key
//      (Enhanced Access Control, grantSetterRoles), nothing else on these names.
//
// Buyers read `cartelwatch.license` through the Universal Resolver before every trade.
// Keys: .keys/sepolia.json (gitignored; `npm run ens:key`). The owner key registers and manages
// the names; the watchdog key can only flip licenses.
import { readFileSync, writeFileSync, existsSync, mkdirSync, chmodSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient, createWalletClient, http, encodeFunctionData, encodeAbiParameters, keccak256, stringToHex,
  toHex, namehash, parseEventLogs, parseAbi, erc20Abi, zeroAddress, decodeErrorResult, BaseError, formatEther, parseEther,
} from "viem";
import { packetToBytes, normalize } from "viem/ens";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { sepolia } from "viem/chains";
import { addEnsContracts } from "@ensdomains/ensjs";
import { getAvailable, getRegisterPrice } from "@ensdomains/ensjs/public";
import { commitName, registerName } from "@ensdomains/ensjs/wallet";
import { permissionedResolverInitializeSnippet, permissionedResolverSetTextSnippet, permissionedResolverSetAddressSnippet, permissionedResolverGrantSetterRolesSnippet } from "@ensdomains/ensjs-abi/v2/permissionedResolver";
import { userRegistryInitializeSnippet, userRegistryRegisterSnippet } from "@ensdomains/ensjs-abi/v2/userRegistry";
import { permissionedRegistryGetStateSnippet } from "@ensdomains/ensjs-abi/v2/permissionedRegistry";
import { verifiableFactoryDeployProxySnippet, proxyDeployedEventSnippet } from "@ensdomains/ensjs-abi/v2/verifiableFactory";
import { eacErrors } from "@ensdomains/ensjs-abi/v2/enhancedAccessControl";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const KEY_FILE = path.join(ROOT_DIR, ".keys", "sepolia.json");
export const STATE_FILE = process.env.ENS_STATE_FILE || path.join(ROOT_DIR, "deployments", "ens-sepolia.json");
export const LICENSE_KEY = "cartelwatch.license";
export const PUBLIC_SEPOLIA_RPC = "https://ethereum-sepolia-rpc.publicnode.com";
export const etherscan = {
  tx: (h) => `https://sepolia.etherscan.io/tx/${h}`,
  address: (a) => `https://sepolia.etherscan.io/address/${a}`,
  name: (n) => `https://sepolia.app.ens.domains/${n}`,
};

// Every role and its admin variant (docs: Verifiable Factory examples).
const ALL_ROLES = 0x1111111111111111111111111111111111111111111111111111111111111111n;
// Registry token roles for each seller subname (owner = our owner key).
const ROLE_SET_SUBREGISTRY = 1n << 20n, ROLE_SET_RESOLVER = 1n << 24n, ROLE_CAN_TRANSFER_ADMIN = (1n << 28n) << 128n;
const SUBNAME_ROLES = ROLE_SET_SUBREGISTRY | (ROLE_SET_SUBREGISTRY << 128n) | ROLE_SET_RESOLVER | (ROLE_SET_RESOLVER << 128n) | ROLE_CAN_TRANSFER_ADMIN;
const ONE_YEAR = 31_536_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dns = (name) => toHex(packetToBytes(name));
const resolverAbi = [...permissionedResolverSetTextSnippet, ...permissionedResolverSetAddressSnippet, ...permissionedResolverGrantSetterRolesSnippet, ...eacErrors];
const mintAbi = parseAbi(["function mint(address to, uint256 amount)"]);

export function ensKeys(create = false) {
  if (!existsSync(KEY_FILE)) {
    if (!create) throw new Error(`No Sepolia keys at ${KEY_FILE}. Run: npm run ens:key`);
    mkdirSync(path.dirname(KEY_FILE), { recursive: true });
    const owner = generatePrivateKey(), watchdog = generatePrivateKey();
    writeFileSync(KEY_FILE, JSON.stringify({
      network: "sepolia", note: "TESTNET ONLY. Never commit.",
      owner: { privateKey: owner, address: privateKeyToAccount(owner).address },
      watchdog: { privateKey: watchdog, address: privateKeyToAccount(watchdog).address },
    }, null, 2));
    chmodSync(KEY_FILE, 0o600);
  }
  const k = JSON.parse(readFileSync(KEY_FILE, "utf8"));
  return { owner: privateKeyToAccount(k.owner.privateKey), watchdog: privateKeyToAccount(k.watchdog.privateKey) };
}

export class EnsControlPlane {
  constructor({ root = process.env.ENS_ROOT_NAME || "pruthvi.eth", rpc = process.env.SEPOLIA_RPC_URL || PUBLIC_SEPOLIA_RPC, log = console.log } = {}) {
    this.root = normalize(root);
    if (this.root.split(".").length !== 2 || !this.root.endsWith(".eth")) throw new Error(`ENS_ROOT_NAME must be a 2LD .eth name, got ${root}`);
    this.label = this.root.split(".")[0];
    this.log = log;
    const chain = addEnsContracts(sepolia);
    this.chain = chain;
    const transport = http(rpc, { retryCount: 3 });
    this.pub = createPublicClient({ chain, transport });
    const { owner, watchdog } = ensKeys();
    this.ownerAcct = owner;
    this.watchdogAcct = watchdog;
    this.owner = createWalletClient({ account: owner, chain, transport });
    this.watchdog = createWalletClient({ account: watchdog, chain, transport });
    this.c = Object.fromEntries(Object.entries(chain.contracts).map(([k, v]) => [k, v.address]));
    this.state = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, "utf8")) : {};
    if (this.state.root && this.state.root !== this.root) this.state = {}; // different root: start over
    this.state.root = this.root;
    this.state.network = "sepolia";
    this.state.owner = owner.address;
    this.state.watchdog = watchdog.address;
    this.state.txs ??= [];
  }

  save() {
    mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    writeFileSync(STATE_FILE, JSON.stringify(this.state, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2));
  }

  async assertSepolia() {
    const id = await this.pub.getChainId();
    if (id !== sepolia.id) throw new Error(`refusing to run on chain ${id}: Sepolia (11155111) only`);
  }

  async tx(wallet, params, what) {
    const hash = await wallet.writeContract(params);
    const r = await this.pub.waitForTransactionReceipt({ hash, timeout: 180_000 });
    if (r.status !== "success") throw new Error(`${what} reverted: ${etherscan.tx(hash)}`);
    this.state.txs.push({ what, hash, link: etherscan.tx(hash) });
    this.save();
    this.log(`  tx ${hash.slice(0, 10)}…  ${what}\n     ${etherscan.tx(hash)}`);
    return r;
  }

  async deployProxy(impl, salt, data, what) {
    const r = await this.tx(this.owner, { address: this.c.ensVerifiableFactory, abi: verifiableFactoryDeployProxySnippet, functionName: "deployProxy", args: [impl, salt, data] }, what);
    const [ev] = parseEventLogs({ abi: proxyDeployedEventSnippet, eventName: "ProxyDeployed", logs: r.logs });
    return ev.args.proxyAddress;
  }

  async hasCode(a) {
    return !!a && ((await this.pub.getCode({ address: a })) ?? "0x") !== "0x";
  }

  async licenseOf(label) {
    try {
      return (await this.pub.getEnsText({ name: `${label}.${this.root}`, key: LICENSE_KEY })) ?? null;
    } catch {
      return null;
    }
  }

  /** Idempotent: each step checks chain state or the saved state before acting. */
  async setup(labels, extraRootText = {}) {
    await this.assertSepolia();
    const bal = await this.pub.getBalance({ address: this.ownerAcct.address });
    this.log(`ENS on Sepolia (ENSv2). Root ${this.root}. Owner ${this.ownerAcct.address} (${formatEther(bal)} ETH). Watchdog ${this.watchdogAcct.address}.`);
    if (bal === 0n) throw new Error(`Owner ${this.ownerAcct.address} has no Sepolia ETH. Fund it first.`);

    // 1. Per-account Permissioned Resolver (salt scheme from the docs: "OwnedResolver", owner, version).
    if (!(await this.hasCode(this.state.resolver))) {
      const salt = BigInt(keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "address" }, { type: "uint256" }],
        [keccak256(stringToHex("OwnedResolver")), this.ownerAcct.address, 0n])));
      const data = encodeFunctionData({ abi: permissionedResolverInitializeSnippet, functionName: "initialize", args: [[{ account: this.ownerAcct.address, roleBitmap: ALL_ROLES }], []] });
      this.state.resolver = await this.deployProxy(this.c.ensPermissionedResolverImpl, salt, data, "deploy Permissioned Resolver proxy");
      this.save();
    }
    // 2. Per-name UserRegistry for the seller subnames (salt: "UserRegistry", namehash, version).
    if (!(await this.hasCode(this.state.subregistry))) {
      const salt = BigInt(keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "bytes32" }, { type: "uint256" }],
        [keccak256(stringToHex("UserRegistry")), namehash(this.root), 0n])));
      const data = encodeFunctionData({ abi: userRegistryInitializeSnippet, functionName: "initialize", args: [[{ account: this.ownerAcct.address, roleBitmap: ALL_ROLES }]] });
      this.state.subregistry = await this.deployProxy(this.c.ensUserRegistryImpl, salt, data, `deploy UserRegistry for ${this.root}`);
      this.save();
    }
    // 3. Register the root on the ENSv2 ETH Registrar: commit, wait, register; fee in Sepolia test USDC.
    if (await getAvailable(this.pub, { name: this.root })) {
      const usdc = this.c.usdc;
      const { base, premium } = await getRegisterPrice(this.pub, { label: this.label, duration: BigInt(ONE_YEAR), paymentToken: usdc });
      const price = base + premium;
      await this.tx(this.owner, { address: usdc, abi: mintAbi, functionName: "mint", args: [this.ownerAcct.address, price] }, `mint ${price} test USDC (public test token)`);
      await this.tx(this.owner, { address: usdc, abi: erc20Abi, functionName: "approve", args: [this.c.ensEthRegistrar, price] }, "approve ETH Registrar");
      const secret = toHex(crypto.getRandomValues(new Uint8Array(32)));
      const params = { label: this.label, owner: this.ownerAcct.address, duration: ONE_YEAR, secret, subregistryAddress: this.state.subregistry, resolverAddress: this.state.resolver, paymentToken: usdc };
      const ch = await commitName(this.owner, params);
      await this.pub.waitForTransactionReceipt({ hash: ch });
      this.state.txs.push({ what: `commit ${this.root}`, hash: ch, link: etherscan.tx(ch) });
      this.log(`  tx ${ch.slice(0, 10)}…  commit ${this.root}; waiting 65 s (MIN_COMMITMENT_AGE 60 s)`);
      await sleep(65_000);
      const rh = await registerName(this.owner, params);
      const rr = await this.pub.waitForTransactionReceipt({ hash: rh });
      if (rr.status !== "success") throw new Error(`register reverted: ${etherscan.tx(rh)}`);
      this.state.txs.push({ what: `register ${this.root} (1 year)`, hash: rh, link: etherscan.tx(rh) });
      this.state.registered = { tx: rh, link: etherscan.tx(rh), at: new Date().toISOString() };
      this.save();
      this.log(`  tx ${rh.slice(0, 10)}…  register ${this.root}\n     ${etherscan.tx(rh)}`);
    } else if (!this.state.registered) {
      const owner = await this.pub.getEnsAddress({ name: this.root }).catch(() => null);
      this.log(`  ${this.root} is already registered on Sepolia (addr ${owner ?? "unset"}); assuming it is ours.`);
    }
    // 4. Seller subnames in our UserRegistry, resolved by our resolver.
    const expiry = BigInt(Math.floor(Date.now() / 1000) + ONE_YEAR - 86_400);
    this.state.subnames ??= {};
    for (const l of labels) {
      const st = await this.pub.readContract({ address: this.state.subregistry, abi: permissionedRegistryGetStateSnippet, functionName: "getState", args: [BigInt(keccak256(stringToHex(l)))] });
      if (Number(st.status) !== 2) {
        await this.tx(this.owner, { address: this.state.subregistry, abi: userRegistryRegisterSnippet, functionName: "register",
          args: [l, this.ownerAcct.address, zeroAddress, this.state.resolver, SUBNAME_ROLES, expiry] }, `create subname ${l}.${this.root}`);
      }
      this.state.subnames[l] = `${l}.${this.root}`;
    }
    this.save();
    // 5. Root records: where the market's other pieces live (real values only).
    for (const [k, v] of Object.entries({ "cartelwatch.watchdog": this.watchdogAcct.address, ...extraRootText })) {
      const cur = await this.pub.getEnsText({ name: this.root, key: k }).catch(() => null);
      if (cur !== v) await this.tx(this.owner, { address: this.state.resolver, abi: resolverAbi, functionName: "setText", args: [dns(this.root), k, v] }, `set ${this.root} text ${k}`);
    }
    // 6. Delegate ONLY the cartelwatch.license key to the watchdog (EAC argument-scoped grant).
    if (!this.state.delegation) {
      const setter = encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: ["0x", LICENSE_KEY, ""] });
      const r = await this.tx(this.owner, { address: this.state.resolver, abi: resolverAbi, functionName: "grantSetterRoles", args: [setter, this.watchdogAcct.address] },
        `grant watchdog the ${LICENSE_KEY} key only`);
      this.state.delegation = { key: LICENSE_KEY, to: this.watchdogAcct.address, tx: r.transactionHash, link: etherscan.tx(r.transactionHash) };
      this.save();
    }
    // 7. Give the watchdog a little Sepolia ETH for its own license txs.
    const wb = await this.pub.getBalance({ address: this.watchdogAcct.address });
    if (wb < parseEther("0.002")) {
      const h = await this.owner.sendTransaction({ to: this.watchdogAcct.address, value: parseEther("0.004") });
      const fr = await this.pub.waitForTransactionReceipt({ hash: h });
      if (fr.status !== "success") throw new Error(`funding the watchdog failed: ${etherscan.tx(h)}. Send it ~0.004 Sepolia ETH directly.`);
      this.state.txs.push({ what: "fund watchdog 0.004 ETH", hash: h, link: etherscan.tx(h) });
      this.save();
      this.log(`  tx ${h.slice(0, 10)}…  fund watchdog 0.004 Sepolia ETH`);
    }
    return this.state;
  }

  /** Owner sets a seller's license record (start of a run, or a newly licensed seller). */
  async setLicense(label, value, as = "owner") {
    const w = as === "watchdog" ? this.watchdog : this.owner;
    return this.tx(w, { address: this.state.resolver, abi: resolverAbi, functionName: "setText", args: [dns(`${label}.${this.root}`), LICENSE_KEY, value] },
      `${as} sets ${label}.${this.root} ${LICENSE_KEY}=${value}`);
  }

  /** The watchdog flips a license after an on-chain verdict. */
  async suspend(label) {
    return this.setLicense(label, "suspended", "watchdog");
  }

  /**
   * Prove the watchdog's power is scoped: allowed = setting cartelwatch.license; rejected = any other
   * key on the same name. The rejected one is sent as a real tx (explicit gas, so it lands and reverts).
   */
  async proveScope(label = "atlas") {
    const name = `${label}.${this.root}`;
    const out = {};
    const allowed = await this.pub.simulateContract({ account: this.watchdogAcct, address: this.state.resolver, abi: resolverAbi, functionName: "setText", args: [dns(name), LICENSE_KEY, "suspended"] })
      .then(() => "ok").catch((e) => e.shortMessage);
    out.allowed = { call: `watchdog setText ${name} ${LICENSE_KEY}`, simulation: allowed };
    let reason = null;
    try {
      await this.pub.simulateContract({ account: this.watchdogAcct, address: this.state.resolver, abi: resolverAbi, functionName: "setText", args: [dns(name), "url", "https://evil.example"] });
    } catch (e) {
      const r = e instanceof BaseError ? e.walk((x) => x?.data?.errorName) : null;
      reason = r?.data?.errorName ?? e.shortMessage;
    }
    const hash = await this.watchdog.writeContract({ address: this.state.resolver, abi: resolverAbi, functionName: "setText", args: [dns(name), "url", "https://evil.example"], gas: 120_000n });
    const r = await this.pub.waitForTransactionReceipt({ hash });
    out.rejected = { call: `watchdog setText ${name} url`, error: reason, status: r.status, tx: hash, link: etherscan.tx(hash) };
    this.state.txs.push({ what: "watchdog tries to set another text key (must revert)", hash, link: etherscan.tx(hash), status: r.status });
    this.state.proveScope = out;
    this.save();
    return out;
  }
}

export { decodeErrorResult };
