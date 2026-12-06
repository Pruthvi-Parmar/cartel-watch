// ENS control plane on Sepolia ENSv2.
//   node apps/sim/ens-cli.mjs key          create keys (once); print addresses, balances, cost
//   node apps/sim/ens-cli.mjs setup        register ENS_ROOT_NAME, subnames, records, delegation
//   node apps/sim/ens-cli.mjs status       read every seller's cartelwatch.license via ENS
//   node apps/sim/ens-cli.mjs prove-scope  watchdog: allowed key vs a rejected key (on-chain)
// ENS_ROOT_NAME (default pruthvi.eth) and SEPOLIA_RPC_URL (default a public RPC) come from env/.env.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient, http, formatEther, formatGwei } from "viem";
import { sepolia } from "viem/chains";
import { addEnsContracts } from "@ensdomains/ensjs";
import { getAvailable, getRegisterPrice } from "@ensdomains/ensjs/public";
import { EnsControlPlane, ensKeys, etherscan, LICENSE_KEY, PUBLIC_SEPOLIA_RPC, STATE_FILE } from "./ens.mjs";
import { loadEnv } from "./hedera.mjs";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const env = loadEnv();
for (const k of ["ENS_ROOT_NAME", "SEPOLIA_RPC_URL"]) if (env[k] && !process.env[k]) process.env[k] = env[k];
const root = process.env.ENS_ROOT_NAME || "pruthvi.eth";
const rpc = process.env.SEPOLIA_RPC_URL || PUBLIC_SEPOLIA_RPC;
const SELLERS = ["atlas", "borealis", "cobalt", "delta"];
const cmd = process.argv[2] ?? "key";

if (cmd === "key") {
  const { owner, watchdog } = ensKeys(true);
  const pub = createPublicClient({ chain: addEnsContracts(sepolia), transport: http(rpc) });
  const [ob, wb, gas] = await Promise.all([pub.getBalance({ address: owner.address }), pub.getBalance({ address: watchdog.address }), pub.getGasPrice()]);
  const available = await getAvailable(pub, { name: root });
  const { base } = await getRegisterPrice(pub, { label: root.split(".")[0], duration: 31_536_000n, paymentToken: pub.chain.contracts.usdc.address });
  console.log(`Sepolia ENSv2. Root ${root}: ${available ? "AVAILABLE" : "already registered"}; 1-year fee ${Number(base) / 1e6} test USDC (minted by the script, public test token).`);
  console.log(`Owner    ${owner.address}  ${formatEther(ob)} ETH   <- fund this one`);
  console.log(`Watchdog ${watchdog.address}  ${formatEther(wb)} ETH   (setup sends it 0.004 ETH)`);
  console.log(`Gas price now ${formatGwei(gas)} gwei. Setup is ~3M gas plus 0.004 ETH to the watchdog: 0.02 Sepolia ETH is plenty.`);
} else if (cmd === "setup") {
  const extra = {};
  const hf = path.join(ROOT_DIR, "deployments", "hedera-testnet.json");
  if (existsSync(hf)) {
    const h = JSON.parse(readFileSync(hf, "utf8"));
    extra["cartelwatch.hedera.court"] = h.contracts.CartelCourt.address;
    extra["cartelwatch.hedera.tape"] = h.tape.topicId;
  }
  const ens = new EnsControlPlane({ root, rpc });
  await ens.setup(SELLERS, extra);
  for (const l of SELLERS) if ((await ens.licenseOf(l)) === null) await ens.setLicense(l, l === "delta" ? "inactive" : "active");
  console.log(`\nDone. ${etherscan.name(root)}  (state: ${path.relative(ROOT_DIR, STATE_FILE)})`);
} else if (cmd === "status") {
  const ens = new EnsControlPlane({ root, rpc });
  for (const l of SELLERS) console.log(`${l}.${root}  ${LICENSE_KEY}=${(await ens.licenseOf(l)) ?? "(unset)"}`);
} else if (cmd === "prove-scope") {
  const ens = new EnsControlPlane({ root, rpc });
  const r = await ens.proveScope("atlas");
  console.log(`ALLOWED   ${r.allowed.call}: simulation ${r.allowed.simulation}`);
  console.log(`REJECTED  ${r.rejected.call}: ${r.rejected.error} (tx status ${r.rejected.status})\n          ${r.rejected.link}`);
} else {
  console.error("usage: ens-cli.mjs key|setup|status|prove-scope");
  process.exit(1);
}
