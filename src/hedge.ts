// Hedge math for a vault depositor (or any HYPE holder): how big the short must be, when to trade, and what it did in the past.
// Pure functions. bin/hedge.ts runs them in a loop; src/hypercore.ts reads the market.
export type Level = { px: number; sz: number };

const MIN_ORDER_USD = 10; // HyperCore rejects smaller orders
const TAKER_FEE = 0.00045; // HyperCore base tier; a lower tier makes the hedge cheaper
const REARM = 0.01; // bull mode: an open short closes only 1% above the floor, so a price that sits on the floor does not open and close it each check

/** Bull mode: hedge only while HYPE trades under `floor`. No floor = always hedge. */
export function floorArmed(mid: number, floor: number | undefined, shortOpen: boolean): boolean {
	return floor === undefined || mid < floor || (shortOpen && mid < floor * (1 + REARM));
}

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
	floor?: number; // bull mode: no short while HYPE is at or above this price
};
export type HedgeOrder = { isBuy: boolean; sz: string; px: string; reduceOnly: boolean };
export type HedgePlan = { target: number; net: number; order: HedgeOrder | null; why: string };

/** One decision: hold, or one IOC order that moves the short to its target. It never plans a long position. */
export function planHedge(a: HedgeInput): HedgePlan {
	const { exposure, position, mid, szDecimals, ratio = 1, bandPct = 5, slipBps = 50, maxShort = Infinity, floor } = a;
	if (![exposure, position, mid].every(Number.isFinite) || exposure < 0 || mid <= 0) throw new Error("exposure, position and mid must be real numbers");
	if (!(ratio >= 0 && ratio <= 1) || !(bandPct >= 0 && bandPct <= 100) || !(slipBps > 0 && slipBps <= 500) || !(maxShort > 0) || !(floor === undefined || floor > 0)) throw new Error("ratio 0 to 1, band 0 to 100 %, slippage 1 to 500 bp, max and floor above 0");
	if (position > 0) throw new Error("the account holds a long HYPE perp; use an account with no other HYPE position");
	const unit = 10 ** szDecimals;
	const armed = floorArmed(mid, floor, position < 0);
	const target = armed ? -Math.floor(+(Math.min(exposure * ratio, maxShort) * unit).toFixed(6)) / unit || 0 : 0;
	const delta = Math.round((target - position) * unit) / unit;
	const net = exposure + position;
	const hold = (why: string) => ({ target, net, order: null, why });
	const size = Math.abs(delta);
	if (size === 0) return hold(armed ? "on target" : `HYPE above the ${floor} floor: no short`);
	if (size < (Math.abs(target) * bandPct) / 100) return hold(`inside the ${bandPct}% band`);
	if (size * mid < MIN_ORDER_USD) return hold(`under the $${MIN_ORDER_USD} minimum order`);
	const isBuy = delta > 0;
	const px = limitPx(mid * (1 + ((isBuy ? 1 : -1) * slipBps) / 10_000), isBuy, szDecimals);
	const why = !armed ? `HYPE back above the ${floor} floor: close the short` : isBuy ? "short too big" : position === 0 && floor !== undefined ? `HYPE under the ${floor} floor: open the short` : "short too small";
	return { target, net, order: { isBuy, sz: size.toFixed(szDecimals), px, reduceOnly: isBuy }, why };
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
 * What the hedge would have done to `hype` HYPE over past hours: price PnL, funding and taker fees.
 * With `floor` (bull mode) the short is open only while the hourly close is under the floor, and each open or close pays the fee.
 * shortcut: hourly closes stand in for the oracle price and the fill price, use trades and oracle history for an exact figure
 */
export function replayHedge(hours: Hour[], hype: number, ratio = 1, floor?: number) {
	if (hours.length < 2) throw new Error("replay needs at least 2 hours of prices");
	const p0 = hours[0].close, full = hype * ratio;
	let funding = 0, fees = 0, pnl = 0, short = 0, prev = p0, switches = 0, hoursHedged = 0;
	const points = hours.map((h, i) => {
		pnl += short * (prev - h.close);
		if (i) funding += short * h.close * h.fundingRate;
		const want = floorArmed(h.close, floor, short > 0) ? full : 0;
		if (want !== short) (fees += Math.abs(want - short) * h.close * TAKER_FEE), (switches += 1), (short = want);
		if (short > 0 && i < hours.length - 1) hoursHedged += 1;
		const closeFee = i === hours.length - 1 ? short * h.close * TAKER_FEE : 0;
		prev = h.close;
		const unhedged = hype * (h.close - p0);
		return { time: h.time, unhedged, hedged: unhedged + pnl + funding - fees - closeFee, fees: fees + closeFee };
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
	return { points, from: p0, to: hours.at(-1)!.close, floor, unhedged: last.unhedged, hedged: last.hedged, funding, fees: last.fees, switches, hoursHedged, drawdown: { unhedged: drawdown("unhedged"), hedged: drawdown("hedged") } };
}
export type Replay = ReturnType<typeof replayHedge>;

/** What a short of `hype` HYPE collected in funding over past hours: positive = the short was paid. */
export function fundingCarry(hours: Hour[], hype: number) {
	if (hours.length < 24) throw new Error("carry needs at least 24 hours of funding");
	const days = new Map<number, number>();
	let usd = 0, rate = 0, paidHours = 0;
	for (const h of hours) {
		const got = hype * h.close * h.fundingRate;
		usd += got;
		rate += h.fundingRate;
		if (h.fundingRate > 0) paidHours += 1;
		const d = Math.floor(h.time / 86_400_000);
		days.set(d, (days.get(d) ?? 0) + got);
	}
	const daily = [...days.values()];
	return {
		hours: hours.length, usd, paidShare: paidHours / hours.length,
		// simple sum of hourly rates, scaled to 365 days; not compounded
		yearPct: ((rate * 24 * 365) / hours.length) * 100,
		bestDay: Math.max(...daily), worstDay: Math.min(...daily), daysPaid: daily.filter((x) => x > 0).length, dayCount: daily.length,
	};
}
export type Carry = ReturnType<typeof fundingCarry>;
