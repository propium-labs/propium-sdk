// HyperCore reads for the hedge tools: HYPE book, funding, a perp position and hourly history. Public info API, no key.
import { HttpTransport, InfoClient } from "@nktkas/hyperliquid";
import type { Address } from "viem";
import type { Hour, Level } from "./hedge.ts";

const COIN = "HYPE", HOUR = 3_600_000;

export async function readHypePerp(info: InfoClient) {
	const [[meta, ctxs], book] = await Promise.all([info.metaAndAssetCtxs(), info.l2Book({ coin: COIN })]);
	const asset = meta.universe.findIndex((u) => u.name === COIN);
	if (asset < 0 || !book?.levels[0].length || !book.levels[1].length) throw new Error("HyperCore returned no HYPE book");
	const [bids, asks] = book.levels.map((side) => side.map((l): Level => ({ px: +l.px, sz: +l.sz })));
	return { asset, szDecimals: meta.universe[asset].szDecimals, mid: (bids[0].px + asks[0].px) / 2, bids, asks, fundingRate: +ctxs[asset].funding };
}
export type HypePerp = Awaited<ReturnType<typeof readHypePerp>>;

/** The account's HYPE perp size in HYPE: negative = short, 0 = none. */
export async function readHypePosition(info: InfoClient, user: Address) {
	const s = await info.clearinghouseState({ user });
	return +(s.assetPositions.find((p) => p.position.coin === COIN)?.position.szi ?? 0);
}

/** Closed hourly candles with the funding rate paid in each hour, oldest first. */
export async function readHypeHours(info: InfoClient, days: number): Promise<Hour[]> {
	const now = Math.floor(Date.now() / HOUR) * HOUR, start = now - days * 24 * HOUR;
	const rates = new Map<number, number>();
	// One funding call returns 500 hours at most.
	for (let from = start; from < now; ) {
		const page = await info.fundingHistory({ coin: COIN, startTime: from, endTime: now });
		if (!page.length) break;
		for (const f of page) rates.set(Math.floor(f.time / HOUR), +f.fundingRate);
		from = page.at(-1)!.time + 1;
	}
	const candles = await info.candleSnapshot({ coin: COIN, interval: "1h", startTime: start, endTime: now - 1 });
	// A candle that closes at hour T settles funding at T.
	const hours = candles.map((c) => ({ time: c.t + HOUR, close: +c.c, fundingRate: rates.get(c.t / HOUR + 1) }));
	const missing = hours.filter((h) => h.fundingRate === undefined).length;
	if (missing > 2) throw new Error(`HyperCore returned no funding rate for ${missing} of ${hours.length} hours`);
	return hours.map((h) => ({ ...h, fundingRate: h.fundingRate ?? 0 }));
}

export const hypercoreInfo = (isTestnet = false) => new InfoClient({ transport: new HttpTransport({ isTestnet }) });
