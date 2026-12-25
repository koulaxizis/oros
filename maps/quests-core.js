// ============================================================
// orOS Maps — quests-core.js (StreetComplete-style quests, OSM
// upgrade wave 5, v1.0.0). Pure functions, no DOM, no network:
// Node-tested in tests/maps-quests.test.js. Uses poi-core.js
// (window.OrosMapsPoi) for tag cleaning.
//
//   - QUESTS: 90 questions (16 since wave 5, 20 more in maps wave 8, 8
//     for paths, tracks, water and shelters in wave H7, 46 in transit
//     wave T9: stops, stations, crossings, entrances, places, parking) you can answer at a glance on the spot,
//     each with the elements it applies to (a pure test on the tags),
//     the Overpass selectors that fetch them, and the answers as tag
//     sets. No code or text from StreetComplete (GPL): the ideas are
//     common OSM tagging, written here from the OSM wiki.
//   - Re-survey: some quests come back when the answer is old (the
//     key's check_date:<key>, else check_date, else the element's
//     last edit). The answer then also sets check_date:<key>.
//   - Overpass query for the enabled quests in a box; strict parsing
//     (tags, centre, last edit time).
//   - answerSet(): an answer → { set, was } for the upload.
//   - The synced slice "mapsquests" (key oros-maps-quests-data):
//       { ver, answers{id: ans}, tombs{id: ts}, hide{"n123:qid": ts},
//         set{ m, off[qid…] }, done{ dev: { "YYYY-MM-DD": n } } }
//     ans = { id, m, dev, srv, q, t, oid, lat, lon, set, was, name, err? }
//     answers LWW by m (equal m → larger canonical JSON) + tombs
//     (tomb ≥ m drops); hide max ts per key; set LWW by m; done is a
//     counter per device and day (max), so two devices never double
//     count. Only the device in `dev` uploads an answer.
//
//   - Maps wave 8: each quest has a category (CATS) for the
//     achievements; team mapping splits the quests of an area between
//     2–12 people by the element id (teamKeeps), with no server.
//   - The synced slice "mapsqstats" (key oros-maps-qstats-data, own
//     slice since 1.65.00 so older devices never drop it):
//       { ver, cnt{ dev: { qid: n } }, team{ m, size, idx } }
//     cnt = answers uploaded per device and quest (max per device:
//     two devices never double count); team LWW by m.
//
// API: window.OrosMapsQuests (module.exports in Node).
// ============================================================
(function (root) {
  "use strict";
  var P = root && root.OrosMapsPoi ? root.OrosMapsPoi :
    (typeof require === "function" ? require("./poi-core.js") : null);

  var VER = "1.4.0";
  var LIM = { answers: 500, tombs: 2000, hide: 3000, devs: 20, days: 400, els: 3000, name: 120, err: 200, text: 255 };
  var ID_RE = /^[a-z0-9]{6,40}$/;
  var DEV_RE = /^[a-z0-9]{4,40}$/;
  var DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
  var HIDE_RE = /^[nwr][1-9][0-9]{0,14}:[a-z_]{2,40}$/;
  var YEAR = 365.25 * 86400000;

  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function okM(v) { return isNum(v) && v >= 0 && v <= 8.64e15 && Math.floor(v) === v; }
  function okLat(v) { return isNum(v) && v >= -90 && v <= 90; }
  function okLon(v) { return isNum(v) && v >= -180 && v <= 180; }
  function canon(v) {
    if (v === null || typeof v !== "object") return JSON.stringify(v);
    if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
    return "{" + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ":" + canon(v[k]); }).join(",") + "}";
  }
  function inList(v, list) { return typeof v === "string" && list.indexOf(v) >= 0; }
  function re(list) { return "^(" + list.join("|") + ")$"; }

  // ---------- which elements ----------
  var OH_AMENITY = ["cafe", "restaurant", "fast_food", "bar", "pub", "bank", "pharmacy", "post_office", "library", "ice_cream", "bureau_de_change"];
  var WC_AMENITY = ["cafe", "restaurant", "fast_food", "bar", "pub", "bank", "pharmacy", "post_office", "library", "cinema", "theatre", "townhall", "clinic", "doctors", "dentist", "hospital", "ice_cream"];
  var SMOKE_AMENITY = ["bar", "pub", "cafe", "restaurant", "fast_food", "nightclub", "biergarten"];
  var LIT_HW = ["residential", "living_street", "pedestrian", "footway", "cycleway", "steps"];
  var SURF_HW = ["residential", "living_street", "pedestrian", "service", "track", "path", "footway", "cycleway", "unclassified", "bridleway"];
  var LEVEL_B = ["house", "detached", "semidetached_house", "terrace", "residential", "apartments", "commercial", "retail", "office", "hotel", "yes"];
  var NUM_B = ["house", "detached", "semidetached_house", "terrace", "apartments", "residential"];
  // wave 8
  var SPEED_HW = ["residential", "tertiary", "secondary", "primary", "unclassified", "living_street"];
  var NAME_HW = ["residential", "tertiary", "secondary", "primary", "unclassified", "living_street", "pedestrian"];
  var DIET_AMENITY = ["restaurant", "cafe", "fast_food"];
  var PAY_AMENITY = ["cafe", "restaurant", "fast_food", "bar", "pub", "pharmacy", "fuel", "ice_cream"];
  var WIFI_AMENITY = ["cafe", "restaurant", "fast_food", "bar", "pub", "library"];
  function shopOpen(t) { return !!t.shop && t.shop !== "vacant" && t.shop !== "no"; }
  function named(t) { return !!(t.name || t.brand); }
  function busStop(t) { return t.highway === "bus_stop" || (t.public_transport === "platform" && t.bus === "yes"); }
  function hasPrefix(t, p) { for (var k in t) if (k.indexOf(p) === 0) return true; return false; }
  function pub(t) { return t.access !== "private" && t.access !== "no"; }

  // Texts (title, q, options, none) come from STR below, by quest id and option value.
  function o(v, set) { return { v: v, set: set }; }
  function yn(key) {
    var s1 = {}, s2 = {}; s1[key] = "yes"; s2[key] = "no";
    return [o("yes", s1), o("no", s2)];
  }

  // kind: choice (one tap) · multi (tick, then Save) · hours · number · text
  var QUESTS = [
    { id: "opening_hours", icon: "🕒", kind: "hours", key: "opening_hours", recheck: 1,
      sel: ['nwr["shop"]', 'nwr["amenity"~"' + re(OH_AMENITY) + '"]'],
      applies: function (t) { return (shopOpen(t) || inList(t.amenity, OH_AMENITY)) && named(t) && t["opening_hours:signed"] !== "no"; } },
    { id: "wheelchair", icon: "♿", kind: "choice", key: "wheelchair", recheck: 4,
      sel: ['nwr["shop"]', 'nwr["amenity"~"' + re(WC_AMENITY) + '"]', 'nwr["tourism"~"^(hotel|museum)$"]'],
      applies: function (t) { return (shopOpen(t) || inList(t.amenity, WC_AMENITY) || inList(t.tourism, ["hotel", "museum"])) && named(t); },
      options: [o("yes", { wheelchair: "yes" }), o("limited", { wheelchair: "limited" }),
        o("no", { wheelchair: "no" })] },
    { id: "bench_backrest", icon: "🪑", kind: "choice", key: "backrest",
      sel: ['node["amenity"="bench"]', 'node["leisure"="picnic_table"]["bench"="yes"]'],
      applies: function (t) { return t.amenity === "bench"; },
      options: yn("backrest") },
    { id: "bus_shelter", icon: "🚏", kind: "choice", key: "shelter", recheck: 4,
      sel: ['node["highway"="bus_stop"]', 'node["public_transport"="platform"]["bus"="yes"]'],
      applies: function (t) { return busStop(t); },
      options: yn("shelter") },
    { id: "bus_bench", icon: "🚌", kind: "choice", key: "bench", recheck: 4,
      sel: ['node["highway"="bus_stop"]', 'node["public_transport"="platform"]["bus"="yes"]'],
      applies: function (t) { return busStop(t); },
      options: yn("bench") },
    { id: "crossing_type", icon: "🚸", kind: "choice", key: "crossing", recheck: 8,
      sel: ['node["highway"="crossing"]'],
      applies: function (t) { return t.highway === "crossing" && t.crossing !== "no" && t.crossing !== "informal"; },
      options: [o("traffic_signals", { crossing: "traffic_signals" }),
        o("marked", { crossing: "uncontrolled", "crossing:markings": "yes" }),
        o("unmarked", { crossing: "unmarked", "crossing:markings": "no" })] },
    { id: "way_lit", icon: "💡", kind: "choice", key: "lit", recheck: 8,
      sel: ['way["highway"~"' + re(LIT_HW) + '"]'],
      applies: function (t, el) { return el.t === "w" && inList(t.highway, LIT_HW) && t.indoor !== "yes"; },
      options: yn("lit") },
    { id: "way_surface", icon: "🛣️", kind: "choice", key: "surface", recheck: 8,
      sel: ['way["highway"~"' + re(SURF_HW) + '"]'],
      applies: function (t, el) { return el.t === "w" && inList(t.highway, SURF_HW) && t.indoor !== "yes"; },
      options: [["asphalt"], ["concrete"], ["paving_stones"],
        ["sett"], ["compacted"], ["gravel"],
        ["ground"], ["grass"], ["sand"]]
        .map(function (x) { return o(x[0], { surface: x[0] }); }) },
    { id: "toilets_fee", icon: "🚻", kind: "choice", key: "fee", recheck: 4,
      sel: ['nwr["amenity"="toilets"]'],
      applies: function (t) { return t.amenity === "toilets" && t.access !== "private" && t.access !== "customers"; },
      options: yn("fee") },
    { id: "recycling", icon: "♻️", kind: "multi",
      sel: ['nwr["amenity"="recycling"]'],
      applies: function (t) { return t.amenity === "recycling" && t.recycling_type !== "centre" && !hasPrefix(t, "recycling:"); },
      options: [["glass_bottles"], ["paper"], ["plastic"],
        ["cans"], ["clothes"], ["batteries"],
        ["small_appliances"], ["cooking_oil"]]
        .map(function (x) { var s = {}; s["recycling:" + x[0]] = "yes"; return o(x[0], s); }) },
    { id: "religion", icon: "🛐", kind: "choice", key: "religion",
      sel: ['nwr["amenity"="place_of_worship"]'],
      applies: function (t) { return t.amenity === "place_of_worship"; },
      options: [["christian"], ["muslim"], ["jewish"],
        ["buddhist"], ["hindu"], ["multifaith"]]
        .map(function (x) { return o(x[0], { religion: x[0] }); }) },
    { id: "building_levels", icon: "🏢", kind: "number", key: "building:levels", min: 1, max: 200,
      sel: ['way["building"~"' + re(LEVEL_B) + '"]'],
      applies: function (t, el) { return el.t === "w" && inList(t.building, LEVEL_B) && !t["building:part"]; } },
    { id: "housenumber", icon: "🔢", kind: "text", key: "addr:housenumber", maxLen: 20,
      sel: ['way["building"~"' + re(NUM_B) + '"]'],
      applies: function (t, el) { return el.t === "w" && inList(t.building, NUM_B) && !t["addr:housename"] && t.nohousenumber !== "yes" && !t["addr:conscriptionnumber"]; },
      none: o("none", { nohousenumber: "yes" }) },
    { id: "playground_access", icon: "🛝", kind: "choice", key: "access",
      sel: ['nwr["leisure"="playground"]'],
      applies: function (t) { return t.leisure === "playground"; },
      options: [o("yes", { access: "yes" }), o("customers", { access: "customers" }),
        o("private", { access: "private" })] },
    { id: "smoking", icon: "🚬", kind: "choice", key: "smoking", recheck: 2,
      sel: ['nwr["amenity"~"' + re(SMOKE_AMENITY) + '"]'],
      applies: function (t) { return inList(t.amenity, SMOKE_AMENITY) && named(t); },
      options: [o("no", { smoking: "no" }), o("outside", { smoking: "outside" }),
        o("separated", { smoking: "separated" }), o("yes", { smoking: "yes" })] },
    { id: "bank_atm", icon: "🏧", kind: "choice", key: "atm", recheck: 4,
      sel: ['nwr["amenity"="bank"]'],
      applies: function (t) { return t.amenity === "bank"; },
      options: yn("atm") },

    // ---------- maps wave 8: 20 more ----------
    { id: "maxspeed", icon: "🚦", kind: "number", key: "maxspeed", min: 5, max: 130, cat: "streets",
      sel: ['way["highway"~"' + re(SPEED_HW) + '"][!"maxspeed"]'],
      applies: function (t, el) { return el.t === "w" && inList(t.highway, SPEED_HW) && !t["maxspeed:type"] && !t["source:maxspeed"]; } },
    { id: "road_name", icon: "🏷️", kind: "name", key: "name", maxLen: 80, cat: "streets",
      sel: ['way["highway"~"' + re(NAME_HW) + '"][!"name"]'],
      applies: function (t, el) { return el.t === "w" && inList(t.highway, NAME_HW) && t.noname !== "yes" && !t.ref && t.area !== "yes"; },
      none: o("none", { noname: "yes" }) },
    { id: "steps_count", icon: "🪜", kind: "number", key: "step_count", min: 1, max: 500, cat: "streets",
      sel: ['way["highway"="steps"][!"step_count"]'],
      applies: function (t, el) { return el.t === "w" && t.highway === "steps" && t.indoor !== "yes"; } },
    { id: "steps_handrail", icon: "🤚", kind: "choice", key: "handrail", recheck: 8, cat: "streets",
      sel: ['way["highway"="steps"]'],
      applies: function (t, el) { return el.t === "w" && t.highway === "steps" && !hasPrefix(t, "handrail:"); },
      options: yn("handrail") },
    { id: "tactile_paving", icon: "🦯", kind: "choice", key: "tactile_paving", recheck: 8, cat: "transit",
      sel: ['node["highway"="crossing"]'],
      applies: function (t) { return t.highway === "crossing" && t.crossing !== "no" && t.crossing !== "informal"; },
      options: [o("yes", { tactile_paving: "yes" }), o("incorrect", { tactile_paving: "incorrect" }),
        o("no", { tactile_paving: "no" })] },
    { id: "stop_name", icon: "🪧", kind: "name", key: "name", maxLen: 80, cat: "transit",
      sel: ['node["highway"="bus_stop"]', 'node["public_transport"="platform"]["bus"="yes"]'],
      applies: function (t) { return busStop(t) && t.noname !== "yes" && t["name:signed"] !== "no"; },
      none: o("none", { "name:signed": "no" }) },
    { id: "level_crossing_barrier", icon: "🚧", kind: "choice", key: "crossing:barrier", recheck: 8, cat: "transit",
      sel: ['node["railway"="level_crossing"]'],
      applies: function (t) { return t.railway === "level_crossing"; },
      options: [o("no", { "crossing:barrier": "no" }), o("half", { "crossing:barrier": "half" }),
        o("full", { "crossing:barrier": "full" }), o("gate", { "crossing:barrier": "gate" })] },
    { id: "parking_fee", icon: "🅿️", kind: "choice", key: "fee", recheck: 4, cat: "parking",
      sel: ['nwr["amenity"="parking"]'],
      applies: function (t) { return t.amenity === "parking" && pub(t) && t.access !== "customers"; },
      options: yn("fee") },
    { id: "parking_type", icon: "🚗", kind: "choice", key: "parking", cat: "parking",
      sel: ['nwr["amenity"="parking"][!"parking"]'],
      applies: function (t) { return t.amenity === "parking"; },
      options: [o("surface", { parking: "surface" }), o("multi-storey", { parking: "multi-storey" }),
        o("underground", { parking: "underground" }), o("street_side", { parking: "street_side" })] },
    { id: "bike_parking_capacity", icon: "🚲", kind: "number", key: "capacity", min: 1, max: 1000, cat: "parking",
      sel: ['nwr["amenity"="bicycle_parking"][!"capacity"]'],
      applies: function (t) { return t.amenity === "bicycle_parking"; } },
    { id: "bike_parking_covered", icon: "☂️", kind: "choice", key: "covered", recheck: 8, cat: "parking",
      sel: ['nwr["amenity"="bicycle_parking"]'],
      applies: function (t) { return t.amenity === "bicycle_parking" && t.bicycle_parking !== "building"; },
      options: yn("covered") },
    { id: "diet_vegetarian", icon: "🥗", kind: "choice", key: "diet:vegetarian", recheck: 2, cat: "places",
      sel: ['nwr["amenity"~"' + re(DIET_AMENITY) + '"]'],
      applies: function (t) { return inList(t.amenity, DIET_AMENITY) && named(t) && t["diet:vegan"] !== "only"; },
      options: [o("only", { "diet:vegetarian": "only" }), o("yes", { "diet:vegetarian": "yes" }),
        o("limited", { "diet:vegetarian": "limited" }), o("no", { "diet:vegetarian": "no" })] },
    { id: "diet_vegan", icon: "🌱", kind: "choice", key: "diet:vegan", recheck: 2, cat: "places",
      sel: ['nwr["amenity"~"' + re(DIET_AMENITY) + '"]["diet:vegetarian"~"^(yes|only|limited)$"]'],
      applies: function (t) { return inList(t.amenity, DIET_AMENITY) && named(t) && inList(t["diet:vegetarian"], ["yes", "only", "limited"]); },
      options: [o("only", { "diet:vegan": "only" }), o("yes", { "diet:vegan": "yes" }),
        o("limited", { "diet:vegan": "limited" }), o("no", { "diet:vegan": "no" })] },
    { id: "payment", icon: "💳", kind: "multi", cat: "places",
      sel: ['nwr["shop"]', 'nwr["amenity"~"' + re(PAY_AMENITY) + '"]'],
      applies: function (t) { return (shopOpen(t) || inList(t.amenity, PAY_AMENITY)) && named(t) && !hasPrefix(t, "payment:"); },
      options: [["cash"], ["debit_cards"], ["credit_cards"],
        ["contactless"]]
        .map(function (x) { var st = {}; st["payment:" + x[0]] = "yes"; return o(x[0], st); }) },
    { id: "internet_access", icon: "📶", kind: "choice", key: "internet_access", recheck: 2, cat: "places",
      sel: ['nwr["amenity"~"' + re(WIFI_AMENITY) + '"]', 'nwr["tourism"="hotel"]'],
      applies: function (t) { return (inList(t.amenity, WIFI_AMENITY) || t.tourism === "hotel") && named(t); },
      options: [o("wlan", { internet_access: "wlan" }), o("no", { internet_access: "no" })] },
    { id: "toilets_wheelchair", icon: "🚾", kind: "choice", key: "wheelchair", recheck: 4, cat: "things",
      sel: ['nwr["amenity"="toilets"]'],
      applies: function (t) { return t.amenity === "toilets" && pub(t); },
      options: [o("yes", { wheelchair: "yes" }), o("limited", { wheelchair: "limited" }), o("no", { wheelchair: "no" })] },
    { id: "aed_indoor", icon: "❤️", kind: "choice", key: "indoor", cat: "things",
      sel: ['node["emergency"="defibrillator"][!"indoor"]'],
      applies: function (t) { return t.emergency === "defibrillator"; },
      options: yn("indoor") },
    { id: "fire_hydrant_type", icon: "🧯", kind: "choice", key: "fire_hydrant:type", cat: "things",
      sel: ['node["emergency"="fire_hydrant"][!"fire_hydrant:type"]'],
      applies: function (t) { return t.emergency === "fire_hydrant"; },
      options: [o("pillar", { "fire_hydrant:type": "pillar" }),
        o("underground", { "fire_hydrant:type": "underground" }),
        o("wall", { "fire_hydrant:type": "wall" })] },
    { id: "postbox_times", icon: "📮", kind: "hours", key: "collection_times", recheck: 2, cat: "things",
      sel: ['node["amenity"="post_box"]'],
      applies: function (t) { return t.amenity === "post_box" && t["collection_times:signed"] !== "no"; } },
    { id: "building_type", icon: "🏠", kind: "choice", key: "building", blank: "yes", cat: "buildings",
      sel: ['way["building"="yes"]'],
      applies: function (t, el) { return el.t === "w" && t.building === "yes" && !t["building:part"] && !t.amenity && !t.shop; },
      options: [["house"], ["apartments"], ["commercial"],
        ["industrial"], ["garage"], ["shed"],
        ["school"], ["church"], ["ruins"]]
        .map(function (x) { return o(x[0], { building: x[0] }); }) },
    // hiking and cycling wave H7: paths, tracks, water, shelters
    { id: "path_sac_scale", icon: "🥾", kind: "choice", key: "sac_scale", cat: "streets",
      sel: ['way["highway"="path"][!"sac_scale"]'],
      applies: function (t, el) { return el.t === "w" && t.highway === "path" && t.area !== "yes" && t.foot !== "no" && t.indoor !== "yes"; },
      options: ["hiking", "mountain_hiking", "demanding_mountain_hiking", "alpine_hiking", "demanding_alpine_hiking", "difficult_alpine_hiking"]
        .map(function (v) { return o(v, { sac_scale: v }); }) },
    { id: "trail_visibility", icon: "👀", kind: "choice", key: "trail_visibility", recheck: 4, cat: "streets",
      sel: ['way["highway"="path"]["sac_scale"]'],
      applies: function (t, el) { return el.t === "w" && t.highway === "path" && !!t.sac_scale && t.sac_scale !== "hiking"; },
      options: ["excellent", "good", "intermediate", "bad", "horrible", "no"]
        .map(function (v) { return o(v, { trail_visibility: v }); }) },
    { id: "track_type", icon: "🚜", kind: "choice", key: "tracktype", recheck: 8, cat: "streets",
      sel: ['way["highway"="track"]'],
      applies: function (t, el) { return el.t === "w" && t.highway === "track" && t.area !== "yes"; },
      options: ["grade1", "grade2", "grade3", "grade4", "grade5"].map(function (v) { return o(v, { tracktype: v }); }) },
    { id: "path_bicycle", icon: "🚲", kind: "choice", key: "bicycle", cat: "streets",
      sel: ['way["highway"~"^(path|footway)$"][!"bicycle"]'],
      applies: function (t, el) { return el.t === "w" && (t.highway === "path" || t.highway === "footway") && t.area !== "yes" && t.indoor !== "yes" && t.footway !== "crossing" && t.footway !== "sidewalk"; },
      options: [o("designated", { bicycle: "designated" }), o("yes", { bicycle: "yes" }),
        o("dismount", { bicycle: "dismount" }), o("no", { bicycle: "no" })] },
    { id: "path_segregated", icon: "↔️", kind: "choice", key: "segregated", cat: "streets",
      sel: ['way["highway"~"^(path|footway|cycleway)$"]["bicycle"="designated"]["foot"="designated"][!"segregated"]'],
      applies: function (t, el) { return el.t === "w" && /^(path|footway|cycleway)$/.test(t.highway || "") && t.bicycle === "designated" && t.foot === "designated"; },
      options: [o("yes", { segregated: "yes" }), o("no", { segregated: "no" })] },
    { id: "steps_ramp_bike", icon: "🛞", kind: "choice", key: "ramp:bicycle", recheck: 8, cat: "streets",
      sel: ['way["highway"="steps"]'],
      applies: function (t, el) { return el.t === "w" && t.highway === "steps" && t.indoor !== "yes"; },
      options: yn("ramp:bicycle") },
    { id: "water_drinkable", icon: "💧", kind: "choice", key: "drinking_water", recheck: 4, cat: "things",
      sel: ['nwr["natural"="spring"]', 'nwr["man_made"="water_tap"]'],
      applies: function (t) { return (t.natural === "spring" || t.man_made === "water_tap") && t.access !== "private"; },
      options: [o("yes", { drinking_water: "yes" }), o("no", { drinking_water: "no" })] },
    { id: "shelter_type", icon: "🛖", kind: "choice", key: "shelter_type", cat: "things",
      sel: ['nwr["amenity"="shelter"][!"shelter_type"]'],
      applies: function (t) { return t.amenity === "shelter" && t.highway !== "bus_stop" && !t.public_transport; },
      options: ["picnic_shelter", "weather_shelter", "lean_to", "basic_hut", "sun_shelter"]
        .map(function (v) { return o(v, { shelter_type: v }); }) },
    // maps transit wave T9: 46 more (90): stops, stations, crossings, entrances,
    // places, street furniture, parking, sports (written from the OSM wiki)
    { id: "stop_lit", icon: "💡", kind: "choice", key: "lit", recheck: 8, cat: "transit",
      sel: ['node["highway"="bus_stop"]'],
      applies: function (t, el) { return busStop(t); },
      options: yn("lit") },
    { id: "stop_bin", icon: "🗑️", kind: "choice", key: "bin", recheck: 4, cat: "transit",
      sel: ['node["highway"="bus_stop"]'],
      applies: function (t, el) { return busStop(t); },
      options: yn("bin") },
    { id: "stop_wheelchair", icon: "♿", kind: "choice", key: "wheelchair", recheck: 8, cat: "transit",
      sel: ['node["highway"="bus_stop"]'],
      applies: function (t, el) { return busStop(t); },
      options: [o("yes", {"wheelchair": "yes"}), o("limited", {"wheelchair": "limited"}), o("no", {"wheelchair": "no"})] },
    { id: "stop_route_ref", icon: "🔢", kind: "text", key: "route_ref", cat: "transit", maxLen: 120,
      sel: ['node["highway"="bus_stop"]'],
      applies: function (t, el) { return busStop(t); } },
    { id: "stop_departures", icon: "🕘", kind: "choice", key: "departures_board", recheck: 4, cat: "transit",
      sel: ['node["highway"="bus_stop"]', 'node["railway"~"^(tram_stop|station|halt)$"]'],
      applies: function (t, el) { return busStop(t) || /^(tram_stop|station|halt)$/.test(t.railway || ""); },
      options: [o("realtime", {"departures_board": "realtime"}), o("timetable", {"departures_board": "timetable"}), o("no", {"departures_board": "no"})] },
    { id: "subway_entrance_wheelchair", icon: "🛗", kind: "choice", key: "wheelchair", recheck: 8, cat: "transit",
      sel: ['node["railway"~"^(subway_entrance|train_station_entrance)$"]'],
      applies: function (t, el) { return /^(subway_entrance|train_station_entrance)$/.test(t.railway || ""); },
      options: [o("yes", {"wheelchair": "yes"}), o("limited", {"wheelchair": "limited"}), o("no", {"wheelchair": "no"})] },
    { id: "elevator_wheelchair", icon: "🛗", kind: "choice", key: "wheelchair", recheck: 8, cat: "transit",
      sel: ['node["highway"="elevator"]'],
      applies: function (t, el) { return t.highway === "elevator"; },
      options: yn("wheelchair") },
    { id: "kerb_height", icon: "⬇️", kind: "choice", key: "kerb", recheck: 8, cat: "transit",
      sel: ['node["barrier"="kerb"][!"kerb"]', 'node["kerb"="yes"]'],
      applies: function (t, el) { return (t.barrier === "kerb" && !t.kerb) || t.kerb === "yes"; },
      options: [o("raised", {"kerb": "raised"}), o("lowered", {"kerb": "lowered"}), o("flush", {"kerb": "flush"}), o("no", {"kerb": "no"})] },
    { id: "crossing_island", icon: "🏝️", kind: "choice", key: "crossing:island", recheck: 8, cat: "transit",
      sel: ['node["highway"="crossing"]'],
      applies: function (t, el) { return t.highway === "crossing" && t.crossing !== "no"; },
      options: yn("crossing:island") },
    { id: "crossing_sound", icon: "🔊", kind: "choice", key: "traffic_signals:sound", recheck: 8, cat: "transit",
      sel: ['node["highway"="crossing"]["crossing"="traffic_signals"]'],
      applies: function (t, el) { return t.highway === "crossing" && t.crossing === "traffic_signals"; },
      options: yn("traffic_signals:sound") },
    { id: "crossing_button", icon: "🔘", kind: "choice", key: "button_operated", recheck: 8, cat: "transit",
      sel: ['node["highway"="crossing"]["crossing"="traffic_signals"]'],
      applies: function (t, el) { return t.highway === "crossing" && t.crossing === "traffic_signals"; },
      options: yn("button_operated") },
    { id: "platform_shelter", icon: "🚉", kind: "choice", key: "shelter", recheck: 8, cat: "transit",
      sel: ['nwr["railway"="platform"]'],
      applies: function (t, el) { return t.railway === "platform" && t.indoor !== "yes"; },
      options: yn("shelter") },
    { id: "taxi_capacity", icon: "🚕", kind: "number", key: "capacity", cat: "transit", min: 1, max: 200,
      sel: ['nwr["amenity"="taxi"][!"capacity"]'],
      applies: function (t, el) { return t.amenity === "taxi"; } },
    { id: "level_crossing_light", icon: "🚦", kind: "choice", key: "crossing:light", recheck: 8, cat: "transit",
      sel: ['node["railway"~"^(level_crossing|crossing)$"]'],
      applies: function (t, el) { return /^(level_crossing|crossing)$/.test(t.railway || ""); },
      options: yn("crossing:light") },
    { id: "entrance_wheelchair", icon: "♿", kind: "choice", key: "wheelchair", recheck: 8, cat: "buildings",
      sel: ['node["entrance"~"^(main|yes)$"]'],
      applies: function (t, el) { return /^(main|yes)$/.test(t.entrance || ""); },
      options: [o("yes", {"wheelchair": "yes"}), o("limited", {"wheelchair": "limited"}), o("no", {"wheelchair": "no"})] },
    { id: "entrance_automatic", icon: "🚪", kind: "choice", key: "automatic_door", recheck: 8, cat: "buildings",
      sel: ['node["entrance"~"^(main|yes)$"]'],
      applies: function (t, el) { return /^(main|yes)$/.test(t.entrance || ""); },
      options: [o("yes", {"automatic_door": "yes"}), o("button", {"automatic_door": "button"}), o("no", {"automatic_door": "no"})] },
    { id: "cuisine", icon: "🍲", kind: "choice", key: "cuisine", cat: "places",
      sel: ['nwr["amenity"~"^(restaurant|fast_food)$"][!"cuisine"]'],
      applies: function (t, el) { return (t.amenity === "restaurant" || t.amenity === "fast_food") && named(t); },
      options: [o("greek", {"cuisine": "greek"}), o("souvlaki", {"cuisine": "souvlaki"}), o("pizza", {"cuisine": "pizza"}), o("italian", {"cuisine": "italian"}), o("burger", {"cuisine": "burger"}), o("seafood", {"cuisine": "seafood"}), o("asian", {"cuisine": "asian"}), o("sandwich", {"cuisine": "sandwich"}), o("coffee_shop", {"cuisine": "coffee_shop"})] },
    { id: "outdoor_seating", icon: "⛱️", kind: "choice", key: "outdoor_seating", recheck: 4, cat: "places",
      sel: ['nwr["amenity"~"^(cafe|restaurant|fast_food|bar|pub|ice_cream)$"]'],
      applies: function (t, el) { return /^(cafe|restaurant|fast_food|bar|pub|ice_cream)$/.test(t.amenity || "") && named(t); },
      options: yn("outdoor_seating") },
    { id: "takeaway", icon: "🥡", kind: "choice", key: "takeaway", recheck: 4, cat: "places",
      sel: ['nwr["amenity"~"^(cafe|restaurant|fast_food)$"]'],
      applies: function (t, el) { return inList(t.amenity, DIET_AMENITY) && named(t); },
      options: [o("yes", {"takeaway": "yes"}), o("only", {"takeaway": "only"}), o("no", {"takeaway": "no"})] },
    { id: "delivery", icon: "🛵", kind: "choice", key: "delivery", recheck: 4, cat: "places",
      sel: ['nwr["amenity"~"^(cafe|restaurant|fast_food)$"]'],
      applies: function (t, el) { return inList(t.amenity, DIET_AMENITY) && named(t); },
      options: yn("delivery") },
    { id: "air_conditioning", icon: "❄️", kind: "choice", key: "air_conditioning", recheck: 8, cat: "places",
      sel: ['nwr["amenity"~"^(cafe|restaurant|fast_food|bar|pub|library)$"]', 'nwr["shop"~"^(supermarket|mall|department_store)$"]'],
      applies: function (t, el) { return (/^(cafe|restaurant|fast_food|bar|pub|library)$/.test(t.amenity || "") || /^(supermarket|mall|department_store)$/.test(t.shop || "")) && named(t); },
      options: yn("air_conditioning") },
    { id: "place_toilets", icon: "🚾", kind: "choice", key: "toilets", recheck: 8, cat: "places",
      sel: ['nwr["amenity"~"^(cafe|restaurant|fast_food|bar|pub)$"]'],
      applies: function (t, el) { return /^(cafe|restaurant|fast_food|bar|pub)$/.test(t.amenity || "") && named(t); },
      options: yn("toilets") },
    { id: "reservation", icon: "📅", kind: "choice", key: "reservation", recheck: 8, cat: "places",
      sel: ['nwr["amenity"="restaurant"]'],
      applies: function (t, el) { return t.amenity === "restaurant" && named(t); },
      options: [o("yes", {"reservation": "yes"}), o("recommended", {"reservation": "recommended"}), o("required", {"reservation": "required"}), o("no", {"reservation": "no"})] },
    { id: "dog", icon: "🐕", kind: "choice", key: "dog", recheck: 8, cat: "places",
      sel: ['nwr["amenity"~"^(cafe|restaurant|fast_food|bar|pub)$"]', 'nwr["shop"]'],
      applies: function (t, el) { return (/^(cafe|restaurant|fast_food|bar|pub)$/.test(t.amenity || "") || shopOpen(t)) && named(t); },
      options: [o("yes", {"dog": "yes"}), o("leashed", {"dog": "leashed"}), o("no", {"dog": "no"})] },
    { id: "self_checkout", icon: "🧾", kind: "choice", key: "self_checkout", recheck: 8, cat: "places",
      sel: ['nwr["shop"~"^(supermarket|convenience|department_store|doityourself)$"]'],
      applies: function (t, el) { return /^(supermarket|convenience|department_store|doityourself)$/.test(t.shop || "") && named(t); },
      options: [o("yes", {"self_checkout": "yes"}), o("only", {"self_checkout": "only"}), o("no", {"self_checkout": "no"})] },
    { id: "pharmacy_dispensing", icon: "💊", kind: "choice", key: "dispensing", cat: "places",
      sel: ['nwr["amenity"="pharmacy"]'],
      applies: function (t, el) { return t.amenity === "pharmacy"; },
      options: yn("dispensing") },
    { id: "carwash_self", icon: "🚿", kind: "choice", key: "self_service", recheck: 8, cat: "places",
      sel: ['nwr["amenity"="car_wash"]'],
      applies: function (t, el) { return t.amenity === "car_wash"; },
      options: yn("self_service") },
    { id: "changing_table", icon: "🚼", kind: "choice", key: "changing_table", recheck: 8, cat: "things",
      sel: ['nwr["amenity"="toilets"]'],
      applies: function (t, el) { return t.amenity === "toilets" && t.access !== "private"; },
      options: yn("changing_table") },
    { id: "water_bottle", icon: "🍶", kind: "choice", key: "bottle", recheck: 8, cat: "things",
      sel: ['nwr["amenity"="drinking_water"]'],
      applies: function (t, el) { return t.amenity === "drinking_water"; },
      options: yn("bottle") },
    { id: "water_seasonal", icon: "🗓️", kind: "choice", key: "seasonal", recheck: 8, cat: "things",
      sel: ['nwr["amenity"="drinking_water"]', 'nwr["natural"="spring"]'],
      applies: function (t, el) { return t.amenity === "drinking_water" || t.natural === "spring"; },
      options: [o("no", {"seasonal": "no"}), o("yes", {"seasonal": "yes"})] },
    { id: "charging_capacity", icon: "🔌", kind: "number", key: "capacity", cat: "things", min: 1, max: 100,
      sel: ['nwr["amenity"="charging_station"][!"capacity"]'],
      applies: function (t, el) { return t.amenity === "charging_station"; } },
    { id: "charging_fee", icon: "💶", kind: "choice", key: "fee", recheck: 4, cat: "things",
      sel: ['nwr["amenity"="charging_station"]'],
      applies: function (t, el) { return t.amenity === "charging_station"; },
      options: yn("fee") },
    { id: "bench_covered", icon: "☂️", kind: "choice", key: "covered", cat: "things",
      sel: ['node["amenity"="bench"]'],
      applies: function (t, el) { return t.amenity === "bench"; },
      options: yn("covered") },
    { id: "bench_seats", icon: "🪑", kind: "number", key: "seats", cat: "things", min: 1, max: 50,
      sel: ['node["amenity"="bench"][!"seats"]'],
      applies: function (t, el) { return t.amenity === "bench"; } },
    { id: "picnic_covered", icon: "🧺", kind: "choice", key: "covered", cat: "things",
      sel: ['nwr["leisure"="picnic_table"]'],
      applies: function (t, el) { return t.leisure === "picnic_table"; },
      options: yn("covered") },
    { id: "vending_type", icon: "🥤", kind: "choice", key: "vending", cat: "things",
      sel: ['nwr["amenity"="vending_machine"][!"vending"]'],
      applies: function (t, el) { return t.amenity === "vending_machine"; },
      options: [o("drinks", {"vending": "drinks"}), o("sweets", {"vending": "sweets"}), o("coffee", {"vending": "coffee"}), o("public_transport_tickets", {"vending": "public_transport_tickets"}), o("parking_tickets", {"vending": "parking_tickets"}), o("cigarettes", {"vending": "cigarettes"}), o("excrement_bags", {"vending": "excrement_bags"}), o("water", {"vending": "water"})] },
    { id: "camp_fee", icon: "⛺", kind: "choice", key: "fee", recheck: 8, cat: "things",
      sel: ['nwr["tourism"="camp_site"]'],
      applies: function (t, el) { return t.tourism === "camp_site"; },
      options: yn("fee") },
    { id: "guidepost_routes", icon: "🪧", kind: "multi", cat: "streets",
      sel: ['node["information"="guidepost"]'],
      applies: function (t, el) { return t.information === "guidepost" && !t.hiking && !t.bicycle && !t.mtb; },
      options: [o("hiking", {"hiking": "yes"}), o("bicycle", {"bicycle": "yes"}), o("mtb", {"mtb": "yes"})] },
    { id: "path_smoothness", icon: "〰️", kind: "choice", key: "smoothness", recheck: 8, cat: "streets",
      sel: ['way["highway"~"^(footway|cycleway|path|pedestrian)$"]'],
      applies: function (t, el) { return el.t === "w" && /^(footway|cycleway|path|pedestrian)$/.test(t.highway || "") && t.area !== "yes" && t.indoor !== "yes"; },
      options: [o("excellent", {"smoothness": "excellent"}), o("good", {"smoothness": "good"}), o("intermediate", {"smoothness": "intermediate"}), o("bad", {"smoothness": "bad"}), o("very_bad", {"smoothness": "very_bad"}), o("horrible", {"smoothness": "horrible"})] },
    { id: "parking_capacity", icon: "🅿️", kind: "number", key: "capacity", cat: "parking", min: 1, max: 5000,
      sel: ['nwr["amenity"="parking"][!"capacity"]'],
      applies: function (t, el) { return t.amenity === "parking" && t.parking !== "street_side"; } },
    { id: "parking_disabled", icon: "♿", kind: "number", key: "capacity:disabled", cat: "parking", min: 0, max: 500,
      sel: ['nwr["amenity"="parking"]["capacity"][!"capacity:disabled"]'],
      applies: function (t, el) { return t.amenity === "parking" && !!t.capacity; } },
    { id: "parking_lit", icon: "💡", kind: "choice", key: "lit", recheck: 8, cat: "parking",
      sel: ['nwr["amenity"="parking"]'],
      applies: function (t, el) { return t.amenity === "parking" && t.parking !== "underground" && t.parking !== "multi-storey"; },
      options: yn("lit") },
    { id: "bike_parking_type", icon: "🚲", kind: "choice", key: "bicycle_parking", cat: "parking",
      sel: ['nwr["amenity"="bicycle_parking"][!"bicycle_parking"]'],
      applies: function (t, el) { return t.amenity === "bicycle_parking"; },
      options: [o("stands", {"bicycle_parking": "stands"}), o("wall_loops", {"bicycle_parking": "wall_loops"}), o("shed", {"bicycle_parking": "shed"}), o("lockers", {"bicycle_parking": "lockers"}), o("building", {"bicycle_parking": "building"})] },
    { id: "pitch_sport", icon: "⚽", kind: "choice", key: "sport", cat: "things",
      sel: ['nwr["leisure"="pitch"][!"sport"]'],
      applies: function (t, el) { return t.leisure === "pitch"; },
      options: [o("soccer", {"sport": "soccer"}), o("basketball", {"sport": "basketball"}), o("tennis", {"sport": "tennis"}), o("volleyball", {"sport": "volleyball"}), o("beachvolleyball", {"sport": "beachvolleyball"}), o("padel", {"sport": "padel"}), o("multi", {"sport": "multi"})] },
    { id: "pitch_surface", icon: "🟩", kind: "choice", key: "surface", recheck: 8, cat: "things",
      sel: ['nwr["leisure"="pitch"]'],
      applies: function (t, el) { return t.leisure === "pitch"; },
      options: [o("grass", {"surface": "grass"}), o("artificial_turf", {"surface": "artificial_turf"}), o("asphalt", {"surface": "asphalt"}), o("concrete", {"surface": "concrete"}), o("clay", {"surface": "clay"}), o("sand", {"surface": "sand"}), o("tartan", {"surface": "tartan"})] },
    { id: "atm_cash_in", icon: "🏧", kind: "choice", key: "cash_in", recheck: 8, cat: "places",
      sel: ['nwr["amenity"="atm"]'],
      applies: function (t, el) { return t.amenity === "atm"; },
      options: yn("cash_in") },
    // Maps wave E6: "Still there?" (StreetComplete's existence check). Only
    // asked once the thing has gone unchecked for `recheck` years (by
    // check_date, survey:date, else its last edit); "Still there" sets
    // check_date, "It's gone" leaves a note (never a deletion).
    { id: "exists_things", icon: "📍", kind: "exists", key: "", recheck: 4, cat: "things",
      sel: ['node["amenity"~"^(bench|waste_basket|post_box|clock|drinking_water|bicycle_parking|bbq|recycling)$"]',
        'node["leisure"="picnic_table"]', 'node["tourism"="information"]["information"~"^(board|map)$"]',
        'node["emergency"~"^(phone|defibrillator)$"]'],
      applies: function (t, el) {
        return el && el.t === "n" && (inList(t.amenity, ["bench", "waste_basket", "post_box", "clock", "drinking_water", "bicycle_parking", "bbq"]) ||
          (t.amenity === "recycling" && t.recycling_type === "container") || t.leisure === "picnic_table" ||
          (t.tourism === "information" && inList(t.information, ["board", "map"])) || inList(t.emergency, ["phone", "defibrillator"]));
      } },
    { id: "exists_vending", icon: "🪙", kind: "exists", key: "", recheck: 2, cat: "things",
      sel: ['node["amenity"~"^(vending_machine|telephone|atm)$"]'],
      applies: function (t, el) { return el && el.t === "n" && inList(t.amenity, ["vending_machine", "telephone", "atm"]) && t.vending !== "parking_tickets"; } }
  ];
  // Maps transit wave T9: interest profiles (StreetComplete-style presets).
  // A profile is a set of quests; choosing one turns every other quest off
  // (the synced settings `set.off`), and each quest can still be turned on
  // or off by hand afterwards.
  var PROFILES = [
    { id: "walk", icon: "🚶", cats: ["streets", "things"], ids: ["crossing_type", "crossing_island", "kerb_height", "tactile_paving", "bus_shelter", "bus_bench", "entrance_wheelchair"],
      not: ["path_sac_scale", "trail_visibility", "track_type", "maxspeed", "road_name", "pitch_sport", "pitch_surface", "vending_type", "fire_hydrant_type", "charging_capacity", "charging_fee", "camp_fee", "recycling", "postbox_times", "aed_indoor"] },
    { id: "bike", icon: "🚲", cats: ["parking"], ids: ["way_surface", "path_smoothness", "way_lit", "path_bicycle", "path_segregated", "steps_ramp_bike", "track_type", "guidepost_routes", "crossing_type", "water_drinkable", "water_bottle"],
      not: ["parking_fee", "parking_type", "parking_capacity", "parking_disabled", "parking_lit"] },
    { id: "transit", icon: "🚏", cats: ["transit"], ids: ["entrance_wheelchair", "elevator_wheelchair", "subway_entrance_wheelchair"], not: [] },
    { id: "hike", icon: "🥾", cats: [], ids: ["path_sac_scale", "trail_visibility", "track_type", "way_surface", "path_smoothness", "water_drinkable", "water_seasonal", "water_bottle", "shelter_type", "guidepost_routes", "camp_fee", "picnic_covered", "bench_backrest", "toilets_fee"], not: [] },
    { id: "access", icon: "♿", cats: [], ids: ["wheelchair", "toilets_wheelchair", "tactile_paving", "kerb_height", "crossing_sound", "crossing_button", "crossing_island", "stop_wheelchair", "subway_entrance_wheelchair", "elevator_wheelchair", "entrance_wheelchair", "entrance_automatic", "steps_handrail", "steps_count", "parking_disabled", "path_smoothness", "changing_table", "bench_backrest"], not: [] }
  ];
  function profileIds(pid) {
    var p = null;
    PROFILES.forEach(function (x) { if (x.id === pid) p = x; });
    if (!p) return null;
    return QUESTS.filter(function (q) { return (p.ids.indexOf(q.id) >= 0 || p.cats.indexOf(q.cat) >= 0) && p.not.indexOf(q.id) < 0; })
      .map(function (q) { return q.id; });
  }
  //   → the `off` list for a profile ("all" → []), or null
  function profileOff(pid) {
    if (pid === "all") return [];
    var on = profileIds(pid);
    if (!on) return null;
    return QUESTS.filter(function (q) { return on.indexOf(q.id) < 0; }).map(function (q) { return q.id; }).sort();
  }
  //   which profile an `off` list is exactly, or ""
  function profileOf(off) {
    var k = (off || []).slice().sort().join(",");
    if (!k) return "all";
    for (var i = 0; i < PROFILES.length; i++) if (profileOff(PROFILES[i].id).join(",") === k) return PROFILES[i].id;
    return "";
  }

  // Maps transit wave T9: stops of the public timetable (GTFS packs) with
  // no stop in OpenStreetMap near them: a hint to look and leave a note.
  //   stops [{ id, name, lat, lon }], els (array or map of parsed
  //   elements) → the stops with no OSM stop within maxM (60 m), ≤ 50
  function osmStop(t) {
    return t.highway === "bus_stop" || t.public_transport === "platform" || t.public_transport === "stop_position" ||
      /^(tram_stop|station|halt|platform)$/.test(t.railway || "") || t.amenity === "bus_station";
  }
  function gtfsGaps(stops, els, maxM) {
    maxM = maxM || 60;
    var list = Array.isArray(els) ? els : Object.keys(els || {}).map(function (k) { return els[k]; });
    var have = list.filter(function (e) { return e && e.tags && okLat(e.lat) && okLon(e.lon) && osmStop(e.tags); });
    var out = [];
    (stops || []).forEach(function (s) {
      if (out.length >= 50 || !s || !okLat(s.lat) || !okLon(s.lon)) return;
      var near = have.some(function (e) {
        var dy = (e.lat - s.lat) * 111320, dx = (e.lon - s.lon) * 111320 * Math.cos(s.lat * Math.PI / 180);
        return dx * dx + dy * dy <= maxM * maxM;
      });
      if (!near) out.push({ id: String(s.id || "").slice(0, 40), name: String(s.name || "").slice(0, LIM.name), lat: s.lat, lon: s.lon });
    });
    return out;
  }

  var OLD_CAT = { opening_hours: "places", wheelchair: "places", smoking: "places", bank_atm: "places", religion: "places",
    way_lit: "streets", way_surface: "streets", bus_shelter: "transit", bus_bench: "transit", crossing_type: "transit",
    building_levels: "buildings", housenumber: "buildings", bench_backrest: "things", toilets_fee: "things",
    recycling: "things", playground_access: "things" };
  // Answers made from an overlay (overlays-core.js, maps wave 8B) that no
  // pin asks: valid in the slice and counted, never in QUESTS.
  var OVERLAY_ONLY = [
    { id: "sidewalk", icon: "🚶", kind: "overlay", key: "sidewalk", cat: "streets", sel: [],
      applies: function () { return false; } },
    // wave H7: the cycle lanes overlay
    { id: "cycleway", icon: "🚴", kind: "overlay", key: "cycleway", cat: "streets", sel: [],
      applies: function () { return false; } }
  ];
  // ---------- texts ----------
  // UI strings of the quests: q.<quest>.title / .q / .none, q.<quest>.<option>
  // (else q.yes / q.no) and q.cat.<category>. Other languages: the "maps" pack.
  var STR = {
    en: {
      "q.opening_hours.title": "Opening hours",
      "q.opening_hours.q": "When is {name} open?",
      "q.wheelchair.title": "Wheelchair access",
      "q.wheelchair.q": "Can you get into {name} in a wheelchair?",
      "q.wheelchair.yes": "Yes, fully",
      "q.wheelchair.limited": "Partly (a small step, help needed)",
      "q.no": "No",
      "q.bench_backrest.title": "Bench backrest",
      "q.bench_backrest.q": "Does this bench have a backrest?",
      "q.yes": "Yes",
      "q.bus_shelter.title": "Bus stop shelter",
      "q.bus_shelter.q": "Does this bus stop have a shelter?",
      "q.bus_bench.title": "Bench at the bus stop",
      "q.bus_bench.q": "Is there a bench at this bus stop?",
      "q.crossing_type.title": "Crossing type",
      "q.crossing_type.q": "What kind of crossing is this?",
      "q.crossing_type.traffic_signals": "With traffic lights",
      "q.crossing_type.marked": "Marked (zebra), no lights",
      "q.crossing_type.unmarked": "No markings",
      "q.way_lit.title": "Street lights",
      "q.way_lit.q": "Is {name} lit at night?",
      "q.way_lit.yes": "Yes, it has street lights",
      "q.way_surface.title": "Surface",
      "q.way_surface.q": "What is the surface of {name}?",
      "q.way_surface.asphalt": "Asphalt",
      "q.way_surface.concrete": "Concrete",
      "q.way_surface.paving_stones": "Paving stones",
      "q.way_surface.sett": "Cobblestones (sett)",
      "q.way_surface.compacted": "Compacted gravel",
      "q.way_surface.gravel": "Loose gravel",
      "q.way_surface.ground": "Bare ground",
      "q.way_surface.grass": "Grass",
      "q.way_surface.sand": "Sand",
      "q.toilets_fee.title": "Toilets fee",
      "q.toilets_fee.q": "Do these toilets cost money?",
      "q.toilets_fee.yes": "Yes, you pay",
      "q.toilets_fee.no": "No, free",
      "q.recycling.title": "Recycling",
      "q.recycling.q": "What can you recycle here?",
      "q.recycling.glass_bottles": "Glass bottles",
      "q.recycling.paper": "Paper",
      "q.recycling.plastic": "Plastic",
      "q.recycling.cans": "Cans",
      "q.recycling.clothes": "Clothes",
      "q.recycling.batteries": "Batteries",
      "q.recycling.small_appliances": "Small appliances",
      "q.recycling.cooking_oil": "Cooking oil",
      "q.religion.title": "Religion",
      "q.religion.q": "Which religion is {name} for?",
      "q.religion.christian": "Christian",
      "q.religion.muslim": "Muslim",
      "q.religion.jewish": "Jewish",
      "q.religion.buddhist": "Buddhist",
      "q.religion.hindu": "Hindu",
      "q.religion.multifaith": "For several religions",
      "q.building_levels.title": "Building floors",
      "q.building_levels.q": "How many floors does this building have above the ground (ground floor included, roof not)?",
      "q.housenumber.title": "House number",
      "q.housenumber.q": "What is the house number of this building?",
      "q.housenumber.none": "It has no number",
      "q.playground_access.title": "Playground access",
      "q.playground_access.q": "Who can use this playground?",
      "q.playground_access.yes": "Everyone",
      "q.playground_access.customers": "Only customers",
      "q.playground_access.private": "Private (residents only)",
      "q.smoking.title": "Smoking",
      "q.smoking.q": "Is smoking allowed at {name}?",
      "q.smoking.outside": "Only outside",
      "q.smoking.separated": "In a separate room",
      "q.smoking.yes": "Yes, inside too",
      "q.bank_atm.title": "ATM at the bank",
      "q.bank_atm.q": "Does {name} have an ATM?",
      "q.maxspeed.title": "Speed limit",
      "q.maxspeed.q": "What speed limit is signed on {name} (km/h)? Answer only if you see a sign.",
      "q.road_name.title": "Street name",
      "q.road_name.q": "What is the name of this street, as on the sign?",
      "q.road_name.none": "It has no name",
      "q.steps_count.title": "Number of steps",
      "q.steps_count.q": "How many steps are there?",
      "q.steps_handrail.title": "Handrail",
      "q.steps_handrail.q": "Do these steps have a handrail?",
      "q.tactile_paving.title": "Tactile paving at the crossing",
      "q.tactile_paving.q": "Is there tactile paving (raised bumps) on both sides of this crossing?",
      "q.tactile_paving.incorrect": "Only on one side, or wrongly laid",
      "q.stop_name.title": "Stop name",
      "q.stop_name.q": "What is the name of this stop, as on its sign?",
      "q.stop_name.none": "No name on the sign",
      "q.level_crossing_barrier.title": "Level crossing barrier",
      "q.level_crossing_barrier.q": "What barrier does this railway crossing have?",
      "q.level_crossing_barrier.no": "None",
      "q.level_crossing_barrier.half": "Half barriers",
      "q.level_crossing_barrier.full": "Full barriers",
      "q.level_crossing_barrier.gate": "Gates",
      "q.parking_fee.title": "Parking fee",
      "q.parking_fee.q": "Do you have to pay to park here?",
      "q.parking_fee.yes": "Yes, you pay",
      "q.parking_fee.no": "No, free",
      "q.parking_type.title": "Kind of car park",
      "q.parking_type.q": "What kind of car park is this?",
      "q.parking_type.surface": "Open-air lot",
      "q.parking_type.multi-storey": "Multi-storey",
      "q.parking_type.underground": "Underground",
      "q.parking_type.street_side": "Bays beside the street",
      "q.bike_parking_capacity.title": "Bicycle parking spaces",
      "q.bike_parking_capacity.q": "How many bicycles can be parked here?",
      "q.bike_parking_covered.title": "Covered bicycle parking",
      "q.bike_parking_covered.q": "Is this bicycle parking covered?",
      "q.diet_vegetarian.title": "Vegetarian food",
      "q.diet_vegetarian.q": "Does {name} serve vegetarian dishes?",
      "q.diet_vegetarian.only": "Only vegetarian",
      "q.diet_vegetarian.yes": "Yes, several",
      "q.diet_vegetarian.limited": "A few",
      "q.diet_vegan.title": "Vegan food",
      "q.diet_vegan.q": "Does {name} serve vegan dishes?",
      "q.diet_vegan.only": "Only vegan",
      "q.diet_vegan.yes": "Yes, several",
      "q.diet_vegan.limited": "A few",
      "q.payment.title": "Ways to pay",
      "q.payment.q": "How can you pay at {name}?",
      "q.payment.cash": "Cash",
      "q.payment.debit_cards": "Debit cards",
      "q.payment.credit_cards": "Credit cards",
      "q.payment.contactless": "Contactless (tap)",
      "q.internet_access.title": "Wi-Fi",
      "q.internet_access.q": "Does {name} offer Wi-Fi to customers?",
      "q.internet_access.wlan": "Yes",
      "q.toilets_wheelchair.title": "Wheelchair toilet",
      "q.toilets_wheelchair.q": "Can these toilets be used from a wheelchair?",
      "q.toilets_wheelchair.limited": "Partly",
      "q.aed_indoor.title": "Defibrillator",
      "q.aed_indoor.q": "Is this defibrillator (AED) inside a building?",
      "q.aed_indoor.yes": "Yes, inside",
      "q.aed_indoor.no": "No, outside",
      "q.fire_hydrant_type.title": "Fire hydrant",
      "q.fire_hydrant_type.q": "What kind of fire hydrant is this?",
      "q.fire_hydrant_type.pillar": "Pillar above the ground",
      "q.fire_hydrant_type.underground": "Underground (a lid in the street)",
      "q.fire_hydrant_type.wall": "On a wall",
      "q.postbox_times.title": "Postbox collection times",
      "q.postbox_times.q": "When is this postbox emptied?",
      "q.building_type.title": "Kind of building",
      "q.building_type.q": "What kind of building is this?",
      "q.building_type.house": "House",
      "q.building_type.apartments": "Apartment block",
      "q.building_type.commercial": "Offices or shops",
      "q.building_type.industrial": "Industrial",
      "q.building_type.garage": "Garage",
      "q.building_type.shed": "Shed",
      "q.building_type.school": "School",
      "q.building_type.church": "Church",
      "q.building_type.ruins": "Ruins",
      "q.sidewalk.title": "Sidewalks",
      "q.cycleway.title": "Cycle lanes",
      "q.path_sac_scale.title": "Hiking difficulty",
      "q.path_sac_scale.q": "How hard is {name} to walk?",
      "q.path_sac_scale.hiking": "T1 · Easy: good path, trainers are fine",
      "q.path_sac_scale.mountain_hiking": "T2 · Mountain path: uneven, steep in places",
      "q.path_sac_scale.demanding_mountain_hiking": "T3 · Demanding: rocky, sometimes hands needed",
      "q.path_sac_scale.alpine_hiking": "T4 · Alpine: path not always clear, easy climbing",
      "q.path_sac_scale.demanding_alpine_hiking": "T5 · Demanding alpine: climbing, exposed",
      "q.path_sac_scale.difficult_alpine_hiking": "T6 · Difficult alpine: for experts only",
      "q.trail_visibility.title": "Path visibility",
      "q.trail_visibility.q": "How well can you see {name} on the ground?",
      "q.trail_visibility.excellent": "Excellent: clear, marked everywhere",
      "q.trail_visibility.good": "Good: clear, some marks",
      "q.trail_visibility.intermediate": "Intermediate: you have to look for it now and then",
      "q.trail_visibility.bad": "Bad: often hard to find",
      "q.trail_visibility.horrible": "Horrible: mostly cannot be seen",
      "q.trail_visibility.no": "Not visible at all",
      "q.track_type.title": "Track surface",
      "q.track_type.q": "How firm is {name}?",
      "q.track_type.grade1": "Solid: asphalt, concrete or paving",
      "q.track_type.grade2": "Mostly solid: gravel or compacted",
      "q.track_type.grade3": "Mixed: hard and soft parts",
      "q.track_type.grade4": "Mostly soft: earth or grass, some gravel",
      "q.track_type.grade5": "Soft: earth, sand or grass only",
      "q.path_bicycle.title": "Bikes on the path",
      "q.path_bicycle.q": "May you ride a bike on {name}?",
      "q.path_bicycle.designated": "Yes, a sign shows it is for bikes",
      "q.path_bicycle.yes": "Yes, allowed",
      "q.path_bicycle.dismount": "Only pushing the bike",
      "q.path_bicycle.no": "No, bikes are not allowed",
      "q.path_segregated.title": "Bikes and walkers",
      "q.path_segregated.q": "Do bikes and people on foot have separate lanes on {name}?",
      "q.path_segregated.yes": "Yes, separate lanes",
      "q.path_segregated.no": "No, one shared way",
      "q.steps_ramp_bike.title": "Bike ramp on steps",
      "q.steps_ramp_bike.q": "Do these steps have a groove or ramp to push a bike?",
      "q.water_drinkable.title": "Drinking water",
      "q.water_drinkable.q": "Is the water here marked as drinkable?",
      "q.exists_things.title": "Still there? (street furniture)",
      "q.exists_things.q": "Is it still there: {name}?",
      "q.exists_vending.title": "Still there? (machines, phones, ATMs)",
      "q.exists_vending.q": "Is it still there: {name}?",
      "q.what.bench": "bench",
      "q.what.waste_basket": "waste basket",
      "q.what.post_box": "post box",
      "q.what.clock": "clock",
      "q.what.drinking_water": "drinking water tap",
      "q.what.bicycle_parking": "bicycle parking",
      "q.what.bbq": "barbecue",
      "q.what.recycling": "recycling container",
      "q.what.picnic_table": "picnic table",
      "q.what.board": "information board",
      "q.what.map": "map board",
      "q.what.phone": "emergency phone",
      "q.what.defibrillator": "defibrillator",
      "q.what.vending_machine": "vending machine",
      "q.what.telephone": "public phone",
      "q.what.atm": "ATM",
      "q.water_drinkable.yes": "Yes, drinking water",
      "q.water_drinkable.no": "No, not for drinking",
      "q.shelter_type.title": "Kind of shelter",
      "q.shelter_type.q": "What kind of shelter is this?",
      "q.shelter_type.picnic_shelter": "A roof over picnic tables",
      "q.shelter_type.weather_shelter": "A shelter from the weather (walls)",
      "q.shelter_type.lean_to": "Lean-to: three walls, open at the front",
      "q.shelter_type.basic_hut": "A basic hut with a door",
      "q.shelter_type.sun_shelter": "Only shade from the sun",
      "q.stop_lit.title": "Light at the stop",
      "q.stop_lit.q": "Is this stop lit at night?",
      "q.stop_bin.title": "Bin at the stop",
      "q.stop_bin.q": "Is there a litter bin at this stop?",
      "q.stop_wheelchair.title": "Stop for wheelchairs",
      "q.stop_wheelchair.q": "Can you reach and board here in a wheelchair (no step, enough room)?",
      "q.stop_wheelchair.yes": "Yes",
      "q.stop_wheelchair.limited": "Partly, with some help",
      "q.stop_wheelchair.no": "No",
      "q.stop_route_ref.title": "Lines at the stop",
      "q.stop_route_ref.q": "Which lines stop here, as on the sign? Separate them with ;",
      "q.stop_departures.title": "Departures board",
      "q.stop_departures.q": "Is there a departures board here?",
      "q.stop_departures.realtime": "Yes, a live screen",
      "q.stop_departures.timetable": "Only a printed timetable",
      "q.stop_departures.no": "No",
      "q.subway_entrance_wheelchair.title": "Station entrance without steps",
      "q.subway_entrance_wheelchair.q": "Can you get into the station here without steps (lift or ramp)?",
      "q.subway_entrance_wheelchair.yes": "Yes",
      "q.subway_entrance_wheelchair.limited": "Partly (escalator or a few steps)",
      "q.subway_entrance_wheelchair.no": "No, only stairs",
      "q.elevator_wheelchair.title": "Lift for wheelchairs",
      "q.elevator_wheelchair.q": "Does a wheelchair fit in this lift?",
      "q.kerb_height.title": "Kerb height",
      "q.kerb_height.q": "How high is the kerb here?",
      "q.kerb_height.raised": "Raised: a step",
      "q.kerb_height.lowered": "Lowered: a small edge",
      "q.kerb_height.flush": "Flush: no edge at all",
      "q.kerb_height.no": "No kerb",
      "q.crossing_island.title": "Crossing island",
      "q.crossing_island.q": "Is there an island in the middle of this crossing to wait on?",
      "q.crossing_sound.title": "Sound at the lights",
      "q.crossing_sound.q": "Do these lights make a sound for blind people?",
      "q.crossing_button.title": "Push button at the lights",
      "q.crossing_button.q": "Do you press a button to get green here?",
      "q.platform_shelter.title": "Shelter on the platform",
      "q.platform_shelter.q": "Is there a roof or shelter on this platform?",
      "q.taxi_capacity.title": "Taxi stand size",
      "q.taxi_capacity.q": "How many taxis fit at this stand?",
      "q.level_crossing_light.title": "Lights at the level crossing",
      "q.level_crossing_light.q": "Are there flashing lights at this railway crossing?",
      "q.entrance_wheelchair.title": "Entrance without steps",
      "q.entrance_wheelchair.q": "Can you go through this entrance in a wheelchair?",
      "q.entrance_wheelchair.yes": "Yes, level or a ramp",
      "q.entrance_wheelchair.limited": "One small step",
      "q.entrance_wheelchair.no": "No, steps",
      "q.entrance_automatic.title": "Automatic door",
      "q.entrance_automatic.q": "Does this door open by itself?",
      "q.entrance_automatic.yes": "Yes",
      "q.entrance_automatic.button": "With a button",
      "q.entrance_automatic.no": "No",
      "q.cuisine.title": "Kind of food",
      "q.cuisine.q": "What food does {name} mostly serve?",
      "q.cuisine.greek": "Greek",
      "q.cuisine.souvlaki": "Souvlaki, gyros",
      "q.cuisine.pizza": "Pizza",
      "q.cuisine.italian": "Italian",
      "q.cuisine.burger": "Burgers",
      "q.cuisine.seafood": "Fish and seafood",
      "q.cuisine.asian": "Asian",
      "q.cuisine.sandwich": "Sandwiches",
      "q.cuisine.coffee_shop": "Coffee and snacks",
      "q.outdoor_seating.title": "Seats outside",
      "q.outdoor_seating.q": "Does {name} have tables outside?",
      "q.takeaway.title": "Takeaway",
      "q.takeaway.q": "Can you take food away from {name}?",
      "q.takeaway.yes": "Yes",
      "q.takeaway.only": "Only takeaway",
      "q.takeaway.no": "No",
      "q.delivery.title": "Delivery",
      "q.delivery.q": "Does {name} deliver (its own delivery, as signed)?",
      "q.air_conditioning.title": "Air conditioning",
      "q.air_conditioning.q": "Is {name} air-conditioned?",
      "q.place_toilets.title": "Toilets for guests",
      "q.place_toilets.q": "Does {name} have toilets for its guests?",
      "q.reservation.title": "Booking a table",
      "q.reservation.q": "Do you book a table at {name}?",
      "q.reservation.yes": "You can",
      "q.reservation.recommended": "Better to book",
      "q.reservation.required": "Only with a booking",
      "q.reservation.no": "No bookings",
      "q.dog.title": "Dogs",
      "q.dog.q": "May dogs come into {name}?",
      "q.dog.yes": "Yes",
      "q.dog.leashed": "On a lead",
      "q.dog.no": "No",
      "q.self_checkout.title": "Self-checkout",
      "q.self_checkout.q": "Does {name} have self-checkout tills?",
      "q.self_checkout.yes": "Yes",
      "q.self_checkout.only": "Only self-checkout",
      "q.self_checkout.no": "No",
      "q.pharmacy_dispensing.title": "Prescriptions",
      "q.pharmacy_dispensing.q": "Does this pharmacy fill prescriptions?",
      "q.carwash_self.title": "Self-service car wash",
      "q.carwash_self.q": "Do you wash the car yourself here?",
      "q.changing_table.title": "Baby changing table",
      "q.changing_table.q": "Is there a baby changing table in these toilets?",
      "q.water_bottle.title": "Bottle refill",
      "q.water_bottle.q": "Can you fill a bottle easily here?",
      "q.water_seasonal.title": "Water all year",
      "q.water_seasonal.q": "Does this water run all year round?",
      "q.water_seasonal.no": "Yes, all year",
      "q.water_seasonal.yes": "Only in some seasons",
      "q.charging_capacity.title": "Charging points",
      "q.charging_capacity.q": "How many cars can charge here at once?",
      "q.charging_fee.title": "Charging costs",
      "q.charging_fee.q": "Do you pay to charge here?",
      "q.bench_covered.title": "Covered bench",
      "q.bench_covered.q": "Is this bench under a roof?",
      "q.bench_seats.title": "Seats on the bench",
      "q.bench_seats.q": "How many people can sit on this bench?",
      "q.picnic_covered.title": "Covered picnic table",
      "q.picnic_covered.q": "Is this picnic table under a roof?",
      "q.vending_type.title": "Vending machine",
      "q.vending_type.q": "What does this machine sell?",
      "q.vending_type.drinks": "Drinks",
      "q.vending_type.sweets": "Snacks and sweets",
      "q.vending_type.coffee": "Coffee",
      "q.vending_type.public_transport_tickets": "Transport tickets",
      "q.vending_type.parking_tickets": "Parking tickets",
      "q.vending_type.cigarettes": "Cigarettes",
      "q.vending_type.excrement_bags": "Dog bags",
      "q.vending_type.water": "Water refill",
      "q.camp_fee.title": "Camping fee",
      "q.camp_fee.q": "Do you pay to camp here?",
      "q.guidepost_routes.title": "Signpost for",
      "q.guidepost_routes.q": "Who is this signpost for?",
      "q.guidepost_routes.hiking": "Hikers",
      "q.guidepost_routes.bicycle": "Cyclists",
      "q.guidepost_routes.mtb": "Mountain bikes",
      "q.path_smoothness.title": "How smooth",
      "q.path_smoothness.q": "How smooth is {name} for wheels (bike, pram, wheelchair)?",
      "q.path_smoothness.excellent": "Like new, very smooth",
      "q.path_smoothness.good": "Smooth, small cracks",
      "q.path_smoothness.intermediate": "Bumpy, fine for city bikes",
      "q.path_smoothness.bad": "Rough, hard for prams",
      "q.path_smoothness.very_bad": "Very rough, only sturdy wheels",
      "q.path_smoothness.horrible": "Only on foot",
      "q.parking_capacity.title": "Parking spaces",
      "q.parking_capacity.q": "About how many cars fit here?",
      "q.parking_disabled.title": "Disabled parking spaces",
      "q.parking_disabled.q": "How many spaces are for disabled drivers? (0 if none)",
      "q.parking_lit.title": "Lit car park",
      "q.parking_lit.q": "Is this car park lit at night?",
      "q.bike_parking_type.title": "Kind of bike parking",
      "q.bike_parking_type.q": "What kind of bike parking is this?",
      "q.bike_parking_type.stands": "Stands to lock the frame",
      "q.bike_parking_type.wall_loops": "Wheel holders only",
      "q.bike_parking_type.shed": "A shed or cage",
      "q.bike_parking_type.lockers": "Lockers",
      "q.bike_parking_type.building": "Inside a building",
      "q.pitch_sport.title": "Sport on the pitch",
      "q.pitch_sport.q": "What is played on this pitch?",
      "q.pitch_sport.soccer": "Football",
      "q.pitch_sport.basketball": "Basketball",
      "q.pitch_sport.tennis": "Tennis",
      "q.pitch_sport.volleyball": "Volleyball",
      "q.pitch_sport.beachvolleyball": "Beach volleyball",
      "q.pitch_sport.padel": "Padel",
      "q.pitch_sport.multi": "Several sports",
      "q.pitch_surface.title": "Pitch surface",
      "q.pitch_surface.q": "What is the surface of this pitch?",
      "q.pitch_surface.grass": "Grass",
      "q.pitch_surface.artificial_turf": "Artificial grass",
      "q.pitch_surface.asphalt": "Asphalt",
      "q.pitch_surface.concrete": "Concrete",
      "q.pitch_surface.clay": "Clay",
      "q.pitch_surface.sand": "Sand",
      "q.pitch_surface.tartan": "Rubber (tartan)",
      "q.atm_cash_in.title": "Deposit at the ATM",
      "q.atm_cash_in.q": "Can you pay cash in at this ATM?",
      "q.cat.places": "Shops and cafés",
      "q.cat.streets": "Streets and paths",
      "q.cat.transit": "Stops and crossings",
      "q.cat.parking": "Parking",
      "q.cat.buildings": "Buildings and addresses",
      "q.cat.things": "Street furniture"
    },
    el: {
      "q.opening_hours.title": "Ωράριο",
      "q.opening_hours.q": "Πότε είναι ανοιχτό το {name};",
      "q.wheelchair.title": "Πρόσβαση με αμαξίδιο",
      "q.wheelchair.q": "Μπαίνει κανείς στο {name} με αμαξίδιο;",
      "q.wheelchair.yes": "Ναι, πλήρως",
      "q.wheelchair.limited": "Εν μέρει (ένα σκαλάκι, χρειάζεται βοήθεια)",
      "q.no": "Όχι",
      "q.bench_backrest.title": "Πλάτη στο παγκάκι",
      "q.bench_backrest.q": "Έχει πλάτη αυτό το παγκάκι;",
      "q.yes": "Ναι",
      "q.bus_shelter.title": "Στέγαστρο στάσης",
      "q.bus_shelter.q": "Έχει στέγαστρο αυτή η στάση;",
      "q.bus_bench.title": "Παγκάκι στη στάση",
      "q.bus_bench.q": "Υπάρχει παγκάκι σε αυτή τη στάση;",
      "q.crossing_type.title": "Είδος διάβασης",
      "q.crossing_type.q": "Τι διάβαση είναι αυτή;",
      "q.crossing_type.traffic_signals": "Με φανάρι",
      "q.crossing_type.marked": "Διαγράμμιση (ζέβρα), χωρίς φανάρι",
      "q.crossing_type.unmarked": "Χωρίς διαγράμμιση",
      "q.way_lit.title": "Φωτισμός δρόμου",
      "q.way_lit.q": "Φωτίζεται τη νύχτα: {name};",
      "q.way_lit.yes": "Ναι, έχει φώτα",
      "q.way_surface.title": "Επιφάνεια",
      "q.way_surface.q": "Τι επιφάνεια έχει: {name};",
      "q.way_surface.asphalt": "Άσφαλτος",
      "q.way_surface.concrete": "Μπετόν",
      "q.way_surface.paving_stones": "Πλάκες / κυβόλιθοι",
      "q.way_surface.sett": "Καλντερίμι",
      "q.way_surface.compacted": "Πατημένο χαλίκι",
      "q.way_surface.gravel": "Χαλίκι",
      "q.way_surface.ground": "Χώμα",
      "q.way_surface.grass": "Χορτάρι",
      "q.way_surface.sand": "Άμμος",
      "q.toilets_fee.title": "Χρέωση τουαλέτας",
      "q.toilets_fee.q": "Έχουν χρέωση αυτές οι τουαλέτες;",
      "q.toilets_fee.yes": "Ναι, πληρώνεις",
      "q.toilets_fee.no": "Όχι, δωρεάν",
      "q.recycling.title": "Ανακύκλωση",
      "q.recycling.q": "Τι ανακυκλώνεται εδώ;",
      "q.recycling.glass_bottles": "Γυάλινα μπουκάλια",
      "q.recycling.paper": "Χαρτί",
      "q.recycling.plastic": "Πλαστικό",
      "q.recycling.cans": "Κουτάκια",
      "q.recycling.clothes": "Ρούχα",
      "q.recycling.batteries": "Μπαταρίες",
      "q.recycling.small_appliances": "Μικρές συσκευές",
      "q.recycling.cooking_oil": "Μαγειρικό λάδι",
      "q.religion.title": "Θρήσκευμα",
      "q.religion.q": "Σε ποιο θρήσκευμα ανήκει: {name};",
      "q.religion.christian": "Χριστιανικό",
      "q.religion.muslim": "Μουσουλμανικό",
      "q.religion.jewish": "Εβραϊκό",
      "q.religion.buddhist": "Βουδιστικό",
      "q.religion.hindu": "Ινδουιστικό",
      "q.religion.multifaith": "Για πολλά θρησκεύματα",
      "q.building_levels.title": "Όροφοι κτιρίου",
      "q.building_levels.q": "Πόσους ορόφους έχει πάνω από το έδαφος (μαζί με το ισόγειο, χωρίς τη σοφίτα);",
      "q.housenumber.title": "Αριθμός",
      "q.housenumber.q": "Τι αριθμό έχει αυτό το κτίριο;",
      "q.housenumber.none": "Δεν έχει αριθμό",
      "q.playground_access.title": "Πρόσβαση στην παιδική χαρά",
      "q.playground_access.q": "Ποιος μπορεί να χρησιμοποιήσει αυτή την παιδική χαρά;",
      "q.playground_access.yes": "Όλοι",
      "q.playground_access.customers": "Μόνο πελάτες",
      "q.playground_access.private": "Ιδιωτική (μόνο κάτοικοι)",
      "q.smoking.title": "Κάπνισμα",
      "q.smoking.q": "Επιτρέπεται το κάπνισμα στο {name};",
      "q.smoking.outside": "Μόνο έξω",
      "q.smoking.separated": "Σε χωριστό χώρο",
      "q.smoking.yes": "Ναι, και μέσα",
      "q.bank_atm.title": "ΑΤΜ στην τράπεζα",
      "q.bank_atm.q": "Έχει ΑΤΜ: {name};",
      "q.maxspeed.title": "Όριο ταχύτητας",
      "q.maxspeed.q": "Τι όριο ταχύτητας γράφει η πινακίδα στο {name} (χλμ./ώρα); Απάντησε μόνο αν βλέπεις πινακίδα.",
      "q.road_name.title": "Όνομα δρόμου",
      "q.road_name.q": "Πώς λέγεται αυτός ο δρόμος, όπως γράφει η πινακίδα;",
      "q.road_name.none": "Δεν έχει όνομα",
      "q.steps_count.title": "Πόσα σκαλιά",
      "q.steps_count.q": "Πόσα σκαλιά έχει;",
      "q.steps_handrail.title": "Κουπαστή",
      "q.steps_handrail.q": "Έχουν κουπαστή αυτά τα σκαλιά;",
      "q.tactile_paving.title": "Όδευση τυφλών στη διάβαση",
      "q.tactile_paving.q": "Υπάρχει όδευση τυφλών (ανάγλυφες πλάκες) και στις δύο πλευρές της διάβασης;",
      "q.tactile_paving.incorrect": "Μόνο στη μία πλευρά ή λάθος τοποθετημένη",
      "q.stop_name.title": "Όνομα στάσης",
      "q.stop_name.q": "Πώς λέγεται αυτή η στάση, όπως γράφει η πινακίδα;",
      "q.stop_name.none": "Η πινακίδα δεν έχει όνομα",
      "q.level_crossing_barrier.title": "Μπάρα στην ισόπεδη διάβαση",
      "q.level_crossing_barrier.q": "Τι μπάρα έχει αυτή η σιδηροδρομική διάβαση;",
      "q.level_crossing_barrier.no": "Καμία",
      "q.level_crossing_barrier.half": "Μισές μπάρες",
      "q.level_crossing_barrier.full": "Μπάρες σε όλο το πλάτος",
      "q.level_crossing_barrier.gate": "Πύλες",
      "q.parking_fee.title": "Χρέωση στάθμευσης",
      "q.parking_fee.q": "Πληρώνεις για να παρκάρεις εδώ;",
      "q.parking_fee.yes": "Ναι, πληρώνεις",
      "q.parking_fee.no": "Όχι, δωρεάν",
      "q.parking_type.title": "Είδος πάρκινγκ",
      "q.parking_type.q": "Τι πάρκινγκ είναι αυτό;",
      "q.parking_type.surface": "Υπαίθριο",
      "q.parking_type.multi-storey": "Πολυώροφο",
      "q.parking_type.underground": "Υπόγειο",
      "q.parking_type.street_side": "Θέσεις στην άκρη του δρόμου",
      "q.bike_parking_capacity.title": "Θέσεις ποδηλάτων",
      "q.bike_parking_capacity.q": "Πόσα ποδήλατα χωράνε εδώ;",
      "q.bike_parking_covered.title": "Στέγαστρο ποδηλάτων",
      "q.bike_parking_covered.q": "Έχει στέγαστρο αυτή η θέση ποδηλάτων;",
      "q.diet_vegetarian.title": "Χορτοφαγικό φαγητό",
      "q.diet_vegetarian.q": "Σερβίρει χορτοφαγικά πιάτα το {name};",
      "q.diet_vegetarian.only": "Μόνο χορτοφαγικά",
      "q.diet_vegetarian.yes": "Ναι, αρκετά",
      "q.diet_vegetarian.limited": "Λίγα",
      "q.diet_vegan.title": "Vegan φαγητό",
      "q.diet_vegan.q": "Σερβίρει vegan πιάτα το {name};",
      "q.diet_vegan.only": "Μόνο vegan",
      "q.diet_vegan.yes": "Ναι, αρκετά",
      "q.diet_vegan.limited": "Λίγα",
      "q.payment.title": "Τρόποι πληρωμής",
      "q.payment.q": "Πώς πληρώνεις στο {name};",
      "q.payment.cash": "Μετρητά",
      "q.payment.debit_cards": "Χρεωστική κάρτα",
      "q.payment.credit_cards": "Πιστωτική κάρτα",
      "q.payment.contactless": "Ανέπαφα",
      "q.internet_access.title": "Wi-Fi",
      "q.internet_access.q": "Έχει Wi-Fi για τους πελάτες το {name};",
      "q.internet_access.wlan": "Ναι",
      "q.toilets_wheelchair.title": "Τουαλέτα για αμαξίδιο",
      "q.toilets_wheelchair.q": "Μπορεί να τις χρησιμοποιήσει κάποιος με αμαξίδιο;",
      "q.toilets_wheelchair.limited": "Εν μέρει",
      "q.aed_indoor.title": "Απινιδωτής",
      "q.aed_indoor.q": "Αυτός ο απινιδωτής είναι μέσα σε κτίριο;",
      "q.aed_indoor.yes": "Ναι, μέσα",
      "q.aed_indoor.no": "Όχι, έξω",
      "q.fire_hydrant_type.title": "Πυροσβεστικός κρουνός",
      "q.fire_hydrant_type.q": "Τι κρουνός είναι αυτός;",
      "q.fire_hydrant_type.pillar": "Κολόνα πάνω από το έδαφος",
      "q.fire_hydrant_type.underground": "Υπόγειος (καπάκι στον δρόμο)",
      "q.fire_hydrant_type.wall": "Σε τοίχο",
      "q.postbox_times.title": "Ώρες αποκομιδής",
      "q.postbox_times.q": "Πότε αδειάζει αυτό το γραμματοκιβώτιο;",
      "q.building_type.title": "Είδος κτιρίου",
      "q.building_type.q": "Τι κτίριο είναι αυτό;",
      "q.building_type.house": "Μονοκατοικία",
      "q.building_type.apartments": "Πολυκατοικία",
      "q.building_type.commercial": "Γραφεία ή καταστήματα",
      "q.building_type.industrial": "Βιομηχανικό",
      "q.building_type.garage": "Γκαράζ",
      "q.building_type.shed": "Αποθήκη",
      "q.building_type.school": "Σχολείο",
      "q.building_type.church": "Εκκλησία",
      "q.building_type.ruins": "Ερείπιο",
      "q.sidewalk.title": "Πεζοδρόμια",
      "q.cycleway.title": "Ποδηλατολωρίδες",
      "q.path_sac_scale.title": "Δυσκολία πεζοπορίας",
      "q.path_sac_scale.q": "Πόσο δύσκολο είναι το περπάτημα: {name};",
      "q.path_sac_scale.hiking": "T1 · Εύκολο: καλό μονοπάτι, φτάνουν αθλητικά παπούτσια",
      "q.path_sac_scale.mountain_hiking": "T2 · Ορεινό μονοπάτι: ανώμαλο, σε σημεία απότομο",
      "q.path_sac_scale.demanding_mountain_hiking": "T3 · Απαιτητικό: πετρώδες, καμιά φορά με τα χέρια",
      "q.path_sac_scale.alpine_hiking": "T4 · Αλπικό: μονοπάτι όχι πάντα ορατό, εύκολη αναρρίχηση",
      "q.path_sac_scale.demanding_alpine_hiking": "T5 · Απαιτητικό αλπικό: αναρρίχηση, εκτεθειμένο",
      "q.path_sac_scale.difficult_alpine_hiking": "T6 · Δύσκολο αλπικό: μόνο για έμπειρους",
      "q.trail_visibility.title": "Ορατότητα μονοπατιού",
      "q.trail_visibility.q": "Πόσο καλά φαίνεται στο έδαφος: {name};",
      "q.trail_visibility.excellent": "Άριστα: καθαρό, σημαδεμένο παντού",
      "q.trail_visibility.good": "Καλά: καθαρό, με κάποια σημάδια",
      "q.trail_visibility.intermediate": "Μέτρια: πού και πού πρέπει να το ψάξεις",
      "q.trail_visibility.bad": "Κακά: συχνά δύσκολο να το βρεις",
      "q.trail_visibility.horrible": "Πολύ κακά: τις περισσότερες φορές δεν φαίνεται",
      "q.trail_visibility.no": "Δεν φαίνεται καθόλου",
      "q.track_type.title": "Επιφάνεια χωματόδρομου",
      "q.track_type.q": "Πόσο σταθερό είναι: {name};",
      "q.track_type.grade1": "Στέρεο: άσφαλτος, μπετόν ή πλάκες",
      "q.track_type.grade2": "Κυρίως στέρεο: χαλίκι ή πατημένο χώμα",
      "q.track_type.grade3": "Ανάμικτο: σκληρά και μαλακά κομμάτια",
      "q.track_type.grade4": "Κυρίως μαλακό: χώμα ή χορτάρι, λίγο χαλίκι",
      "q.track_type.grade5": "Μαλακό: μόνο χώμα, άμμος ή χορτάρι",
      "q.path_bicycle.title": "Ποδήλατα στο μονοπάτι",
      "q.path_bicycle.q": "Επιτρέπεται το ποδήλατο: {name};",
      "q.path_bicycle.designated": "Ναι, πινακίδα δείχνει ότι είναι για ποδήλατα",
      "q.path_bicycle.yes": "Ναι, επιτρέπεται",
      "q.path_bicycle.dismount": "Μόνο σπρώχνοντας το ποδήλατο",
      "q.path_bicycle.no": "Όχι, απαγορεύεται",
      "q.path_segregated.title": "Ποδήλατα και πεζοί",
      "q.path_segregated.q": "Έχουν χωριστές λωρίδες ποδήλατα και πεζοί: {name};",
      "q.path_segregated.yes": "Ναι, χωριστές λωρίδες",
      "q.path_segregated.no": "Όχι, κοινός δρόμος",
      "q.steps_ramp_bike.title": "Ράμπα ποδηλάτου στα σκαλιά",
      "q.steps_ramp_bike.q": "Έχουν αυτά τα σκαλιά αυλάκι ή ράμπα για να σπρώξεις ποδήλατο;",
      "q.water_drinkable.title": "Πόσιμο νερό",
      "q.water_drinkable.q": "Είναι το νερό εδώ σημειωμένο ως πόσιμο;",
      "q.exists_things.title": "Υπάρχει ακόμα; (εξοπλισμός δρόμου)",
      "q.exists_things.q": "Υπάρχει ακόμα: {name};",
      "q.exists_vending.title": "Υπάρχει ακόμα; (μηχανήματα, τηλέφωνα, ATM)",
      "q.exists_vending.q": "Υπάρχει ακόμα: {name};",
      "q.what.bench": "παγκάκι",
      "q.what.waste_basket": "κάδος απορριμμάτων",
      "q.what.post_box": "γραμματοκιβώτιο",
      "q.what.clock": "ρολόι",
      "q.what.drinking_water": "βρύση πόσιμου νερού",
      "q.what.bicycle_parking": "στάθμευση ποδηλάτων",
      "q.what.bbq": "ψησταριά",
      "q.what.recycling": "κάδος ανακύκλωσης",
      "q.what.picnic_table": "τραπέζι πικνίκ",
      "q.what.board": "πινακίδα πληροφοριών",
      "q.what.map": "χάρτης σε πινακίδα",
      "q.what.phone": "τηλέφωνο έκτακτης ανάγκης",
      "q.what.defibrillator": "απινιδωτής",
      "q.what.vending_machine": "αυτόματος πωλητής",
      "q.what.telephone": "τηλεφωνικός θάλαμος",
      "q.what.atm": "ATM",
      "q.water_drinkable.yes": "Ναι, πόσιμο νερό",
      "q.water_drinkable.no": "Όχι, δεν πίνεται",
      "q.shelter_type.title": "Είδος στεγάστρου",
      "q.shelter_type.q": "Τι είδους στέγαστρο είναι αυτό;",
      "q.shelter_type.picnic_shelter": "Σκεπή πάνω από τραπέζια πικνίκ",
      "q.shelter_type.weather_shelter": "Προστασία από τον καιρό (με τοίχους)",
      "q.shelter_type.lean_to": "Τρεις τοίχοι, ανοιχτό μπροστά",
      "q.shelter_type.basic_hut": "Απλό καταφύγιο με πόρτα",
      "q.shelter_type.sun_shelter": "Μόνο σκιά από τον ήλιο",
      "q.stop_lit.title": "Φωτισμός στάσης",
      "q.stop_lit.q": "Φωτίζεται αυτή η στάση τη νύχτα;",
      "q.stop_bin.title": "Κάδος στη στάση",
      "q.stop_bin.q": "Υπάρχει καλάθι απορριμμάτων σε αυτή τη στάση;",
      "q.stop_wheelchair.title": "Στάση για αμαξίδιο",
      "q.stop_wheelchair.q": "Μπορεί κανείς να φτάσει και να επιβιβαστεί εδώ με αμαξίδιο (χωρίς σκαλί, με χώρο);",
      "q.stop_wheelchair.yes": "Ναι",
      "q.stop_wheelchair.limited": "Εν μέρει, με λίγη βοήθεια",
      "q.stop_wheelchair.no": "Όχι",
      "q.stop_route_ref.title": "Γραμμές της στάσης",
      "q.stop_route_ref.q": "Ποιες γραμμές σταματούν εδώ, όπως γράφει η πινακίδα; Χώρισέ τες με ;",
      "q.stop_departures.title": "Πίνακας αναχωρήσεων",
      "q.stop_departures.q": "Υπάρχει πίνακας αναχωρήσεων εδώ;",
      "q.stop_departures.realtime": "Ναι, οθόνη με ζωντανές αφίξεις",
      "q.stop_departures.timetable": "Μόνο τυπωμένο πρόγραμμα",
      "q.stop_departures.no": "Όχι",
      "q.subway_entrance_wheelchair.title": "Είσοδος σταθμού χωρίς σκαλιά",
      "q.subway_entrance_wheelchair.q": "Μπαίνει κανείς στον σταθμό από εδώ χωρίς σκαλιά (ανελκυστήρας ή ράμπα);",
      "q.subway_entrance_wheelchair.yes": "Ναι",
      "q.subway_entrance_wheelchair.limited": "Εν μέρει (κυλιόμενες ή λίγα σκαλιά)",
      "q.subway_entrance_wheelchair.no": "Όχι, μόνο σκάλες",
      "q.elevator_wheelchair.title": "Ανελκυστήρας για αμαξίδιο",
      "q.elevator_wheelchair.q": "Χωράει αμαξίδιο σε αυτόν τον ανελκυστήρα;",
      "q.kerb_height.title": "Ύψος κράσπεδου",
      "q.kerb_height.q": "Πόσο ψηλό είναι το κράσπεδο εδώ;",
      "q.kerb_height.raised": "Ψηλό: ένα σκαλί",
      "q.kerb_height.lowered": "Χαμηλωμένο: μικρή άκρη",
      "q.kerb_height.flush": "Στο ίδιο επίπεδο: καμία άκρη",
      "q.kerb_height.no": "Χωρίς κράσπεδο",
      "q.crossing_island.title": "Νησίδα στη διάβαση",
      "q.crossing_island.q": "Υπάρχει νησίδα στη μέση αυτής της διάβασης για να περιμένεις;",
      "q.crossing_sound.title": "Ήχος στο φανάρι",
      "q.crossing_sound.q": "Βγάζει ήχος αυτό το φανάρι για τυφλούς;",
      "q.crossing_button.title": "Κουμπί στο φανάρι",
      "q.crossing_button.q": "Πατάς κουμπί για να ανάψει πράσινο εδώ;",
      "q.platform_shelter.title": "Στέγαστρο στην αποβάθρα",
      "q.platform_shelter.q": "Έχει στέγαστρο αυτή η αποβάθρα;",
      "q.taxi_capacity.title": "Μέγεθος πιάτσας ταξί",
      "q.taxi_capacity.q": "Πόσα ταξί χωράνε σε αυτή την πιάτσα;",
      "q.level_crossing_light.title": "Φανάρια στην ισόπεδη διάβαση",
      "q.level_crossing_light.q": "Έχει φανάρια που αναβοσβήνουν αυτή η διάβαση τρένου;",
      "q.entrance_wheelchair.title": "Είσοδος χωρίς σκαλιά",
      "q.entrance_wheelchair.q": "Περνά κανείς από αυτή την είσοδο με αμαξίδιο;",
      "q.entrance_wheelchair.yes": "Ναι, ίσιο ή με ράμπα",
      "q.entrance_wheelchair.limited": "Ένα μικρό σκαλί",
      "q.entrance_wheelchair.no": "Όχι, σκαλιά",
      "q.entrance_automatic.title": "Αυτόματη πόρτα",
      "q.entrance_automatic.q": "Ανοίγει μόνη της αυτή η πόρτα;",
      "q.entrance_automatic.yes": "Ναι",
      "q.entrance_automatic.button": "Με κουμπί",
      "q.entrance_automatic.no": "Όχι",
      "q.cuisine.title": "Είδος φαγητού",
      "q.cuisine.q": "Τι φαγητό σερβίρει κυρίως το {name};",
      "q.cuisine.greek": "Ελληνικό",
      "q.cuisine.souvlaki": "Σουβλάκι, γύρος",
      "q.cuisine.pizza": "Πίτσα",
      "q.cuisine.italian": "Ιταλικό",
      "q.cuisine.burger": "Μπέργκερ",
      "q.cuisine.seafood": "Ψάρι και θαλασσινά",
      "q.cuisine.asian": "Ασιατικό",
      "q.cuisine.sandwich": "Σάντουιτς",
      "q.cuisine.coffee_shop": "Καφές και σνακ",
      "q.outdoor_seating.title": "Τραπέζια έξω",
      "q.outdoor_seating.q": "Έχει τραπέζια έξω το {name};",
      "q.takeaway.title": "Για πακέτο",
      "q.takeaway.q": "Παίρνεις φαγητό για το σπίτι από το {name};",
      "q.takeaway.yes": "Ναι",
      "q.takeaway.only": "Μόνο για πακέτο",
      "q.takeaway.no": "Όχι",
      "q.delivery.title": "Διανομή",
      "q.delivery.q": "Κάνει διανομή το {name} (δική του, όπως γράφει);",
      "q.air_conditioning.title": "Κλιματισμός",
      "q.air_conditioning.q": "Έχει κλιματισμό το {name};",
      "q.place_toilets.title": "Τουαλέτα για πελάτες",
      "q.place_toilets.q": "Έχει τουαλέτα για τους πελάτες το {name};",
      "q.reservation.title": "Κράτηση τραπεζιού",
      "q.reservation.q": "Κλείνεις τραπέζι στο {name};",
      "q.reservation.yes": "Μπορείς",
      "q.reservation.recommended": "Καλύτερα να κλείσεις",
      "q.reservation.required": "Μόνο με κράτηση",
      "q.reservation.no": "Δεν κλείνονται τραπέζια",
      "q.dog.title": "Σκύλοι",
      "q.dog.q": "Επιτρέπονται σκύλοι στο {name};",
      "q.dog.yes": "Ναι",
      "q.dog.leashed": "Με λουρί",
      "q.dog.no": "Όχι",
      "q.self_checkout.title": "Ταμεία αυτοεξυπηρέτησης",
      "q.self_checkout.q": "Έχει ταμεία αυτοεξυπηρέτησης το {name};",
      "q.self_checkout.yes": "Ναι",
      "q.self_checkout.only": "Μόνο αυτοεξυπηρέτηση",
      "q.self_checkout.no": "Όχι",
      "q.pharmacy_dispensing.title": "Συνταγές",
      "q.pharmacy_dispensing.q": "Εκτελεί συνταγές αυτό το φαρμακείο;",
      "q.carwash_self.title": "Πλυντήριο αυτοεξυπηρέτησης",
      "q.carwash_self.q": "Πλένεις μόνος σου το αυτοκίνητο εδώ;",
      "q.changing_table.title": "Αλλαξιέρα",
      "q.changing_table.q": "Υπάρχει αλλαξιέρα σε αυτές τις τουαλέτες;",
      "q.water_bottle.title": "Γέμισμα μπουκαλιού",
      "q.water_bottle.q": "Γεμίζει εύκολα μπουκάλι εδώ;",
      "q.water_seasonal.title": "Νερό όλο τον χρόνο",
      "q.water_seasonal.q": "Τρέχει νερό εδώ όλο τον χρόνο;",
      "q.water_seasonal.no": "Ναι, όλο τον χρόνο",
      "q.water_seasonal.yes": "Μόνο κάποιες εποχές",
      "q.charging_capacity.title": "Θέσεις φόρτισης",
      "q.charging_capacity.q": "Πόσα αυτοκίνητα φορτίζουν εδώ ταυτόχρονα;",
      "q.charging_fee.title": "Κόστος φόρτισης",
      "q.charging_fee.q": "Πληρώνεις για να φορτίσεις εδώ;",
      "q.bench_covered.title": "Σκεπαστό παγκάκι",
      "q.bench_covered.q": "Είναι κάτω από σκέπαστρο αυτό το παγκάκι;",
      "q.bench_seats.title": "Θέσεις στο παγκάκι",
      "q.bench_seats.q": "Πόσοι κάθονται σε αυτό το παγκάκι;",
      "q.picnic_covered.title": "Σκεπαστό τραπέζι πικνίκ",
      "q.picnic_covered.q": "Είναι κάτω από σκέπαστρο αυτό το τραπέζι;",
      "q.vending_type.title": "Μηχάνημα αυτόματης πώλησης",
      "q.vending_type.q": "Τι πουλάει αυτό το μηχάνημα;",
      "q.vending_type.drinks": "Ποτά και αναψυκτικά",
      "q.vending_type.sweets": "Σνακ και γλυκά",
      "q.vending_type.coffee": "Καφές",
      "q.vending_type.public_transport_tickets": "Εισιτήρια συγκοινωνίας",
      "q.vending_type.parking_tickets": "Εισιτήρια στάθμευσης",
      "q.vending_type.cigarettes": "Τσιγάρα",
      "q.vending_type.excrement_bags": "Σακουλάκια για σκύλους",
      "q.vending_type.water": "Νερό",
      "q.camp_fee.title": "Τέλος κάμπινγκ",
      "q.camp_fee.q": "Πληρώνεις για να κατασκηνώσεις εδώ;",
      "q.guidepost_routes.title": "Πινακίδα για",
      "q.guidepost_routes.q": "Για ποιους είναι αυτή η πινακίδα;",
      "q.guidepost_routes.hiking": "Πεζοπόρους",
      "q.guidepost_routes.bicycle": "Ποδηλάτες",
      "q.guidepost_routes.mtb": "Ορεινά ποδήλατα",
      "q.path_smoothness.title": "Πόσο ομαλό",
      "q.path_smoothness.q": "Πόσο ομαλό είναι το {name} για ρόδες (ποδήλατο, καρότσι, αμαξίδιο);",
      "q.path_smoothness.excellent": "Σαν καινούριο, πολύ ομαλό",
      "q.path_smoothness.good": "Ομαλό, μικρές ρωγμές",
      "q.path_smoothness.intermediate": "Με ανωμαλίες, εντάξει για ποδήλατο πόλης",
      "q.path_smoothness.bad": "Τραχύ, δύσκολο για καρότσι",
      "q.path_smoothness.very_bad": "Πολύ τραχύ, μόνο γερές ρόδες",
      "q.path_smoothness.horrible": "Μόνο με τα πόδια",
      "q.parking_capacity.title": "Θέσεις στάθμευσης",
      "q.parking_capacity.q": "Πόσα αυτοκίνητα χωράνε περίπου εδώ;",
      "q.parking_disabled.title": "Θέσεις ΑμεΑ",
      "q.parking_disabled.q": "Πόσες θέσεις είναι για ΑμεΑ; (0 αν καμία)",
      "q.parking_lit.title": "Φωτισμός πάρκινγκ",
      "q.parking_lit.q": "Φωτίζεται αυτό το πάρκινγκ τη νύχτα;",
      "q.bike_parking_type.title": "Είδος στάθμευσης ποδηλάτων",
      "q.bike_parking_type.q": "Τι είδους θέση για ποδήλατα είναι αυτή;",
      "q.bike_parking_type.stands": "Κρίκοι για να δέσεις τον σκελετό",
      "q.bike_parking_type.wall_loops": "Μόνο θήκες για τη ρόδα",
      "q.bike_parking_type.shed": "Υπόστεγο ή κλουβί",
      "q.bike_parking_type.lockers": "Θυρίδες",
      "q.bike_parking_type.building": "Μέσα σε κτίριο",
      "q.pitch_sport.title": "Άθλημα στο γήπεδο",
      "q.pitch_sport.q": "Τι παίζεται σε αυτό το γήπεδο;",
      "q.pitch_sport.soccer": "Ποδόσφαιρο",
      "q.pitch_sport.basketball": "Μπάσκετ",
      "q.pitch_sport.tennis": "Τένις",
      "q.pitch_sport.volleyball": "Βόλεϊ",
      "q.pitch_sport.beachvolleyball": "Μπιτς βόλεϊ",
      "q.pitch_sport.padel": "Πάντελ",
      "q.pitch_sport.multi": "Πολλά αθλήματα",
      "q.pitch_surface.title": "Επιφάνεια γηπέδου",
      "q.pitch_surface.q": "Τι επιφάνεια έχει αυτό το γήπεδο;",
      "q.pitch_surface.grass": "Χόρτο",
      "q.pitch_surface.artificial_turf": "Συνθετικός χλοοτάπητας",
      "q.pitch_surface.asphalt": "Άσφαλτος",
      "q.pitch_surface.concrete": "Τσιμέντο",
      "q.pitch_surface.clay": "Χώμα (κόκκινο)",
      "q.pitch_surface.sand": "Άμμος",
      "q.pitch_surface.tartan": "Ταρτάν",
      "q.atm_cash_in.title": "Κατάθεση στο ΑΤΜ",
      "q.atm_cash_in.q": "Κάνεις κατάθεση μετρητών σε αυτό το ΑΤΜ;",
      "q.cat.places": "Μαγαζιά και καφέ",
      "q.cat.streets": "Δρόμοι και μονοπάτια",
      "q.cat.transit": "Στάσεις και διαβάσεις",
      "q.cat.parking": "Στάθμευση",
      "q.cat.buildings": "Κτίρια και διευθύνσεις",
      "q.cat.things": "Αστικός εξοπλισμός"
    }
  };
  if (typeof window !== "undefined" && window.orosI18n) window.orosI18n.table(STR, "maps", window.orosI18n.lang());
  // { en, el, <pack language>… } of one key (English where a language lacks it)
  function L(k) {
    var r = {};
    Object.keys(STR).forEach(function (c) { var v = STR[c] && STR[c][k]; r[c] = v !== undefined ? v : STR.en[k]; });
    return r;
  }
  function fill(x, k) { var r = L(k); Object.keys(r).forEach(function (c) { x[c] = r[c]; }); return x; }
  function optKey(q, v) { var k = "q." + q.id + "." + v; return STR.en[k] !== undefined ? k : "q." + v; }
  QUESTS.concat(OVERLAY_ONLY).forEach(function (q) {
    q.title = L("q." + q.id + ".title");
    if (STR.en["q." + q.id + ".q"] !== undefined) q.q = L("q." + q.id + ".q");
    (q.options || []).forEach(function (op) { fill(op, optKey(q, op.v)); });
    if (q.none) fill(q.none, "q." + q.id + ".none");
  });
  var BY_ID = {};
  QUESTS.forEach(function (q) { BY_ID[q.id] = q; if (!q.cat) q.cat = OLD_CAT[q.id]; });
  OVERLAY_ONLY.forEach(function (q) { BY_ID[q.id] = q; });

  // ---------- dates ----------
  function today(ms) {
    var d = new Date(isNum(ms) ? ms : Date.now());
    var m = d.getUTCMonth() + 1, day = d.getUTCDate();
    return d.getUTCFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day;
  }
  function parseDay(s) {
    if (typeof s !== "string") return 0;
    var m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(s.trim());
    if (!m) return 0;
    var t = Date.UTC(+m[1], +m[2] - 1, m[3] ? +m[3] : 1);
    return isFinite(t) ? t : 0;
  }
  // When the key was last confirmed: check_date:<key>, check_date, else the element's last edit.
  function lastCheck(el, key) {
    var t = el.tags || {};
    return parseDay(t["check_date:" + key]) || parseDay(t.check_date) || parseDay(t["survey:date"]) || (isNum(el.ts) ? el.ts : 0);
  }

  // Quest state for one element: null (not asked), "new" or "recheck".
  function state(q, el, now) {
    var t = el.tags || {};
    if (!q.applies(t, el)) return null;
    if (q.kind === "multi") return "new";
    if (q.kind === "exists") {
      var seen = lastCheck(el, "");
      return seen && (isNum(now) ? now : Date.now()) - seen > q.recheck * YEAR ? "recheck" : null;
    }
    var has = (t[q.key] !== undefined && t[q.key] !== q.blank) || (q.none && Object.keys(q.none.set).some(function (k) { return t[k] !== undefined; }));
    if (!has) return "new";
    if (!q.recheck) return null;
    var last = lastCheck(el, q.key);
    if (!last) return null;
    return (isNum(now) ? now : Date.now()) - last > q.recheck * YEAR ? "recheck" : null;
  }
  // Open quests for a list of elements: [{ q, el, mode }], in the user's
  // order, without hidden ones. off: quest ids turned off.
  function openQuests(els, opts) {
    opts = opts || {};
    var off = {}, hide = opts.hide || {}, now = opts.now, out = [];
    (opts.off || []).forEach(function (id) { off[id] = 1; });
    (els || []).forEach(function (el) {
      QUESTS.forEach(function (q) {
        if (off[q.id] || hide[el.t + el.id + ":" + q.id]) return;
        var s = state(q, el, now);
        if (s) out.push({ q: q, el: el, mode: s });
      });
    });
    return out;
  }

  // ---------- answers → tags ----------
  // value: option v (choice), [v…] (multi), string (hours / text), number,
  // or "same" (re-survey: still the same). → { set, was } or null.
  var HOURS_RE = /^[A-Za-z0-9 :;,\-+\/\[\]"().]{1,255}$/;
  function answerSet(q, el, value, now) {
    var t = el.tags || {}, set = {};
    var mode = state(q, el, now) || "new";
    if (value === "same") {
      if (mode !== "recheck") return null;
    } else if (q.kind === "choice") {
      var opt = (q.options || []).filter(function (x) { return x.v === value; })[0];
      if (!opt) return null;
      Object.keys(opt.set).forEach(function (k) { set[k] = opt.set[k]; });
    } else if (q.kind === "multi") {
      if (!Array.isArray(value) || !value.length) return null;
      var ok = 0;
      (q.options || []).forEach(function (x) { if (value.indexOf(x.v) >= 0) { Object.keys(x.set).forEach(function (k) { set[k] = x.set[k]; }); ok++; } });
      if (!ok) return null;
    } else if (q.kind === "hours") {
      if (value === "24/7") set[q.key] = "24/7";
      else if (value === "unsigned") set[q.key + ":signed"] = "no";
      else {
        var s = P.cleanVal(String(value || ""), LIM.text);
        if (!HOURS_RE.test(s)) return null;
        set[q.key] = s;
      }
    } else if (q.kind === "number") {
      var n = typeof value === "number" ? value : parseInt(String(value || "").trim(), 10);
      if (!isNum(n) || Math.floor(n) !== n || n < q.min || n > q.max || !/^\s*\d+\s*$/.test(String(value))) return null;
      set[q.key] = String(n);
    } else if (q.kind === "text") {
      if (value === "none" && q.none) Object.keys(q.none.set).forEach(function (k) { set[k] = q.none.set[k]; });
      else {
        var v = P.cleanVal(String(value || ""), q.maxLen || 40);
        if (!v || !/^[0-9A-Za-z\u0370-\u03FF\u1F00-\u1FFF/\-\s,;]+$/.test(v) || !/\d/.test(v)) return null;
        set[q.key] = v;
      }
    } else if (q.kind === "name") {
      if (value === "none" && q.none) Object.keys(q.none.set).forEach(function (k) { set[k] = q.none.set[k]; });
      else {
        var nm = P.cleanVal(String(value || ""), q.maxLen || 80);
        // letters (any script) are required; no tag syntax or links
        if (!nm || !/\p{L}/u.test(nm) || /[<>{}=|\\]|https?:/i.test(nm)) return null;
        set[q.key] = nm;
      }
    } else return null;
    if (mode === "recheck" && q.key) set["check_date:" + q.key] = today(now);
    else if (mode === "recheck" && q.kind === "exists") set.check_date = today(now);
    var was = {};
    Object.keys(set).forEach(function (k) {
      var cur = t[k] === undefined ? "" : t[k];
      if (cur === set[k] && k.indexOf("check_date") !== 0) delete set[k]; else was[k] = cur;
    });
    if (!Object.keys(set).length) return null;
    return { set: set, was: was };
  }

  // ---------- Overpass ----------
  // max: elements asked for (default LIM.els; an offline area asks AREA_MAX
  // with a longer timeout).
  function overpassQuery(s, w, n, e, off, max) {
    var b = [s, w, n, e].map(function (v) { return (+v).toFixed(6); }).join(",");
    var big = isNum(max) && max > LIM.els;
    var seen = {}, offs = {}, q = "[out:json][timeout:" + (big ? 90 : 25) + "];(";
    (off || []).forEach(function (id) { offs[id] = 1; });
    QUESTS.forEach(function (qq) {
      if (offs[qq.id]) return;
      qq.sel.forEach(function (sel) { if (!seen[sel]) { seen[sel] = 1; q += sel + "(" + b + ");"; } });
    });
    return q + ");out meta center qt " + (big ? Math.min(max, AREA_MAX) : LIM.els) + ";";
  }
  function parseOverpass(json, max) {
    var out = [];
    var els = json && Array.isArray(json.elements) ? json.elements : [];
    els.forEach(function (x) {
      if (!x || ["node", "way", "relation"].indexOf(x.type) < 0) return;
      if (!isNum(x.id) || x.id <= 0 || Math.floor(x.id) !== x.id) return;
      var lat = x.type === "node" ? x.lat : x.center && x.center.lat;
      var lon = x.type === "node" ? x.lon : x.center && x.center.lon;
      if (!okLat(lat) || !okLon(lon)) return;
      var ts = typeof x.timestamp === "string" ? Date.parse(x.timestamp) : NaN;
      out.push({ t: x.type.charAt(0), id: x.id, lat: lat, lon: lon, tags: P.cleanTags(x.tags || {}), ts: isFinite(ts) ? ts : 0 });
    });
    return out.slice(0, isNum(max) && max > LIM.els ? Math.min(max, AREA_MAX) : LIM.els);
  }

  // ---------- offline areas (maps wave E6) ----------
  // Quests of an area kept on this device (OPFS "maps-quests/<id>.json"),
  // used when there is no internet. Device-local, never synced.
  var AREA_MAX = 20000, AREA_KEEP = 5;
  // A square of `km` (0.5–3) around a point → [s, w, n, e]
  function areaBox(lat, lon, km) {
    km = Math.max(0.5, Math.min(3, isNum(km) ? km : 1.5));
    var dLat = km / 2 / 111.32, dLon = km / 2 / (111.32 * Math.max(0.1, Math.cos(lat * Math.PI / 180)));
    return [lat - dLat, lon - dLon, lat + dLat, lon + dLon].map(function (v) { return Math.round(v * 1e6) / 1e6; });
  }
  function areaHas(a, lat, lon) {
    return !!(a && a.bbox && lat >= a.bbox[0] && lat <= a.bbox[2] && lon >= a.bbox[1] && lon <= a.bbox[3]);
  }
  function normArea(j) {
    if (!j || j.v !== 1 || typeof j.id !== "string" || !/^[a-z0-9]{4,40}$/.test(j.id)) return null;
    var b = j.bbox;
    if (!Array.isArray(b) || b.length !== 4 || !okLat(b[0]) || !okLat(b[2]) || !okLon(b[1]) || !okLon(b[3]) || b[0] >= b[2] || b[1] >= b[3]) return null;
    var els = [];
    (Array.isArray(j.els) ? j.els : []).forEach(function (x) {
      if (!x || ["n", "w", "r"].indexOf(x.t) < 0 || !isNum(x.id) || x.id <= 0 || Math.floor(x.id) !== x.id) return;
      if (!okLat(x.lat) || !okLon(x.lon) || !x.tags || typeof x.tags !== "object") return;
      els.push({ t: x.t, id: x.id, lat: x.lat, lon: x.lon, tags: P.cleanTags(x.tags), ts: isNum(x.ts) ? x.ts : 0 });
    });
    return { v: 1, id: j.id, bbox: b.slice(), at: isNum(j.at) ? j.at : 0, els: els.slice(0, AREA_MAX) };
  }

  // ---------- slice "mapsquests" ----------
  function normAnswer(a) {
    if (!a || typeof a !== "object") return null;
    if (typeof a.id !== "string" || !ID_RE.test(a.id) || !okM(a.m)) return null;
    if (typeof a.dev !== "string" || !DEV_RE.test(a.dev) || !BY_ID[a.q]) return null;
    if (["n", "w", "r"].indexOf(a.t) < 0 || !isNum(a.oid) || a.oid <= 0 || Math.floor(a.oid) !== a.oid) return null;
    if (!okLat(a.lat) || !okLon(a.lon)) return null;
    var o = { id: a.id, m: a.m, dev: a.dev, srv: a.srv === "dev" ? "dev" : "live", q: a.q, t: a.t, oid: a.oid,
      lat: Math.round(a.lat * 1e7) / 1e7, lon: Math.round(a.lon * 1e7) / 1e7 };
    var set = {}, was = {}, n = 0;
    Object.keys(a.set && typeof a.set === "object" ? a.set : {}).sort().forEach(function (k) {
      var ck = P.cleanKey(k);
      if (!ck || ck !== k || n >= 20 || typeof a.set[k] !== "string") return;
      var v = P.cleanVal(a.set[k]);
      if (!v) return;
      set[k] = v; n++;
      was[k] = a.was && typeof a.was[k] === "string" ? P.cleanVal(a.was[k]) : "";
    });
    if (!n) return null;
    o.set = set; o.was = was;
    o.name = P.cleanVal(a.name, LIM.name);
    var err = P.cleanVal(a.err, LIM.err);
    if (err) o.err = err;
    return o;
  }
  function normalize(data) {
    var out = { ver: 1, answers: {}, tombs: {}, hide: {}, set: { m: 0, off: [] }, done: {} };
    if (!data || typeof data !== "object") return out;
    var t = data.tombs && typeof data.tombs === "object" ? data.tombs : {};
    var tombs = {};
    Object.keys(t).forEach(function (id) { if (ID_RE.test(id) && okM(t[id])) tombs[id] = t[id]; });
    capKeep(tombs, LIM.tombs).forEach(function (id) { out.tombs[id] = tombs[id]; });
    var src = data.answers && typeof data.answers === "object" ? data.answers : {}, ok = {};
    Object.keys(src).forEach(function (k) {
      var a = normAnswer(src[k]);
      if (!a || a.id !== k) return;
      if (out.tombs[k] !== undefined && out.tombs[k] >= a.m) return;
      ok[k] = a;
    });
    Object.keys(ok).sort(function (a, b) { return ok[b].m - ok[a].m || (a < b ? -1 : 1); })
      .slice(0, LIM.answers).sort().forEach(function (id) { out.answers[id] = ok[id]; });
    var h = data.hide && typeof data.hide === "object" ? data.hide : {}, hide = {};
    Object.keys(h).forEach(function (k) { if (HIDE_RE.test(k) && BY_ID[k.split(":")[1]] && okM(h[k])) hide[k] = h[k]; });
    capKeep(hide, LIM.hide).forEach(function (k) { out.hide[k] = hide[k]; });
    var s = data.set && typeof data.set === "object" ? data.set : {};
    if (okM(s.m)) {
      out.set.m = s.m;
      out.set.off = (Array.isArray(s.off) ? s.off : []).filter(function (id, i, a) { return BY_ID[id] && a.indexOf(id) === i; }).sort();
    }
    var d = data.done && typeof data.done === "object" ? data.done : {};
    Object.keys(d).filter(function (dev) { return DEV_RE.test(dev) && d[dev] && typeof d[dev] === "object"; }).sort().slice(0, LIM.devs).forEach(function (dev) {
      var days = {};
      Object.keys(d[dev]).filter(function (k) { return DAY_RE.test(k) && okM(d[dev][k]) && d[dev][k] > 0 && d[dev][k] <= 100000; })
        .sort().reverse().slice(0, LIM.days).sort().forEach(function (k) { days[k] = d[dev][k]; });
      if (Object.keys(days).length) out.done[dev] = days;
    });
    return out;
  }
  // newest `max` keys of a { key: ts } map, sorted
  function capKeep(map, max) {
    var ks = Object.keys(map);
    if (ks.length > max) ks = ks.sort(function (a, b) { return map[b] - map[a] || (a < b ? -1 : 1); }).slice(0, max);
    return ks.sort();
  }
  function newer(a, b) {
    if (!a) return b;
    if (!b) return a;
    if (a.m !== b.m) return a.m > b.m ? a : b;
    return canon(a) >= canon(b) ? a : b;
  }
  function merge(A, B) {
    var a = normalize(A), b = normalize(B);
    var out = { answers: {}, tombs: {}, hide: {}, set: null, done: {} };
    [a, b].forEach(function (x) {
      Object.keys(x.tombs).forEach(function (id) { out.tombs[id] = Math.max(out.tombs[id] || 0, x.tombs[id]); });
      Object.keys(x.answers).forEach(function (id) { out.answers[id] = newer(out.answers[id], x.answers[id]); });
      Object.keys(x.hide).forEach(function (k) { out.hide[k] = Math.max(out.hide[k] || 0, x.hide[k]); });
      Object.keys(x.done).forEach(function (dev) {
        var dd = out.done[dev] || (out.done[dev] = {});
        Object.keys(x.done[dev]).forEach(function (day) { dd[day] = Math.max(dd[day] || 0, x.done[dev][day]); });
      });
    });
    out.set = newer(a.set, b.set);
    return normalize(out);
  }

  // Totals of the done counters: { total, today, streak (days in a row up to today or yesterday) }
  function doneStats(data, now) {
    var d = normalize(data).done, per = {}, total = 0;
    Object.keys(d).forEach(function (dev) { Object.keys(d[dev]).forEach(function (day) { per[day] = (per[day] || 0) + d[dev][day]; total += d[dev][day]; }); });
    var t0 = isNum(now) ? now : Date.now(), td = today(t0), streak = 0;
    var cur = per[td] ? t0 : t0 - 86400000;
    while (per[today(cur)]) { streak++; cur -= 86400000; }
    return { total: total, today: per[td] || 0, streak: streak };
  }

  // ---------- maps wave 8: achievements, team, slice "mapsqstats" ----------
  var CATS = [
    { id: "places", icon: "🏪",
      links: ["https://wiki.openstreetmap.org/wiki/Key:opening_hours", "https://wiki.openstreetmap.org/wiki/Key:diet", "https://wiki.openstreetmap.org/wiki/Key:payment"] },
    { id: "streets", icon: "🛣️",
      links: ["https://wiki.openstreetmap.org/wiki/Key:surface", "https://wiki.openstreetmap.org/wiki/Key:maxspeed", "https://wiki.openstreetmap.org/wiki/Key:lit"] },
    { id: "transit", icon: "🚏",
      links: ["https://wiki.openstreetmap.org/wiki/Public_transport", "https://wiki.openstreetmap.org/wiki/Key:tactile_paving", "https://transitous.org/"] },
    { id: "parking", icon: "🅿️",
      links: ["https://wiki.openstreetmap.org/wiki/Tag:amenity%3Dparking", "https://wiki.openstreetmap.org/wiki/Tag:amenity%3Dbicycle_parking"] },
    { id: "buildings", icon: "🏢",
      links: ["https://wiki.openstreetmap.org/wiki/Addresses", "https://wiki.openstreetmap.org/wiki/Key:building"] },
    { id: "things", icon: "🪑",
      links: ["https://wiki.openstreetmap.org/wiki/Street_furniture", "https://openaedmap.org/"] }
  ];
  var CAT_BY = {};
  CATS.forEach(function (c) { fill(c, "q.cat." + c.id); CAT_BY[c.id] = c; });
  var LEVELS = [1, 10, 30, 100, 300, 1000];
  var SLIM = { devs: 20 };
  function normStats(d) {
    var out = { ver: 1, cnt: {}, team: { m: 0, size: 1, idx: 0 } };
    if (!d || typeof d !== "object") return out;
    var c = d.cnt && typeof d.cnt === "object" ? d.cnt : {};
    Object.keys(c).filter(function (dev) { return DEV_RE.test(dev) && c[dev] && typeof c[dev] === "object"; }).sort().slice(0, SLIM.devs).forEach(function (dev) {
      var per = {};
      Object.keys(c[dev]).sort().forEach(function (qid) {
        // unknown quest ids are kept (a newer version may have them)
        if (/^[a-z_]{2,40}$/.test(qid) && okM(c[dev][qid]) && c[dev][qid] > 0 && c[dev][qid] <= 1000000) per[qid] = c[dev][qid];
      });
      if (Object.keys(per).length) out.cnt[dev] = per;
    });
    var tm = d.team && typeof d.team === "object" ? d.team : {};
    if (okM(tm.m) && isNum(tm.size) && Math.floor(tm.size) === tm.size && tm.size >= 1 && tm.size <= 12 &&
        isNum(tm.idx) && Math.floor(tm.idx) === tm.idx && tm.idx >= 0 && tm.idx < tm.size) {
      out.team = { m: tm.m, size: tm.size, idx: tm.idx };
    }
    return out;
  }
  function mergeStats(A, B) {
    var a = normStats(A), b = normStats(B), out = { cnt: {}, team: newer(a.team, b.team) };
    [a, b].forEach(function (x) {
      Object.keys(x.cnt).forEach(function (dev) {
        var dd = out.cnt[dev] || (out.cnt[dev] = {});
        Object.keys(x.cnt[dev]).forEach(function (q) { dd[q] = Math.max(dd[q] || 0, x.cnt[dev][q]); });
      });
    });
    return normStats(out);
  }
  // Add n uploads of quest qid by device dev (returns a new object).
  function addCount(stats, dev, qid, n) {
    var s = normStats(stats);
    if (!DEV_RE.test(dev) || !/^[a-z_]{2,40}$/.test(qid) || !(n > 0)) return s;
    var d = s.cnt[dev] || (s.cnt[dev] = {});
    d[qid] = (d[qid] || 0) + Math.floor(n);
    return normStats(s);
  }
  // Achievements: per category, answers summed over devices → level.
  //   [{ id, icon, en, el, n, level (0…6), next (answers to the next level, 0 at max), links[] (unlocked) }]
  function achievements(stats) {
    var s = normStats(stats), per = {};
    Object.keys(s.cnt).forEach(function (dev) {
      Object.keys(s.cnt[dev]).forEach(function (qid) {
        var q = BY_ID[qid];
        if (q && q.cat) per[q.cat] = (per[q.cat] || 0) + s.cnt[dev][qid];
      });
    });
    return CATS.map(function (c) {
      var n = per[c.id] || 0, lv = 0;
      while (lv < LEVELS.length && n >= LEVELS[lv]) lv++;
      return fill({ id: c.id, icon: c.icon, n: n, level: lv,
        next: lv < LEVELS.length ? LEVELS[lv] - n : 0, links: c.links.slice(0, Math.min(c.links.length, Math.ceil(lv / 2))) }, "q.cat." + c.id);
    });
  }
  // Levels gained between two stats (for the "new badge" message).
  function levelUps(before, after) {
    var a = achievements(before), b = achievements(after);
    return b.filter(function (x, i) { return x.level > a[i].level; });
  }
  // Team mapping: the element goes to one member, the same on every
  // phone (FNV-1a of "n123"), so a team of `size` never answers twice.
  function teamOf(key, size) {
    var h = 0x811c9dc5;
    for (var i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h % size;
  }
  function teamKeeps(el, team) {
    if (!team || !(team.size > 1)) return true;
    return teamOf(el.t + el.id, team.size) === team.idx;
  }

  function text(q, field, lang) {
    var x = q[field];
    return (x && (x[lang] || x.en)) || "";
  }
  // What a "Still there?" thing is, for the question when it has no name (wave E6).
  function what(el, lang) {
    var t = (el && el.tags) || {};
    var k = t.emergency === "phone" ? "phone" : t.emergency === "defibrillator" ? "defibrillator" :
      t.tourism === "information" ? t.information : t.leisure === "picnic_table" ? "picnic_table" : t.amenity;
    var x = STR.en["q.what." + k] !== undefined ? L("q.what." + k) : null;
    return x ? (x[lang] || x.en) : "";
  }
  function optText(opt, lang) { return (opt && (opt[lang] || opt.en)) || ""; }

  var api = {
    VER: VER, LIM: LIM, QUESTS: QUESTS, PROFILES: PROFILES, gtfsGaps: gtfsGaps, profileIds: profileIds, profileOff: profileOff, profileOf: profileOf, OVERLAY_ONLY: OVERLAY_ONLY, BY_ID: BY_ID, ID_RE: ID_RE,
    today: today, parseDay: parseDay, lastCheck: lastCheck, state: state, openQuests: openQuests,
    answerSet: answerSet, overpassQuery: overpassQuery, parseOverpass: parseOverpass,
    AREA_MAX: AREA_MAX, AREA_KEEP: AREA_KEEP, areaBox: areaBox, areaHas: areaHas, normArea: normArea,
    normAnswer: normAnswer, normalize: normalize, merge: merge, doneStats: doneStats,
    text: text, optText: optText, what: what, canon: canon,
    CATS: CATS, CAT_BY: CAT_BY, LEVELS: LEVELS, normStats: normStats, mergeStats: mergeStats, addCount: addCount,
    achievements: achievements, levelUps: levelUps, teamOf: teamOf, teamKeeps: teamKeeps
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OrosMapsQuests = api;
})(typeof window !== "undefined" ? window : this);
