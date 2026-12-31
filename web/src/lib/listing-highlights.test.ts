import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { listingHighlights } from "./utils";

describe("listingHighlights", () => {
  it("keeps vehicle years intact, groups kilometres and limits the card to three facts", () => {
    assert.deepEqual(listingHighlights({ "Model Yılı": 2024, Kilometre: "23400", Yakıt: "Dizel", Marka: "Test" }), [
      "2024",
      "23.400 km",
      "Dizel",
    ]);
    assert.deepEqual(listingHighlights({ KM: 0 }), ["0 km"]);
  });
  it("avoids duplicate units and allows missing values", () => {
    assert.deepEqual(listingHighlights({ "m² (Net)": "85 m²", "Oda Sayısı": "2+1", Kat: "Bahçe" }), [
      "85 m²",
      "2+1",
      "Bahçe",
    ]);
    assert.deepEqual(listingHighlights({ Marka: "  ", Model: "Mini", Kapasite: "64 GB" }), ["Mini", "64 GB"]);
    assert.deepEqual(listingHighlights(null), []);
  });
});
