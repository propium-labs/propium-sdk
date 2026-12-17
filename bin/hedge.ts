#!/usr/bin/env node
// propium-hedge: keeps a HYPE short on your own HyperCore account equal to the HYPE behind your vault shares.
// Paper mode by default: real market data, pretend fills, no key. Only --live with an API agent key places orders.
import { parseArgs } from "node:util";
import { createPublicClient, formatUnits, http, isAddress, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ExchangeClient, HttpTransport } from "@nktkas/hyperliquid";
import { carryLines, fundingCarry, hedgeLines, hypercoreInfo, parseAmount, planHedge, readDepositorHype, readHypeHours, readHypePerp, readHypePosition, replayHedge, replayLines, walkBook } from "../src/index.ts";

const HELP = `propium-hedge: hedge the HYPE you hold with a short on your own HyperCore account

  propium-hedge run <address>     follow the HYPE behind this depositor's Propium vault shares
  propium-hedge run --hype N      follow a fixed amount of HYPE
  propium-hedge plan <address> | --hype N    show the short, its cost and funding once
  propium-hedge replay --hype N [--days 30]  what the hedge would have done over past days
  propium-hedge carry --hype N [--days 30]   funding the short collected over past days

  --ratio 1        part of the exposure to hedge, 0 to 1
  --floor P        bull mode: no short while HYPE is at or above P. The short opens under P and
                   closes 1% above it, so you keep the upside and hedge the drop
  --band 5         trade only when the short is off by more than this % of its target
  --slip 50        price limit of each order, in bp from mid
  --every 30       seconds between checks, 15 or more
  --max N          the short never grows past N HYPE (required with --live)
  --rpc URL        Elysium RPC (default: ELYSIUM_RPC_URL or the public RPC)

Paper mode is the default: real prices, pretend fills, no key.
  --live           place real orders. Needs HEDGE_ACCOUNT (your HyperCore address) and HEDGE_KEY (the key of
                   an API agent you approved for it; an agent can trade but cannot withdraw)
  --testnet        use the HyperCore testnet for the market, the account and the orders`;

// Two decimals without a "-0.00".
const two = (n: number) => (Math.round(n * 100) / 100 || 0).toFixed(2);
const fail = (m: string): never => { throw new Error(m); };

