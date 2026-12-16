import assert from "node:assert/strict";
import { test } from "node:test";
import { limitPx, planHedge, replayHedge, walkBook } from "../src/hedge.ts";

const base = { exposure: 100, position: 0, mid: 60, szDecimals: 2 };

test("planHedge opens, shrinks and closes the short, and never goes long", () => {
	assert.deepEqual(planHedge(base).order, { isBuy: false, sz: "100.00", px: "59.700", reduceOnly: false });
	assert.deepEqual(planHedge({ ...base, exposure: 40, position: -100 }).order, { isBuy: true, sz: "60.00", px: "60.300", reduceOnly: true });
	const close = planHedge({ ...base, exposure: 0, position: -0.5 });
	assert.deepEqual([close.target, close.order?.sz, close.order?.reduceOnly], [0, "0.50", true]);
	assert.equal(planHedge({ ...base, exposure: 12.349 }).target, -12.34); // rounds toward a smaller short
	assert.equal(planHedge({ ...base, exposure: 1.1 }).target, -1.1); // no float loss
	assert.equal(planHedge({ ...base, ratio: 0.5 }).target, -50);
	assert.equal(planHedge({ ...base, maxShort: 30 }).order?.sz, "30.00");
});

test("planHedge holds inside the band, on target and under the minimum order", () => {
	assert.match(planHedge({ ...base, position: -96 }).why, /band/);
	assert.ok(planHedge({ ...base, position: -94 }).order);
	assert.equal(planHedge({ ...base, position: -100 }).why, "on target");
	assert.match(planHedge({ ...base, exposure: 0.1 }).why, /minimum/);
	assert.equal(planHedge({ ...base, exposure: 0 }).why, "on target");
});

test("planHedge refuses bad numbers and an account that is already long", () => {
	for (const bad of [{ exposure: NaN }, { exposure: -1 }, { mid: 0 }, { position: NaN }, { ratio: 1.5 }, { slipBps: 0 }, { maxShort: 0 }]) assert.throws(() => planHedge({ ...base, ...bad }));
	assert.throws(() => planHedge({ ...base, position: 5 }), /long/);
});

test("limitPx keeps 5 significant figures and rounds to the stricter side", () => {
	assert.equal(limitPx(64.35678, false, 2), "64.357");
	assert.equal(limitPx(64.35678, true, 2), "64.356");
	assert.equal(limitPx(64.4, false, 2), "64.400");
	assert.equal(limitPx(123.456, true, 2), "123.45");
	assert.equal(limitPx(9.87654, true, 2), "9.8765");
});

test("walkBook fills best price first and stops at the limit", () => {
	const bids = [{ px: 60, sz: 10 }, { px: 59, sz: 10 }, { px: 50, sz: 10 }];
	assert.deepEqual(walkBook(bids, false, 15), { filled: 15, avgPx: 895 / 15 });
	assert.deepEqual(walkBook(bids, false, 30, 59), { filled: 20, avgPx: 59.5 });
	assert.deepEqual(walkBook([], true, 1), { filled: 0, avgPx: 0 });
});

test("replayHedge: a full hedge leaves funding minus fees, a half hedge half the move", () => {
	const hours = [60, 50, 40].map((close, i) => ({ time: i * 3_600_000, close, fundingRate: 0.001 }));
	const r = replayHedge(hours, 10);
	const funding = 10 * 50 * 0.001 + 10 * 40 * 0.001, fees = (600 + 400) * 0.00045;
	assert.equal(r.unhedged, -200);
	assert.ok(Math.abs(r.hedged - (funding - fees)) < 1e-9);
	assert.ok(Math.abs(r.fees - fees) < 1e-9);
	assert.equal(r.drawdown.unhedged, 200);
	assert.ok(Math.abs(replayHedge(hours, 10, 0.5).hedged - (-100 + (funding - fees) / 2)) < 1e-9);
	assert.throws(() => replayHedge(hours.slice(0, 1), 10));
});
