// Store a destination for every connected Google account, even when scheduling
// with a single available location. Future syncs must not change that choice.
export async function bindGmbLocations(db, organizationId, accounts, ids, options = {}) {
  const selected = accounts.filter(a => a.platform === "gmb" && ids.includes(String(a._id)));
  if (!selected.length) return null;
  const locations = await db.collection("gmb_locations").find({
    organizationId, accountDbId: { $in: selected.map(a => String(a._id)) }
  }, { projection: { accountDbId: 1, locationId: 1, accountRole: 1 } }).toArray();
  const locationIds = {};
  for (const account of selected) {
    const id = String(account._id);
    const requested = options?.locationIds?.[id] || options?.locationId;
    const available = locations.filter(loc => loc.accountDbId === id);
    const match = requested
      ? available.find(loc => loc.locationId === requested || loc.locationId === "locations/" + requested)
      : available.length === 1 ? available[0] : null;
    if (!match?.locationId) throw new Error("Select a synced location for each Google Business account.");
    const role = String(match.accountRole || "").toUpperCase();
    if (role && !["OWNER", "PRIMARY_OWNER", "MANAGER", "SITE_MANAGER", "ADMIN"].includes(role))
      throw new Error("Google Business posting requires management access to the selected location.");
    locationIds[id] = match.locationId;
  }
  return { ...options, locationId: selected.length === 1 ? Object.values(locationIds)[0] : null, locationIds };
}
