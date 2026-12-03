import assert from "node:assert/strict";
import { test } from "node:test";
import { ageSeconds, parseUpdate } from "../src/feed.ts";

const raw = { coreHeight: "1764700000000", timestamp: "1764700000", mid: "58364000000000000000", sizeUsd: [1000, 25000, 100000, 500000], slipBps: [72, 197, 476, 1608] };

test("parseUpdate turns the JSON strings into bigints", () => {
	const u = parseUpdate(raw);
	assert.equal(u.mid, 58_364n * 10n ** 15n);
	assert.deepEqual(u.sizeUsd, [1000n, 25000n, 100000n, 500000n]);
	assert.equal(ageSeconds(u, 1_764_700_007_900), 7);
});

test("parseUpdate rejects a table that is not four sizes", () => {
	assert.throws(() => parseUpdate({ ...raw, sizeUsd: [1000] }), /4 sizes/);
});
