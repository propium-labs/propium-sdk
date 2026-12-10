#!/usr/bin/env node
// propium: read the live Propium vault on Elysium from a terminal. Read-only: it never asks for a key or sends a transaction.
import { createPublicClient, http, zeroAddress } from "viem";
import { CAPS, FEED_SIGNER, VAULT, ageSeconds, fetchFeed, propiumVaultAbi, quoteFromFeed, readVaultEvents, readVaultState, type VaultEvent } from "../src/index.ts";

const HELP = `propium: read the live Propium vault on Elysium (read-only)

  propium vault                 NAV, share price, inventory, limits, owner, feed
  propium events [--from N]     every event the vault emitted since it was deployed
  propium quote <usd> buy       buy HYPE with <usd> USDC: SDK preview vs the contract's own quote
  propium quote <hype> sell     sell <hype> HYPE: same check

  --rpc URL                     Elysium RPC (default: ELYSIUM_RPC_URL or the public RPC)`;

const args = process.argv.slice(2);
const flag = (name: string) => {
	const i = args.indexOf(name);
	return i < 0 ? undefined : args.splice(i, 2)[1];
};
const rpc = flag("--rpc") ?? process.env.ELYSIUM_RPC_URL ?? "https://rpc.elysium.kinetiq.xyz";
const from = flag("--from");
const client = createPublicClient({ transport: http(rpc) });

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const units = (v: bigint, dec: number, shown: number) => {
	const neg = v < 0n;
	const a = neg ? -v : v;
	const whole = (a / 10n ** BigInt(dec)).toLocaleString("en-US");
	const frac = shown ? "." + (a % 10n ** BigInt(dec)).toString().padStart(dec, "0").slice(0, shown) : "";
	return (neg ? "-" : "") + whole + frac;
};
const usdc = (v: bigint, shown = 2) => units(v, 6, shown);
const hype = (v: bigint, shown = 4) => units(v, 18, shown);

async function vault() {
	const [blockNumber, feed] = await Promise.all([client.getBlockNumber(), fetchFeed(VAULT)]);
	const s = await readVaultState(client, { feed, blockNumber });
	const p = s.params;
	const rows: [string, string][] = [
		["Vault", `${s.address} · Elysium block ${blockNumber.toLocaleString("en-US")}`],
		["NAV", `${usdc(s.totalAssets)} USDC · ${units(s.totalSupply, 12, 2)} shares · ${usdc(s.sharePrice, 6)} USDC per share`],
		["Inventory", `${hype(s.inventory)} HYPE of ${hype(p.maxInventory, 0)} max · net delta ${hype(s.netDelta)} of ${hype(p.maxNetDelta, 0)} max`],
		["Fee / skew", `${p.feeBps} bp (cap ${CAPS.maxFeeBps}) · ${p.skewBps} bp (cap ${CAPS.maxSkewBps})`],
		["Max price age", `${p.maxAge} s (cap ${CAPS.maxAgeSeconds})`],
		["Hedging", s.keeper === zeroAddress ? "skew-only, no keeper" : `keeper ${short(s.keeper)} · threshold ${hype(p.hedgeThreshold, 0)} HYPE · open ${s.hedgeOpen}`],
		["Paused", String(s.paused)],
		["Owner", s.pendingOwner === zeroAddress ? s.owner : `${s.owner} · pending ${s.pendingOwner}`],
		["Feed signer", `${s.signer}${s.signer.toLowerCase() === FEED_SIGNER.toLowerCase() ? " · matches the published signer" : " · DIFFERS from the published signer"}`],
		["HYPE mid", `${feed.midUsd.toFixed(4)} USD · signed ${ageSeconds(feed.update)} s ago`],
	];
	for (const [k, v] of rows) console.log(`${k.padEnd(14)} ${v}`);
}

