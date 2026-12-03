import assert from "node:assert/strict";
import { test } from "node:test";
import { readVault } from "../src/vault.ts";

test("readVault maps every read into a typed object", async () => {
	const values: Record<string, unknown> = {
		params: [10, 20, 5, 5_000n, 5_000n, 1_000n, 50], inventory: 10n, hedged: 0n, netDelta: 10n,
		navPerShare: 1_000_000n, totalAssets: 600_000_000_000n, paused: false, hedgeOpen: false,
	};
	const calls: string[] = [];
	const client = { readContract: async ({ functionName }: { functionName: string }) => (calls.push(functionName), values[functionName]) };
	const v = await readVault(client as never, "0x0000000000000000000000000000000000000001");
	assert.equal(v.params.feeBps, 10);
	assert.equal(v.params.maxInventory, 5_000n);
	assert.equal(v.totalAssets, 600_000_000_000n);
	assert.equal(calls.length, 8);
});
