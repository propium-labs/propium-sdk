import { test } from "node:test";
import assert from "node:assert/strict";
import { getAddress } from "viem";
import { FEED_SIGNER, PROP_HYPE_POOL_ID, PROP_TOKEN } from "../src/index.ts";

test("published addresses are checksummed", () => {
	assert.equal(getAddress(PROP_TOKEN), PROP_TOKEN);
	assert.equal(getAddress(FEED_SIGNER), FEED_SIGNER);
	assert.match(PROP_HYPE_POOL_ID, /^0x[0-9a-f]{64}$/);
});
