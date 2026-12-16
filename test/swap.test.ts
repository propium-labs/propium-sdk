import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeFunctionData, erc20Abi } from "viem";
import { propiumRouterAbi } from "../src/abi.ts";
import { ROUTER, USDC, WHYPE } from "../src/constants.ts";
import { maxSwap, quoteFromFeed } from "../src/quote.ts";
import { buildSwap } from "../src/swap.ts";

const e18 = 10n ** 18n;
const update = { mid: 60n * e18, sizeUsd: [1_000n, 25_000n, 100_000n, 500_000n], slipBps: [72, 197, 476, 1608] };
const params = { feeBps: 10, skewBps: 20, maxInventory: 100n * e18, maxNetDelta: 100n * e18 };
const vault = { update, params, paused: false, inventory: 0n, hedged: 0n, usdcBalance: 1_000_000n * 10n ** 6n, hypeBalance: 1_000n * e18 };

test("maxSwap stops at the inventory cap, to the last wei", () => {
	assert.deepEqual([maxSwap({ ...vault, sellHype: true })].map((l) => [l.amountIn, l.limitedBy]), [[100n * e18, "InventoryCap"]]);
	assert.equal(maxSwap({ ...vault, sellHype: true, inventory: 40n * e18 }).amountIn, 60n * e18);
	assert.equal(maxSwap({ ...vault, sellHype: true, inventory: -100n * e18 }).amountIn, 200n * e18); // the widest swing
	const buy = maxSwap({ ...vault, sellHype: false });
	assert.ok(buy.out <= 100n * e18 && buy.out > 99_999n * 10n ** 15n);
	assert.ok(quoteFromFeed(update, false, buy.amountIn + 1n, params, 0n).out > 100n * e18);
	assert.equal(buy.limitedBy, "InventoryCap");
});

test("maxSwap reports the vault's balance, net delta and pause", () => {
	const sell = maxSwap({ ...vault, sellHype: true, usdcBalance: 600n * 10n ** 6n });
	assert.ok(sell.out <= 600_000_000n && sell.out > 599_999_990n);
	assert.equal(sell.limitedBy, "InsufficientLiquidity");
	assert.equal(maxSwap({ ...vault, sellHype: true, params: { ...params, maxNetDelta: 5n * e18 } }).limitedBy, "NetDeltaCap");
	assert.deepEqual(maxSwap({ ...vault, sellHype: false, hypeBalance: 0n }), { amountIn: 0n, out: 0n, limitedBy: "InsufficientLiquidity" });
	assert.deepEqual(maxSwap({ ...vault, sellHype: true, paused: true }), { amountIn: 0n, out: 0n, limitedBy: "IsPaused" });
});

const q = { sellHype: true, amountIn: e18, contract: { out: 60_000_000n, cost: 0n }, feed: { hookData: "0x1234", update: { timestamp: 1_000n } }, check: { ok: true, reason: null, inventoryAfter: e18 } } as never as Parameters<typeof buildSwap>[0];

test("buildSwap approves the exact input and sets minOut and the deadline", () => {
	const t = buildSwap(q, { slippageBps: 25 });
	assert.equal(t.approve.to, WHYPE);
	assert.deepEqual(decodeFunctionData({ abi: erc20Abi, data: t.approve.data }).args, [ROUTER, e18]);
	assert.equal(t.swap.to, ROUTER);
	assert.deepEqual(decodeFunctionData({ abi: propiumRouterAbi, data: t.swap.data }).args, [true, e18, 59_850_000n, 1_060n, "0x1234"]);
	assert.equal(buildSwap({ ...q, sellHype: false }).approve.to, USDC);
});

test("buildSwap refuses a swap the vault would revert and a bad slippage", () => {
	assert.throws(() => buildSwap({ ...q, check: { ok: false, reason: "InventoryCap", inventoryAfter: 0n } }), /InventoryCap/);
	assert.throws(() => buildSwap(q, { slippageBps: 1001 }), /slippageBps/);
	assert.throws(() => buildSwap(q, { slippageBps: 0.5 }), /slippageBps/);
});
