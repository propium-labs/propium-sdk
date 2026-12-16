// Hedge math for a vault depositor (or any HYPE holder): how big the short must be, when to trade, and what it did in the past.
// Pure functions. bin/hedge.ts runs them in a loop; src/hypercore.ts reads the market.
export type Level = { px: number; sz: number };

const MIN_ORDER_USD = 10; // HyperCore rejects smaller orders
const TAKER_FEE = 0.00045; // HyperCore base tier; a lower tier makes the hedge cheaper

/** At most 5 significant figures and (6 - szDecimals) decimals, rounded toward the stricter side of the limit. */
export function limitPx(px: number, isBuy: boolean, szDecimals: number): string {
	const dec = Math.max(0, Math.min(6 - szDecimals, 5 - Math.floor(px).toString().length));
	const scaled = +(px * 10 ** dec).toFixed(6); // drops float noise such as 2985.1000000000004
	return ((isBuy ? Math.floor(scaled) : Math.ceil(scaled)) / 10 ** dec).toFixed(dec);
}

export type HedgeInput = {
	exposure: number; // HYPE you hold, for example your part of the vault
	position: number; // your HYPE perp position on HyperCore, negative = short
	mid: number;
	szDecimals: number;
	ratio?: number; // part of the exposure to hedge, 0 to 1 (default 1)
	bandPct?: number; // trade only when the short is off by this % of the target (default 5)
	slipBps?: number; // price limit distance from mid (default 50)
	maxShort?: number; // the short never grows past this many HYPE
};
export type HedgeOrder = { isBuy: boolean; sz: string; px: string; reduceOnly: boolean };
export type HedgePlan = { target: number; net: number; order: HedgeOrder | null; why: string };

/** One decision: hold, or one IOC order that moves the short to its target. It never plans a long position. */
export function planHedge(a: HedgeInput): HedgePlan {
	const { exposure, position, mid, szDecimals, ratio = 1, bandPct = 5, slipBps = 50, maxShort = Infinity } = a;
	if (![exposure, position, mid].every(Number.isFinite) || exposure < 0 || mid <= 0) throw new Error("exposure, position and mid must be real numbers");
	if (!(ratio >= 0 && ratio <= 1) || !(bandPct >= 0 && bandPct <= 100) || !(slipBps > 0 && slipBps <= 500) || !(maxShort > 0)) throw new Error("ratio 0 to 1, band 0 to 100 %, slippage 1 to 500 bp, max above 0");
	if (position > 0) throw new Error("the account holds a long HYPE perp; use an account with no other HYPE position");
	const unit = 10 ** szDecimals;
	const target = -Math.floor(+(Math.min(exposure * ratio, maxShort) * unit).toFixed(6)) / unit || 0;
	const delta = Math.round((target - position) * unit) / unit;
	const net = exposure + position;
	const hold = (why: string) => ({ target, net, order: null, why });
	const size = Math.abs(delta);
	if (size === 0) return hold("on target");
	if (size < (Math.abs(target) * bandPct) / 100) return hold(`inside the ${bandPct}% band`);
	if (size * mid < MIN_ORDER_USD) return hold(`under the $${MIN_ORDER_USD} minimum order`);
	const isBuy = delta > 0;
	const px = limitPx(mid * (1 + ((isBuy ? 1 : -1) * slipBps) / 10_000), isBuy, szDecimals);
	return { target, net, order: { isBuy, sz: size.toFixed(szDecimals), px, reduceOnly: isBuy }, why: isBuy ? "short too big" : "short too small" };
}

/** Fill `sz` against one side of the book, best price first, no worse than `limit`. The paper mode and cost estimates use it. */
export function walkBook(levels: Level[], isBuy: boolean, sz: number, limit = isBuy ? Infinity : 0) {
	let left = sz, notional = 0;
	for (const l of levels) {
		if (left <= 1e-9 || (isBuy ? l.px > limit : l.px < limit)) break;
		const take = Math.min(left, l.sz);
		notional += take * l.px;
		left -= take;
	}
	const filled = left <= 1e-9 ? sz : sz - left;
	return { filled, avgPx: filled > 0 ? notional / filled : 0 };
}

export type Hour = { time: number; close: number; fundingRate: number }; // fundingRate: hourly, positive = longs pay shorts

/**
 * What a constant short would have done to `hype` HYPE over past hours: price PnL, funding and two taker fees.
 * shortcut: hourly closes stand in for the oracle price and the fill price, use trades and oracle history for an exact figure
 */
export function replayHedge(hours: Hour[], hype: number, ratio = 1) {
	if (hours.length < 2) throw new Error("replay needs at least 2 hours of prices");
	const p0 = hours[0].close, short = hype * ratio;
	let funding = 0;
	const fee = (px: number) => short * px * TAKER_FEE;
	const points = hours.map((h, i) => {
		if (i) funding += short * h.close * h.fundingRate;
		const unhedged = hype * (h.close - p0);
		const fees = fee(p0) + (i === hours.length - 1 ? fee(h.close) : 0);
		return { time: h.time, unhedged, hedged: unhedged + short * (p0 - h.close) + funding - fees, fees };
	});
	const drawdown = (k: "unhedged" | "hedged") => {
		let peak = 0, worst = 0;
		for (const p of points) {
			peak = Math.max(peak, p[k]);
			worst = Math.max(worst, peak - p[k]);
		}
		return worst;
	};
	const last = points.at(-1)!;
	return { points, from: p0, to: hours.at(-1)!.close, unhedged: last.unhedged, hedged: last.hedged, funding, fees: last.fees, drawdown: { unhedged: drawdown("unhedged"), hedged: drawdown("hedged") } };
}
export type Replay = ReturnType<typeof replayHedge>;
