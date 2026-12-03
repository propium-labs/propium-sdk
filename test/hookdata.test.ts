import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeHookData, encodeHookData } from "../src/hookdata.ts";

test("hookData round-trips", () => {
	const update = { coreHeight: 1n, timestamp: 2n, mid: 30n * 10n ** 18n, sizeUsd: [1000n, 25000n, 100000n, 500000n], slipBps: [28, 142, 285, 636] } as const;
	const sig = `0x${"ab".repeat(65)}` as const;
	const d = decodeHookData(encodeHookData(update, sig));
	assert.deepEqual(d.update, update);
	assert.equal(d.signature, sig);
});
