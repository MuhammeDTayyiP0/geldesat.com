import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cleanPhone, listingHighlights, formatNumber, formatPrice, lastSeenLabel } from "./format";

describe("mobile format helpers", () => {
  it("formats prices and numbers cleanly", () => {
    assert.equal(formatPrice(1500, "TRY"), "1.500 ₺");
    assert.equal(formatPrice(250, "USD"), "$250");
    assert.equal(formatNumber(123456), "123.456");
  });

  it("normalizes Turkish phone numbers", () => {
    assert.equal(cleanPhone("+90 (532) 123 45 67"), "05321234567");
    assert.equal(cleanPhone("5321234567"), "05321234567");
  });

  it("guards invalid dates in lastSeenLabel", () => {
    assert.equal(lastSeenLabel(false, null), "");
    assert.equal(lastSeenLabel(false, "not-a-date"), "");
  });
});

describe("listingHighlights", () => {
  it("keeps vehicle years intact, groups kilometres and limits the card to three facts", () => {
    assert.deepEqual(listingHighlights({ "Model Yılı": 2024, Kilometre: "23400", Yakıt: "Dizel", Marka: "Test" }), ["2024", "23.400 km", "Dizel"]);
    assert.deepEqual(listingHighlights({ KM: 0 }), ["0 km"]);
  });
  it("avoids duplicate units and allows missing values", () => {
    assert.deepEqual(listingHighlights({ "m² (Net)": "85 m²", "Oda Sayısı": "2+1", Kat: "Bahçe" }), ["85 m²", "2+1", "Bahçe"]);
    assert.deepEqual(listingHighlights({ Marka: "  ", Model: "Mini", Kapasite: "64 GB" }), ["Mini", "64 GB"]);
    assert.deepEqual(listingHighlights(null), []);
  });
});
