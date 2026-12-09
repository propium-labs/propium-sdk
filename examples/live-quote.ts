// Read the live vault on Elysium, preview a swap with its real parameters and the live signed feed,
// then ask the contract for its own quote at the same price (eth_call, no transaction): node examples/live-quote.ts
import { createPublicClient, http } from "viem";
import { CAPS, VAULT, ageSeconds, fetchFeed, propiumVaultAbi, quoteFromFeed, readVault } from "../src/index.ts";

const client = createPublicClient({ transport: http("https://rpc.elysium.kinetiq.xyz") }); // public Elysium RPC
const [v, feed] = await Promise.all([readVault(client, VAULT), fetchFeed(VAULT)]);
const p = v.params;
console.log(`vault ${VAULT}`);
console.log(`fee ${p.feeBps} bp (cap ${CAPS.maxFeeBps}) · skew ${p.skewBps} bp (cap ${CAPS.maxSkewBps}) · max age ${p.maxAge} s · max inventory ${p.maxInventory / 10n ** 18n} HYPE`);
console.log(`inventory ${v.inventory} · total assets ${Number(v.totalAssets) / 1e6} USDC · paused ${v.paused}`);
console.log(`HYPE mid ${feed.midUsd.toFixed(4)} (signed for this vault ${ageSeconds(feed.update)}s ago by ${feed.signer})`);

const amount = 1_000n * 10n ** 6n; // buy HYPE with 1,000 USDC
const q = quoteFromFeed(feed.update, false, amount, p, v.inventory);
// pushPrice is permissionless; Multicall3 runs it and quote() in one eth_call, so nothing is sent.
const [, [out, cost]] = await client.multicall({
	multicallAddress: "0xcA11bde05977b3631167028862bE2a173976CA11",
	allowFailure: false,
	contracts: [
		{ address: VAULT, abi: propiumVaultAbi, functionName: "pushPrice", args: [feed.update, feed.signature] },
		{ address: VAULT, abi: propiumVaultAbi, functionName: "quote", args: [false, amount] },
	],
} as never) as [unknown, readonly [bigint, bigint]];
const fmt = (x: bigint) => (Number(x) / 1e18).toFixed(6);
console.log(`Buy with $1,000, SDK:      ${fmt(q.out)} HYPE, cost ${(Number(q.cost) / 100).toFixed(2)} bp`);
console.log(`Buy with $1,000, contract: ${fmt(out)} HYPE, cost ${(Number(cost) / 100).toFixed(2)} bp`);
console.log(q.out === out && q.cost === cost ? "same to the last wei" : `differs by ${q.out - out} wei`);