async function main() {
	const { values: f, positionals: [cmd, address] } = parseArgs({
		allowPositionals: true,
		options: {
			hype: { type: "string" }, days: { type: "string" }, ratio: { type: "string" }, band: { type: "string" }, slip: { type: "string" }, every: { type: "string" },
			max: { type: "string" }, floor: { type: "string" }, rpc: { type: "string" }, live: { type: "boolean" }, testnet: { type: "boolean" },
		},
	});
	if (!["run", "plan", "replay", "carry"].includes(cmd)) return console.log(HELP);
	const num = (k: "hype" | "days" | "ratio" | "band" | "slip" | "every" | "max" | "floor", fallback: number, lo: number, hi: number) => {
		const v = f[k] === undefined ? fallback : Number(f[k] || NaN);
		return v >= lo && v <= hi ? v : fail(`--${k} must be a number from ${lo} to ${hi}`);
	};
	const ratio = num("ratio", 1, 0, 1), info = hypercoreInfo(f.testnet);
	const floor = f.floor === undefined ? undefined : num("floor", NaN, 0.0001, 1e6);

	if (cmd === "carry") {
		const hype = num("hype", NaN, 0.01, 1e7), days = num("days", 30, 1, 180);
		return console.log(carryLines(fundingCarry(await readHypeHours(info, days), hype), hype, days));
	}
	if (cmd === "replay") {
		const hype = num("hype", NaN, 0.01, 1e7), days = num("days", 30, 1, 180);
		const hours = await readHypeHours(info, days);
		return console.log(replayLines(replayHedge(hours, hype, ratio), hype, ratio, floor === undefined ? undefined : replayHedge(hours, hype, ratio, floor)));
	}

	if ((address === undefined) === (f.hype === undefined)) fail("pass a depositor address or --hype N, one of them");
	if (address !== undefined && !isAddress(address)) fail(`not a valid address (check the checksum): ${address}`);
	const fixed = f.hype === undefined ? undefined : +formatUnits(parseAmount(f.hype, 18), 18);
	const client = createPublicClient({ transport: http(f.rpc ?? process.env.ELYSIUM_RPC_URL ?? "https://rpc.elysium.kinetiq.xyz") });
	const exposureNow = async () => fixed ?? +formatUnits(await readDepositorHype(client, address as Address), 18);
	if (cmd === "plan") return console.log(hedgeLines(await readHypePerp(info), await exposureNow(), ratio, floor));

	const bandPct = num("band", 5, 0, 100), slipBps = num("slip", 50, 1, 500), every = num("every", 30, 15, 86_400);
	const maxShort = num("max", Infinity, 0.01, Infinity);
	const account = process.env.HEDGE_ACCOUNT as Address;
	let exchange: ExchangeClient | undefined;
	if (f.live) {
		const key = process.env.HEDGE_KEY;
		if (!key || !isAddress(account ?? "")) fail("--live needs HEDGE_ACCOUNT and HEDGE_KEY");
		if (maxShort === Infinity) fail("--live needs --max, the largest short you accept in HYPE");
		const agent = privateKeyToAccount(key as `0x${string}`);
		if (agent.address.toLowerCase() === account.toLowerCase()) fail("HEDGE_KEY is the account's own key. Make an API agent on HyperCore and use its key: an agent cannot withdraw");
		exchange = new ExchangeClient({ transport: new HttpTransport({ isTestnet: f.testnet }), wallet: agent });
	}

	console.log(`${exchange ? "LIVE" : "PAPER"}${f.testnet ? " testnet" : ""} · hedging ${ratio * 100}% of ${fixed === undefined ? `the HYPE behind ${address}` : `${fixed} HYPE`} ${floor === undefined ? "" : ` · bull mode, floor ${floor}`} · band ${bandPct}% · check every ${every} s`);
	let paper = 0, stop = false;
	const wake = new AbortController();
	process.on("SIGINT", () => { stop = true; wake.abort(); });

	while (!stop) {
		try {
			// Any failed read throws, so a pass never trades on a value it could not read.
			const [exposure, market, position] = await Promise.all([exposureNow(), readHypePerp(info), exchange ? readHypePosition(info, account) : paper]);
			const plan = planHedge({ exposure, position, mid: market.mid, szDecimals: market.szDecimals, ratio, bandPct, slipBps, maxShort, floor });
			const at = new Date().toISOString().slice(11, 19);
			const state = `HYPE ${market.mid.toFixed(3)} · exposure ${two(exposure)} · short ${Math.abs(position).toFixed(2)} · net ${two(plan.net)}`;
			if (!plan.order) console.log(`${at}  ${state} · hold: ${plan.why}`);
			else {
				const { isBuy, sz, px, reduceOnly } = plan.order;
				console.log(`${at}  ${state}\n          ${isBuy ? "buy" : "sell"} ${sz} HYPE, limit ${px}: ${plan.why}`);
				let filled = 0, avgPx = 0;
				if (exchange) {
					// expiresAfter: a delayed request cannot land after the next check has read the position.
					const r = await exchange.order({ orders: [{ a: market.asset, b: isBuy, p: px, s: sz, r: reduceOnly, t: { limit: { tif: "Ioc" } } }], grouping: "na" }, { expiresAfter: Date.now() + 10_000 });
					const s = r.response.data.statuses[0];
					if (typeof s === "object" && "filled" in s) [filled, avgPx] = [+s.filled.totalSz, +s.filled.avgPx];
				} else {
					({ filled, avgPx } = walkBook(isBuy ? market.asks : market.bids, isBuy, +sz, +px));
					paper += isBuy ? filled : -filled;
				}
				const net = plan.net + (isBuy ? filled : -filled);
				console.log(`          ${exchange ? "filled" : "paper fill"} ${filled.toFixed(market.szDecimals)} at ${avgPx.toFixed(3)} · net now ${two(net)} HYPE`);
			}
		} catch (e) {
			console.error(`${new Date().toISOString().slice(11, 19)}  no trade: ${(e as { shortMessage?: string }).shortMessage ?? (e as Error).message}`);
		}
		await new Promise<void>((res) => { if (stop) return res(); const t = setTimeout(res, every * 1000); wake.signal.addEventListener("abort", () => { clearTimeout(t); res(); }, { once: true }); });
	}
	console.log(exchange ? "Stopped. Your short stays open on HyperCore: close it there if you do not want it." : "Stopped.");
}

main().catch((e) => { console.error(e.shortMessage ?? e.message); process.exit(1); });
