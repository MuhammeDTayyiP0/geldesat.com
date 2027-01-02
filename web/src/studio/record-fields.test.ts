import { test } from "node:test";
import assert from "node:assert/strict";
import { changedFields, fieldError, withField } from "./record-fields";

test("Changing province drops an incompatible district, without mutating the saved record", () => {
  const saved = { city: "Adana", district: "Kozan" };
  const next = withField(saved, "city", "Ankara");
  assert.deepEqual(next, { city: "Ankara", district: "" });
  assert.deepEqual(changedFields(saved, next), ["city", "district"]);
  assert.equal(saved.district, "Kozan");
  assert.equal(withField(next, "district", "Çankaya").district, "Çankaya");
});
test("Legacy locations survive an unrelated edit and undo", () => {
  const saved = { city: "Eski il", district: "Eski ilçe", bio: "" };
  const next = withField(saved, "bio", "Metin");
  assert.deepEqual(changedFields(saved, next), ["bio"]);
  assert.deepEqual(withField(next, "bio", ""), saved);
});
test("Price changes include the currency even if the amount remains constant", () => {
  const saved = { price: "7250", currency: "TRY" };
  assert.deepEqual(changedFields(saved, withField(saved, "currency", "EUR")), ["currency"]);
  for (const price of ["", "0", "-1", "NaN", "Infinity", "1000000001"])
    assert.ok(fieldError("price", price));
  for (const price of ["1", "1.5", "1000000000"]) assert.equal(fieldError("price", price), "");
});
test("Required record fields count trimmed characters", () => {
  for (const [key, min] of [
    ["title", 5],
    ["description", 10],
    ["display_name", 2],
  ] as const) {
    assert.ok(fieldError(key, " " + "a".repeat(min - 1) + " "));
    assert.equal(fieldError(key, "a".repeat(min)), "");
  }
  assert.equal(fieldError("bio", ""), "");
  assert.equal(fieldError("phone", ""), "");
});
