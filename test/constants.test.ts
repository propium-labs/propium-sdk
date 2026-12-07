import { test } from "node:test";
import assert from "node:assert/strict";
import { getAddress } from "viem";
import { FEED_SIGNER, PROP_HYPE_POOL_ID, PROP_TOKEN, ROUTER, USDC, VAULT, WHYPE } from "../src/index.ts";

test("published addresses are checksummed", () => {
	assert.equal(getAddress(PROP_TOKEN), PROP_TOKEN);
	assert.equal(getAddress(FEED_SIGNER), FEED_SIGNER);
	for (const a of [VAULT, ROUTER, USDC, WHYPE]) assert.equal(getAddress(a), a);
	assert.match(PROP_HYPE_POOL_ID, /^0x[0-9a-f]{64}$/);
});
