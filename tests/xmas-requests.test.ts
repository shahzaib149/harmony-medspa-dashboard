import test from "node:test";
import assert from "node:assert/strict";
import { parsePurchase } from "../src/lib/xmas/campaign";

test("purchase input accepts dollars and rejects bad amounts", () => {
  assert.deepEqual(parsePurchase({ purchased: true, amount: 199 }), { purchased: true, amount: 199 });
  assert.deepEqual(parsePurchase({ purchased: true, amount: "$1,299.999" }), { purchased: true, amount: 1300 });
  assert.deepEqual(parsePurchase({ purchased: false }), { purchased: false });
  assert.equal(parsePurchase({ purchased: true, amount: "abc" }), null);
  assert.equal(parsePurchase({ purchased: true, amount: -5 }), null);
  assert.equal(parsePurchase({}), null);
});