export function describe(e: VaultEvent): string {
	const a = e.args as Record<string, never>;
	switch (e.eventName) {
		case "OwnershipTransferred": return `owner ${short(a.previousOwner)} → ${short(a.newOwner)}`;
		case "OwnershipTransferStarted": return `owner transfer started → ${short(a.newOwner)} (must accept)`;
		case "ParamsSet": {
			const p = a.p as Record<string, never>;
			return `fee ${p.feeBps} bp · skew ${p.skewBps} bp · max age ${p.maxAge} s · max inventory ${hype(p.maxInventory, 0)} HYPE · hedge limit ${p.hedgeLimitBps} bp`;
		}
		case "SignerSet": return `feed signer ${short(a.signer)}`;
		case "KeeperSet": return `keeper ${short(a.keeper)}`;
		case "Paused": return `paused ${a.paused} by ${short(a.who)}`;
		case "Deposit": return `${usdc(a.assets)} USDC in · ${units(a.shares, 12, 2)} shares to ${short(a.owner)}`;
		case "Withdraw": return `${usdc(a.assets)} USDC out · ${units(a.shares, 12, 2)} shares from ${short(a.owner)}`;
		case "Transfer": return `shares ${short(a.from)} → ${short(a.to)} · ${units(a.value, 12, 2)}`;
		case "Quote": return `swap priced at mid ${hype(a.mid)} · slip ${a.slipBps} · skew ${a.skewBps} · fee ${a.feeBps}`;
		case "InventoryUpdated": return `inventory ${hype(a.delta)} → ${hype(a.inventory)} HYPE`;
		case "PriceUpdated": return `price ${hype(a.mid)} USD · core ${a.coreHeight}`;
		case "HedgeIntent": return `hedge #${a.nonce} ${a.buy ? "buy" : "sell"} ${hype(a.size)} HYPE, limit ${hype(a.priceLimit)}`;
		case "HedgeFilled": return `hedge #${a.nonce} filled ${hype(a.filled)} HYPE at ${hype(a.avgPrice)}`;
		default: return JSON.stringify(e.args, (_, v) => (typeof v === "bigint" ? v.toString() : v));
	}
}

async function events() {
	const list = await readVaultEvents(client, { fromBlock: from ? BigInt(from) : undefined });
	for (const e of list) console.log(`${e.blockNumber.toLocaleString("en-US").padStart(10)}  ${short(e.transactionHash)}  ${e.eventName.padEnd(24)} ${describe(e)}`);
	console.log(`${list.length} events`);
}

async function quote(amount: string, side: string) {
	const sellHype = side === "sell";
	if (!amount || !["buy", "sell"].includes(side)) throw new Error("usage: propium quote <amount> buy|sell");
	const [whole, frac = ""] = amount.split(".");
	const dec = sellHype ? 18 : 6;
	const amountIn = BigInt(whole) * 10n ** BigInt(dec) + BigInt(frac.padEnd(dec, "0").slice(0, dec) || "0");
	const feed = await fetchFeed(VAULT);
	const s = await readVaultState(client, { feed });
	const sdk = quoteFromFeed(feed.update, sellHype, amountIn, s.params, s.inventory);
	// pushPrice is permissionless; Multicall3 runs it and quote() in one eth_call, so nothing is sent.
	const [, [out, cost]] = (await client.multicall({
		multicallAddress: "0xcA11bde05977b3631167028862bE2a173976CA11",
		allowFailure: false,
		contracts: [
			{ address: VAULT, abi: propiumVaultAbi, functionName: "pushPrice", args: [feed.update, feed.signature] },
			{ address: VAULT, abi: propiumVaultAbi, functionName: "quote", args: [sellHype, amountIn] },
		],
	} as never)) as [unknown, readonly [bigint, bigint]];
	const fmt = (v: bigint) => (sellHype ? `${usdc(v, 6)} USDC` : `${hype(v, 6)} HYPE`);
	const what = sellHype ? `Sell ${amount} HYPE` : `Buy with ${amount} USDC`;
	console.log(`HYPE mid ${feed.midUsd.toFixed(4)} · inventory ${hype(s.inventory)} HYPE · fee ${s.params.feeBps} bp · skew ${s.params.skewBps} bp`);
	console.log(`${what}, SDK:      ${fmt(sdk.out)} · cost ${(Number(sdk.cost) / 100).toFixed(2)} bp`);
	console.log(`${what}, contract: ${fmt(out)} · cost ${(Number(cost) / 100).toFixed(2)} bp`);
	console.log(sdk.out === out && sdk.cost === cost ? "same to the last wei" : `differs by ${sdk.out - out} wei`);
}

const [cmd, ...rest] = args;
const run: Record<string, () => Promise<void>> = { vault, events, quote: () => quote(rest[0], rest[1]) };
if (import.meta.main) {
	if (!cmd || !run[cmd]) console.log(HELP);
	else run[cmd]().catch((e: Error & { shortMessage?: string }) => { console.error(e.shortMessage ?? e.message); process.exit(1); });
}

