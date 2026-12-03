// Expected values are the ones asserted in propium-contracts test/PropiumVault.t.sol.
import assert from "node:assert/strict";
import { test } from "node:test";
import { quote, skew, slippage } from "../src/quote.ts";

const table = { sizeUsd: [1_000n, 25_000n, 100_000n, 500_000n], slipBps: [28, 142, 285, 636] };
const params = { feeBps: 10, skewBps: 20, maxInventory: 5_000n * 10n ** 18n };
const mid = 30n * 10n ** 18n;
const e18 = 10n ** 18n;

test("slippage matches the contract's table walk", () => {
	assert.equal(slippage(table, 500n), 28n);
	assert.equal(slippage(table, 25_000n), 142n);
	assert.equal(slippage(table, 62_500n), 213n);
	assert.equal(slippage(table, 900_000n), 987n);
});

test("selling 10 HYPE at zero inventory costs 0.28 bp slip + 10 bp fee", () => {
	const q = quote({ sellHype: true, amountIn: 10n * e18, mid, table, params, inventory: 0n });
	assert.equal(q.cost, 1028n);
	assert.equal(q.out, (300_000_000n * (1_000_000n - 1028n)) / 1_000_000n);
});

test("buying with 3,000 USDC returns just under 100 HYPE", () => {
	const q = quote({ sellHype: false, amountIn: 3_000_000_000n, mid, table, params, inventory: 0n });
	assert.ok(q.out < 100n * e18 && q.out > (998n * e18) / 10n);
});

test("skew at 2,000 HYPE long is 800 and makes selling costlier than buying", () => {
	const inventory = 2_000n * e18;
	assert.equal(skew(params, inventory), 800n);
	const sell = quote({ sellHype: true, amountIn: e18, mid, table, params, inventory });
	const buy = quote({ sellHype: false, amountIn: 30_000_000n, mid, table, params, inventory });
	assert.ok(sell.cost > buy.cost);
});

test("cost never goes negative and caps below 100%", () => {
	const long = quote({ sellHype: false, amountIn: 1_000_000n, mid, table, params: { ...params, skewBps: 200, feeBps: 0 }, inventory: params.maxInventory });
	assert.equal(long.cost, 0n);
	const huge = quote({ sellHype: true, amountIn: 1n, mid, table: { ...table, slipBps: [2_000_000, 2_000_000, 2_000_000, 2_000_000] }, params, inventory: 0n });
	assert.equal(huge.cost, 999_999n);
});

test("quoteFromFeed uses the update's mid and table", async () => {
	const { quoteFromFeed } = await import("../src/quote.ts");
	const q = quoteFromFeed({ mid, ...table }, true, 10n * e18, params, 0n);
	assert.equal(q.cost, 1028n);
});
