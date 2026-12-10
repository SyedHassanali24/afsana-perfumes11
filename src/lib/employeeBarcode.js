export function normalizeBarcode(value) {
  return String(value || "").replace(/\s+/g, "").toUpperCase();
}

export function findStockItemByCode(items, rawCode) {
  const code = normalizeBarcode(rawCode);
  if (!code) return { status: "empty", item: null };
  const matches = (Array.isArray(items) ? items : []).filter((item) =>
    [item?.barcode, item?.sku].some((value) => normalizeBarcode(value) === code)
  );
  const unique = [...new Map(matches.map((item) => [String(item.itemKey), item])).values()];
  if (!unique.length) return { status: "not_found", item: null };
  if (unique.length > 1) return { status: "ambiguous", item: null };
  return { status: "matched", item: unique[0] };
}
