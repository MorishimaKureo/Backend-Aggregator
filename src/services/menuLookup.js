// Pada simulator lama, id adalah nomor baris dan kode katalog ada di grabItemID.
const LEGACY_ITEM_ID = /^IDGFSTI-(MN-\d+)-\d+$/;

export function getMenuLookup(item) {
  const sourceId = item.source_item_id ?? item.id ?? item.item_id;
  const grabId = item.grab_item_id ?? item.grabItemID;
  const embeddedId = LEGACY_ITEM_ID.exec(grabId)?.[1];
  const preferredId = item.menuID ?? embeddedId;

  return {
    sourceId: sourceId == null ? null : String(sourceId),
    catalogId: preferredId == null ? null : String(preferredId),
  };
}

export function findCatalogEntry(item, catalog) {
  const { sourceId, catalogId } = getMenuLookup(item);
  const name = item.item_name ?? item.name;
  const matches = catalog.filter(menu => menu.id === sourceId || menu.id === catalogId);

  if (matches.length !== 1 || matches[0].name !== name) return null;
  return matches[0];
}
