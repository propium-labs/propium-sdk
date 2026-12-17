// Plain-text views of live reads. The CLI (bin/propium.ts) and the MCP server (bin/mcp.ts) print the same lines.
import { zeroAddress } from "viem";
import { CAPS, FEED_SIGNER } from "./constants.ts";
import { ageSeconds, type Feed } from "./feed.ts";
import { planHedge, walkBook, type Carry, type Replay } from "./hedge.ts";
import type { HypePerp } from "./hypercore.ts";
import type { QuoteLive, SwapLimits, VaultEvent, VaultState } from "./live.ts";
import { quoteFromFeed } from "./quote.ts";
import type { PropToken } from "./token.ts";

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

/** "12.5" → 12500000n for 6 decimals. Digits and one dot only. */
export function parseAmount(amount: string, dec: number): bigint {
	if (!/^\d+(\.\d+)?$/.test(amount)) throw new Error(`not an amount: ${amount}`);
	const [whole, frac = ""] = amount.split(".");
	return BigInt(whole) * 10n ** BigInt(dec) + BigInt(frac.padEnd(dec, "0").slice(0, dec));
}

export const rows = (r: [string, string][]) => r.map(([k, v]) => `${k.padEnd(16)} ${v}`).join("\n");

export function vaultRows(s: VaultState, feed: Feed, blockNumber: bigint): [string, string][] {
	const p = s.params;
	return [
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
}

const WHY = {
	IsPaused: "the vault is paused",
	InsufficientLiquidity: "the vault does not hold enough of the output token",
	InventoryCap: "the vault's inventory would pass its cap",
	NetDeltaCap: "the vault's net delta would pass its cap",
} as const;

export function quoteLines(q: QuoteLive, amount: string): string {
	const { sellHype, state: s, sdk, contract, check } = q;
	const fmt = (v: bigint) => (sellHype ? `${usdc(v, 6)} USDC` : `${hype(v, 6)} HYPE`);
	const what = sellHype ? `Sell ${amount} HYPE` : `Buy with ${amount} USDC`;
	return [
		`HYPE mid ${q.feed.midUsd.toFixed(4)} · inventory ${hype(s.inventory)} HYPE · fee ${s.params.feeBps} bp · skew ${s.params.skewBps} bp`,
		`${what}, SDK:      ${fmt(sdk.out)} · cost ${(Number(sdk.cost) / 100).toFixed(2)} bp`,
		`${what}, contract: ${fmt(contract.out)} · cost ${(Number(contract.cost) / 100).toFixed(2)} bp`,
		sdk.out === contract.out && sdk.cost === contract.cost ? "same to the last wei" : `differs by ${sdk.out - contract.out} wei`,
		`Vault holds ${fmt(q.outputBalance)} · inventory after ${hype(check.inventoryAfter)} of ${hype(s.params.maxInventory, 0)} HYPE max`,
		check.ok ? "Swap check: fits the vault's limits" : `Swap check: reverts with ${check.reason}: ${WHY[check.reason!]}`,
	].join("\n");
}

const usd = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The short that offsets `exposure` HYPE, what it costs to open now and what funding does at the current rate. */
export function hedgeLines(m: HypePerp, exposure: number, ratio = 1, floor?: number): string {
	const plan = planHedge({ exposure, position: 0, mid: m.mid, szDecimals: m.szDecimals, ratio, floor });
	const size = -plan.target, fill = walkBook(m.bids, false, size);
	const perDay = size * m.mid * m.fundingRate * 24;
	return rows([
		["HYPE you hold", `${exposure.toFixed(4)} HYPE · ${usd(exposure * m.mid)} at mid ${m.mid.toFixed(4)}`],
		["Short to open", plan.order ? `${size.toFixed(m.szDecimals)} HYPE · limit ${plan.order.px}` : `none: ${plan.why}`],
		["Left unhedged", `${(exposure - size).toFixed(4)} HYPE`],
		...(floor === undefined ? [] : [["Bull mode", `no short while HYPE is at or above ${floor}; the short opens under it and closes 1% above it`] as [string, string]]),
		["Cost to open", !size ? "none" : fill.filled < size ? `the visible book fills only ${fill.filled.toFixed(m.szDecimals)} HYPE` : `${((1 - fill.avgPx / m.mid) * 10_000).toFixed(2)} bp from mid, plus the HyperCore taker fee`],
		["Funding now", `${perDay < 0 ? "you pay" : "you receive"} ${usd(Math.abs(perDay))} a day (${(m.fundingRate * 100).toFixed(5)}% an hour, changes every hour)`],
		["Margin", "the short needs USDC margin on HyperCore and can be liquidated if HYPE rises"],
	]);
}

/** `bull` = the same replay with a floor: printed as a third column. */
export function replayLines(r: Replay, hype: number, ratio: number, bull?: Replay): string {
	const days = Math.round((r.points.at(-1)!.time - r.points[0].time) / 86_400_000);
	const col = (...c: string[]) => `${c[0].padEnd(16)}${c.slice(1).map((x) => x.padStart(14)).join(" ")}`;
	const res = [r, ...(bull ? [bull] : [])];
	return [
		`${hype} HYPE over ${days} days, HYPE ${r.from.toFixed(2)} to ${r.to.toFixed(2)} (${((r.to / r.from - 1) * 100).toFixed(1)}%), ${ratio * 100}% hedged`,
		"",
		col("", "no hedge", "with hedge", ...(bull ? [`floor ${bull.floor}`] : [])),
		col("Result", usd(r.unhedged), ...res.map((x) => usd(x.hedged))),
		col("Worst drop", usd(r.drawdown.unhedged), ...res.map((x) => usd(x.drawdown.hedged))),
		...(bull ? [col("Hours hedged", "0", `${r.hoursHedged}`, `${bull.hoursHedged}`)] : []),
		"",
		...res.map((x) => `${x.floor === undefined ? "With hedge" : `Floor ${x.floor}`}: funding ${x.funding < 0 ? "paid" : "received"} ${usd(Math.abs(x.funding))} · taker fees ${usd(x.fees)}${x.floor === undefined ? "" : ` · ${x.switches} opens and closes`}`),
		"Past hours only, from HyperCore hourly closes and funding. Not a forecast.",
	].join("\n");
}

export function carryLines(c: Carry, hype: number, days: number): string {
	return rows([
		["Short", `${hype} HYPE on HyperCore, held ${days} days`],
		["Funding", `${c.usd < 0 ? "paid" : "received"} ${usd(Math.abs(c.usd))}`],
		["Rate a year", `${c.yearPct.toFixed(2)}% of the short's value (past rates, simple, not compounded)`],
		["Hours paid", `${(c.paidShare * 100).toFixed(1)}% of ${c.hours} hours: longs paid shorts`],
		["UTC days paid", `${c.daysPaid} of ${c.dayCount} days`],
		["Best / worst day", `${usd(c.bestDay)} / ${usd(c.worstDay)}`],
		["Not counted", "price moves of the short (your HYPE offsets them), taker fees, margin"],
	]) + "\nPast hours only, from HyperCore funding history. Funding changes every hour and can turn negative.";
}

const LADDER_USD = [100n, 500n, 1_000n, 2_500n, 5_000n];
/** Largest swap each way, then what a swap costs at a few sizes (slippage + fee ± skew, before any limit). */
export function limitLines(l: SwapLimits): string {
	const { feed, state: s } = l;
	const bp = (sellHype: boolean, usd: bigint) => {
		const amountIn = sellHype ? (usd * 10n ** 36n) / feed.update.mid : usd * 10n ** 6n;
		return `${(Number(quoteFromFeed(feed.update, sellHype, amountIn, s.params, s.inventory).cost) / 100).toFixed(2)} bp`;
	};
	return [
		rows([
			["HYPE mid", `${feed.midUsd.toFixed(4)} USD · signed ${ageSeconds(feed.update)} s ago`],
			["Vault holds", `${usdc(l.usdcBalance)} USDC · ${hype(l.hypeBalance)} HYPE`],
			["Largest buy", `${usdc(l.buy.amountIn)} USDC for ${hype(l.buy.out)} HYPE · above it ${WHY[l.buy.limitedBy]}`],
			["Largest sell", `${hype(l.sell.amountIn)} HYPE for ${usdc(l.sell.out)} USDC · above it ${WHY[l.sell.limitedBy]}`],
		]),
		"",
		`${"Swap size".padEnd(16)} ${"buy HYPE".padEnd(12)} sell HYPE`,
		...LADDER_USD.map((usd) => `${`$${usd.toLocaleString("en-US")}`.padEnd(16)} ${bp(false, usd).padEnd(12)} ${bp(true, usd)}`),
	].join("\n");
}

const ADMIN_NAMES = ["mint", "pause", "blacklist", "fee", "upgrade", "ownership"];
export function tokenRows(t: PropToken): [string, string][] {
	const found = Object.entries(t.adminFunctions);
	return [
		["Token", `${t.name} (${t.symbol}) · ${t.address} · ${t.decimals} decimals`],
		["Supply", `${units(t.totalSupply, t.decimals, 2)} ${t.symbol}`],
		["Owner", t.owner ? t.owner : "none: owner() reverts"],
		["Code", t.implementation ? `EIP-1167 clone of ${t.implementation}: a fixed pointer, no upgrade path` : "not a clone: read its source"],
		["Admin functions", found.length ? found.map(([g, s]) => `${g}: ${s.join(", ")}`).join(" · ") : `none of ${ADMIN_NAMES.join(", ")} in the bytecode`],
		["Burned", `${units(t.burned, t.decimals, 2)} ${t.symbol} at 0x…dEaD`],
	];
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

export const eventLine = (e: VaultEvent) => `${e.blockNumber.toLocaleString("en-US").padStart(10)}  ${short(e.transactionHash)}  ${e.eventName.padEnd(24)} ${describe(e)}`;
