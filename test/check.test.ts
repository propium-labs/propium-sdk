import assert from "node:assert/strict";
import { test } from "node:test";
import { adminFunctions, cloneTarget } from "../src/token.ts";
import { parseAmount } from "../src/format.ts";
import { swapCheck } from "../src/quote.ts";

const e18 = 10n ** 18n;
const base = { sellHype: true, amountIn: 10n * e18, out: 600_000_000n, paused: false, outputBalance: 1_000_000_000n, inventory: 0n, hedged: 0n, maxInventory: 100n * e18, maxNetDelta: 100n * e18 };

test("swapCheck follows beforeSwap: pause, liquidity, inventory cap, net delta cap", () => {
	assert.deepEqual(swapCheck(base), { ok: true, reason: null, inventoryAfter: 10n * e18 });
	assert.equal(swapCheck({ ...base, paused: true, outputBalance: 0n }).reason, "IsPaused");
	assert.equal(swapCheck({ ...base, outputBalance: 0n }).reason, "InsufficientLiquidity");
	assert.equal(swapCheck({ ...base, inventory: 91n * e18 }).reason, "InventoryCap");
	assert.equal(swapCheck({ ...base, inventory: 90n * e18 }).reason, null); // exactly at the cap is allowed
	assert.equal(swapCheck({ ...base, maxNetDelta: 5n * e18 }).reason, "NetDeltaCap");
	assert.equal(swapCheck({ ...base, sellHype: false, amountIn: 600_000_000n, out: 10n * e18, outputBalance: 20n * e18 }).inventoryAfter, -10n * e18);
});

test("cloneTarget reads an EIP-1167 proxy and nothing else", () => {
	assert.equal(cloneTarget("0x363d3d373d3d3d363d7310b0292fb853966d3039d80bbef98b1a9507f55f5af43d82803e903d91602b57fd5bf3"), "0x10B0292Fb853966d3039D80BbEF98B1A9507F55F");
	assert.equal(cloneTarget("0x6080604052"), null);
	assert.equal(cloneTarget(undefined), null);
});

test("adminFunctions finds PUSH4 selectors and skips PUSH data", () => {
	assert.deepEqual(adminFunctions("0x6340c10f19638456cb59"), { mint: ["mint(address,uint256)"], pause: ["pause()"] });
	assert.deepEqual(adminFunctions("0x646340c10f19"), {}); // the 63 is data of a PUSH5, not an opcode
	assert.deepEqual(adminFunctions("0x6342966c68"), {}); // burn(uint256) is not an admin function
});

test("parseAmount is exact and rejects anything but digits and one dot", () => {
	assert.equal(parseAmount("12.5", 6), 12_500_000n);
	assert.equal(parseAmount("1", 18), e18);
	assert.throws(() => parseAmount("1e3", 6));
	assert.throws(() => parseAmount("-1", 6));
});
