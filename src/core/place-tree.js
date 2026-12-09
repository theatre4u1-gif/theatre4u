// BinTrove storage places: rooms ("Garage") hold racks ("Rack 2") and bins; racks hold bins
// (optionally in a slot like "B-3"). Each storage_locations row may point at its container
// via parent_id (+ parent_slot for a rack slot). Items still attach to ONE location by
// items.location_id, so scanning a bin keeps working exactly as before.
//
// The phone app (src/public/app.html) keeps an inline copy of these helpers between
// the BEGIN/END place-helper markers; src/core/place-tree.test.js runs the same tests
// against both copies. Keep the two copies identical apart from the `export` keywords.
// BEGIN_PLACE_HELPERS
var PLACE_ROWS = { alpha:["A","B","C","D","E","F","G","H"], num:["1","2","3","4","5","6","7","8"], shelf:["Shelf 1","Shelf 2","Shelf 3","Shelf 4","Shelf 5","Shelf 6","Shelf 7","Shelf 8"], custom:["Top","Upper","Middle","Lower","Bottom"] };
export function placeKind(loc){
  var t = loc && loc.location_type;
  return t === "room" || t === "rack" ? t : "bin";
}
export function placeIcon(loc){
  var k = placeKind(loc);
  return k === "room" ? "🏠" : k === "rack" ? "🗄️" : "📦";
}
function placeIndex(list){
  var m = {};
  (Array.isArray(list) ? list : []).forEach(function(l){ if(l && l.id != null) m[String(l.id)] = l; });
  return m;
}
// Root-first chain of containers ending with loc itself. Cycle- and depth-safe.
export function placeChain(loc, list){
  if(!loc) return [];
  var idx = placeIndex(list), out = [loc], seen = {}, cur = loc;
  seen[String(loc.id)] = true;
  while(cur && cur.parent_id != null && out.length < 6){
    var p = idx[String(cur.parent_id)];
    if(!p || seen[String(p.id)]) break;
    seen[String(p.id)] = true;
    out.unshift(p);
    cur = p;
  }
  return out;
}
// "Garage › Rack 2 · B-3 › Holiday bin"
export function placePath(loc, list){
  var chain = placeChain(loc, list);
  var parts = [];
  for(var i = 0; i < chain.length; i++){
    var name = String(chain[i].name || "");
    var child = chain[i + 1];
    if(child && child.parent_slot && placeKind(chain[i]) === "rack") name += " · " + child.parent_slot;
    parts.push(name);
  }
  return parts.join(" › ");
}
// loc plus everything inside it (any depth). Used so scanning "Garage" lists the whole garage.
export function placeDescendantIds(id, list){
  var all = Array.isArray(list) ? list : [];
  var out = [String(id)], seen = {}, i = 0;
  seen[String(id)] = true;
  while(i < out.length && out.length < 1000){
    var cur = out[i++];
    all.forEach(function(l){
      if(l && l.parent_id != null && String(l.parent_id) === cur && !seen[String(l.id)]){
        seen[String(l.id)] = true; out.push(String(l.id));
      }
    });
  }
  return out;
}
// Direct children of a place, sorted by name.
export function placeChildren(id, list){
  return (Array.isArray(list) ? list : []).filter(function(l){ return l && l.parent_id != null && String(l.parent_id) === String(id); })
    .sort(function(a, b){ return String(a.name || "").localeCompare(String(b.name || "")); });
}
// Where can `loc` (or a new location of `kind`) go? Rooms are top level; racks go in rooms;
// bins go in rooms or racks. Never itself or anything inside it.
export function allowedParents(locOrKind, list){
  var kind = typeof locOrKind === "string" ? locOrKind : placeKind(locOrKind);
  if(kind === "room") return [];
  var self = typeof locOrKind === "string" ? null : locOrKind;
  var banned = {};
  if(self && self.id != null) placeDescendantIds(self.id, list).forEach(function(x){ banned[x] = true; });
  return (Array.isArray(list) ? list : []).filter(function(l){
    if(!l || banned[String(l.id)]) return false;
    var k = placeKind(l);
    return kind === "rack" ? k === "room" : (k === "room" || k === "rack");
  }).sort(function(a, b){ return placePath(a, list).localeCompare(placePath(b, list)); });
}
// Slot keys a rack offers, matching the rack grid ("A-1", "Shelf 2-3").
export function rackSlots(rack){
  if(!rack || placeKind(rack) !== "rack") return [];
  var rows = Math.max(1, Math.min(8, Number(rack.rack_rows) || 3));
  var cols = Math.max(1, Math.min(6, Number(rack.rack_cols) || 4));
  var labels = PLACE_ROWS[rack.rack_row_style] || PLACE_ROWS.alpha;
  var out = [];
  for(var i = 0; i < rows; i++) for(var j = 0; j < cols; j++) out.push((labels[i] || String(i + 1)) + "-" + (j + 1));
  return out;
}
// Locations sorted so containers come right before what's inside them (by full path).
export function sortByPlacePath(list){
  var all = Array.isArray(list) ? list.slice() : [];
  var keyed = all.map(function(l){ return { l: l, k: placePath(l, all).toLowerCase() }; });
  keyed.sort(function(a, b){ return a.k.localeCompare(b.k); });
  return keyed.map(function(x){ return x.l; });
}
// Payload for saving where a location sits. Drops an invalid parent (foreign/deleted/self/
// wrong kind) and a slot that isn't on the chosen rack.
export function parentPayload(locOrKind, parentId, slot, list){
  var ok = allowedParents(locOrKind, list);
  var parent = null;
  for(var i = 0; i < ok.length; i++) if(parentId != null && String(ok[i].id) === String(parentId)) parent = ok[i];
  if(!parent) return { parent_id: null, parent_slot: null };
  var s = slot && placeKind(parent) === "rack" && rackSlots(parent).indexOf(String(slot)) !== -1 ? String(slot) : null;
  return { parent_id: parent.id, parent_slot: s };
}
// True once the database has the place columns (rows loaded with select("*") carry parent_id).
// Until the staged migration is applied the app behaves exactly as before.
export function placesEnabled(list){
  return (Array.isArray(list) ? list : []).some(function(l){ return !!l && Object.prototype.hasOwnProperty.call(l, "parent_id"); });
}
// Friendly text for the database's place rules (BINTROVE_PLACE:...), or null.
export function placeErrorMessage(errMsg){
  var m = /BINTROVE_PLACE:([a-z_]+)/.exec(String(errMsg || ""));
  if(!m) return null;
  if(m[1] === "has_contents") return "Move what's inside first. A room or rack that holds things can't become a bin.";
  if(m[1] === "parent") return "That room or rack no longer exists. Pick another spot.";
  return "That spot can't hold this. Rooms hold racks and bins, and racks hold bins.";
}
// END_PLACE_HELPERS
