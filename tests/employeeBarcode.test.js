const test = require("node:test");
const assert = require("node:assert/strict");

test("barcode matching ignores whitespace and case while keeping exact identity", async () => {
  const { findStockItemByCode, normalizeBarcode } = await import("../src/lib/employeeBarcode.js");
  const items = [
    { itemKey: "variant-a", sku: "AF-OUD-50", barcode: "6291234567890", name: "Oud 50ml" },
    { itemKey: "variant-b", sku: "AF-OUD-100", barcode: "6291234567807", name: "Oud 100ml" },
  ];
  assert.equal(normalizeBarcode("  af-oud-50  "), "AF-OUD-50");
  assert.deepEqual(findStockItemByCode(items, "629 1234567890"), { status: "matched", item: items[0] });
  assert.deepEqual(findStockItemByCode(items, " af-oud-100 "), { status: "matched", item: items[1] });
});

test("duplicate barcodes are rejected as ambiguous rather than selecting the wrong size", async () => {
  const { findStockItemByCode } = await import("../src/lib/employeeBarcode.js");
  const items = [
    { itemKey: "variant-a", sku: "AF-OUD-50", barcode: "6291234567890" },
    { itemKey: "variant-b", sku: "AF-OUD-100", barcode: "6291234567807" },
    { itemKey: "variant-c", sku: "AF-OUD-200", barcode: "6291234567890" },
  ];
  assert.equal(findStockItemByCode(items, "6291234567890").status, "ambiguous");
});

test("unknown and empty scans are not silently matched", async () => {
  const { findStockItemByCode } = await import("../src/lib/employeeBarcode.js");
  const items = [{ itemKey: "variant-a", sku: "AF-OUD-50", barcode: "6291234567890" }];
  assert.deepEqual(findStockItemByCode(items, "0000000000000"), { status: "not_found", item: null });
  assert.deepEqual(findStockItemByCode(items, "  "), { status: "empty", item: null });
});
