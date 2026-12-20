/* =========================================================
   DAM TOUR 2.0 – UNIFIED AI + INTERACTIVE CARD STUDIO (PART 1)
   Updated: Telescopic Slabs, User-Controlled Fares,
            Hidden Discover Spots, Opt-in "+ Add Travel",
            Mapbox Directions + Gemini 1.5 Flash Integration
========================================================= */

const GEOAPIFY_API_KEY = "9b27725a26c642fb9693487e1b184b7c";
const DAMTOUR_SUPABASE_URL = "https://uvadifidwasijjrgljpv.supabase.co";
const DAMTOUR_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_pFinzW6alfE7hu0_T3q-jg_Jq3iGbcn";

// Bitwarden lo unna keys ikkada paste cheyyandi



function hasMapboxToken() {
  return Boolean(MAPBOX_ACCESS_TOKEN && !MAPBOX_ACCESS_TOKEN.includes("YOUR_MAPBOX"));
}

function hasGeminiKey() {
  return Boolean(GEMINI_API_KEY && !GEMINI_API_KEY.includes("YOUR_GEMINI"));
}

async function fetchGeminiItinerary(source, dest, days, pax, cats, startDateStr) {
  if (!hasGeminiKey()) return null;

  const prompt = `Create a practical ${days}-day trip itinerary in India for ${pax} travellers going from ${source} to ${dest}.
Preferred categories: ${cats.join(', ')}.
Return ONLY valid JSON (no markdown, no backticks) in this exact format:
[
  {
    "day": 1,
    "stops": [
      {
        "name": "Exact Place Name",
        "category": "Category",
        "time": "Morning",
        "entryPerPerson": 100,
        "foodPerPerson": 150,
        "localTravelTotal": 120
      }
    ]
  }
]
Provide 3 stops per day (Morning, Afternoon, Evening).`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.4 }
    })
  });

  if (!res.ok) throw new Error(`Gemini API HTTP ${res.status}`);
  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const cleaned = rawText.replace(/```json|```/gi, '').trim();
  const parsed = JSON.parse(cleaned);

  if (!Array.isArray(parsed) || !parsed.length) return null;

  const baseCoords = lookupFallbackCoords(dest) || [17.3850, 78.4867];
  return parsed.map((dp, dIdx) => {
    const dayNum = dp.day || (dIdx + 1);
    const stops = (dp.stops || []).map((st, sIdx) => {
      const exactCoords = lookupSpotExactCoords(st.name, dest);
      const angle = (dayNum * 3 + sIdx) * 0.75;
      const radiusDeg = 0.015 + sIdx * 0.008;
      return {
        name: st.name,
        category: st.category || cats[sIdx % cats.length] || 'Historical Places',
        time: st.time || ['Morning', 'Afternoon', 'Evening'][sIdx] || 'Morning',
        lat: exactCoords ? exactCoords[0] : Number((baseCoords[0] + Math.sin(angle) * radiusDeg).toFixed(5)),
        lon: exactCoords ? exactCoords[1] : Number((baseCoords[1] + Math.cos(angle) * radiusDeg).toFixed(5)),
        hasExactCoords: Boolean(exactCoords),
        entryPerPerson: Number(st.entryPerPerson) || 100,
        foodPerPerson: Number(st.foodPerPerson) || 150,
        localTravelTotal: Number(st.localTravelTotal) || 100
      };
    });
    return {
      day: dayNum,
      dateLabel: formatDayDate(startDateStr, dayNum),
      stops
    };
  });
}

async function fetchMapboxRouteCoords(pointsLatLon) {
  if (!hasMapboxToken() || pointsLatLon.length < 2) return null;
  const coordsStr = pointsLatLon.map(([lat, lon]) => `${lon},${lat}`).join(';');
  const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${coordsStr}?geometries=geojson&overview=full&access_token=${encodeURIComponent(MAPBOX_ACCESS_TOKEN)}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const data = await res.json();
  const routeCoords = data?.routes?.[0]?.geometry?.coordinates;
  if (!Array.isArray(routeCoords)) return null;
  return routeCoords.map(([lon, lat]) => [lat, lon]);
}

const $ = id => document.getElementById(id);

const MIN_SELECTED_CATEGORIES = 3;

let otherExpenses = 0;
let otherExpenseRows = [];
let currentSummary = null;
let estimatedDistanceKm = 0;
let lastResolvedRouteKey = '';

let lastAutoOutboundFare = null;
let lastAutoReturnFare = null;
let userEditedOutboundFare = false;
let userEditedReturnFare = false;
let clearedOutboundFare = false;
let clearedReturnFare = false;

let aiPlanState = null;
let activeAIDay = 1;
let itineraryGenerated = false;

const geoState = {
  maps: {},
  markers: {},
  places: {
    stay: [],
    trip: [],
    general: [],
    arrival: []
  },
  selectedDayPlaces: {}
};

const categoryData = {
  "Temples": { terms: "famous temples", slot: "Morning", cost: 100 },
  "Parks": { terms: "public parks and gardens", slot: "Evening", cost: 60 },
  "Malls": { terms: "shopping malls", slot: "Evening", cost: 500 },
  "Historical Places": { terms: "famous historical places forts monuments", slot: "Morning", cost: 150 },
  "Nature & Waterfalls": { terms: "nature places waterfalls viewpoints", slot: "Afternoon", cost: 200 },
  "Beaches": { terms: "famous beaches", slot: "Evening", cost: 50 },
  "Amusement & Water Parks": { terms: "amusement parks water parks theme parks", slot: "Afternoon", cost: 900 }
};

const CITY_ATTRACTIONS_DB = {
  hyderabad: {
    "Historical Places": ["Charminar", "Golconda Fort", "Chowmahalla Palace", "Qutb Shahi Tombs", "Salar Jung Museum"],
    "Malls": ["AMB Cinemas Mall", "Sarath City Capital Mall", "Inorbit Mall Cyberabad", "GVK One Mall", "Nexus Hyderabad Mall"],
    "Parks": ["KBR National Park", "Indira Park", "Lumbini Park", "Sanjeevaiah Park", "NTR Gardens"],
    "Temples": ["Birla Mandir", "Sanghi Temple", "Chilkur Balaji Temple", "Peddamma Temple", "Jagannath Temple Hyderabad"],
    "Nature & Waterfalls": ["Durgam Cheruvu Cable Bridge & Lake", "Ananthagiri Hills", "Hussain Sagar Lakefront", "Eethapothala View", "Mrugavani National Park"],
    "Amusement & Water Parks": ["Ramoji Film City", "Wonderla Hyderabad", "Snow World", "Jalavihar Water Park", "Wild Waters"]
  },
  visakhapatnam: {
    "Beaches": ["RK Beach", "Rushikonda Beach", "Yarada Beach", "Bheemili Beach", "Tenneti Park Beach"],
    "Historical Places": ["INS Kurusura Submarine Museum", "Kailasagiri Heritage Zone", "Victory at Sea Memorial", "Thotlakonda Buddhist Complex", "Ross Hill Church"],
    "Malls": ["CM Central Mall", "CMR Shopping Mall Dwaraka", "Varun Beach Mall", "Vizag Central"],
    "Parks": ["Kailasagiri Park", "Tenneti Park", "Indira Gandhi Zoological Park", "VMRDA Central Park", "Mudasarlova Park"],
    "Temples": ["Simhachalam Temple", "Kanaka Mahalakshmi Temple", "Sampath Vinayagar Temple", "ISKCON Temple Vizag"],
    "Nature & Waterfalls": ["Dolphin's Nose Viewpoint", "Kambalakonda Wildlife Sanctuary", "Borra Caves", "Katiki Waterfalls", "Araku Valley Viewpoint"]
  },
  vijayawada: {
    "Temples": ["Kanaka Durga Temple", "Subramanya Swamy Temple Indrakeeladri", "ISKCON Temple Vijayawada", "Mangalagiri Panakala Swamy Temple"],
    "Historical Places": ["Undavalli Caves", "Kondapalli Fort", "Victoria Museum", "Gandhi Hill"],
    "Malls": ["PVP Square Mall", "Trendset Mall", "LEPL Centro Mall"],
    "Parks": ["Rajiv Gandhi Park", "Bhavani Island Park", "Raghavaiah Park"],
    "Nature & Waterfalls": ["Prakasam Barrage Riverfront", "Mangapathi Nature Reserve", "Papikondalu Hills View"]
  },
  bengaluru: {
    "Historical Places": ["Bangalore Palace", "Tipu Sultan's Summer Palace", "Vidhana Soudha", "National Gallery of Modern Art"],
    "Malls": ["Orion Mall", "Phoenix Marketcity", "UB City", "Lulu Mall Bengaluru", "Nexus Shantiniketan"],
    "Parks": ["Cubbon Park", "Lalbagh Botanical Garden", "Bannerghatta Biological Park", "Jawaharlal Nehru Planetarium Park"],
    "Temples": ["ISKCON Temple Bangalore", "Bull Temple", "Banashankari Temple", "Shiva Temple Old Airport Road"],
    "Nature & Waterfalls": ["Nandi Hills", "Sankey Tank", "Ulsoor Lake", "Chunchi Falls"],
    "Amusement & Water Parks": ["Wonderla Bengaluru", "Snow City", "Fun World"]
  },
  chennai: {
    "Beaches": ["Marina Beach", "Elliot's Beach Besant Nagar", "Thiruvanmiyur Beach", "Covelong Beach"],
    "Historical Places": ["Fort St. George", "Kapaleeshwarar Heritage Precinct", "Government Museum Egmore", "Valluvar Kottam"],
    "Malls": ["Express Avenue Mall", "Phoenix Marketcity Chennai", "VR Chennai", "Forum Vijaya Mall"],
    "Parks": ["Guindy National Park", "Semmozhi Poonga", "Theosophical Society Gardens", "Tower Park Anna Nagar"],
    "Temples": ["Kapaleeshwarar Temple", "Parthasarathy Temple", "Marundeeswarar Temple", "Ashtalakshmi Temple"],
    "Nature & Waterfalls": ["Pulicat Lake Bird Sanctuary", "Vandalur Reserve", "Muttukadu Backwaters"]
  },
  goa: {
    "Beaches": ["Baga Beach", "Calangute Beach", "Anjuna Beach", "Palolem Beach", "Miramar Beach"],
    "Historical Places": ["Basilica of Bom Jesus", "Aguada Fort", "Chapora Fort", "Se Cathedral"],
    "Malls": ["Mall De Goa", "Caculo Mall"],
    "Parks": ["Dr. Salim Ali Bird Sanctuary", "Bondla Wildlife Sanctuary", "Campal Gardens"],
    "Temples": ["Mangeshi Temple", "Shantadurga Temple", "Mahalakshmi Temple Panaji"],
    "Nature & Waterfalls": ["Dudhsagar Waterfalls", "Harvalem Waterfalls", "Chorao Island"]
  }
};

const SPOT_COORDS_DB = {
  "marina beach": [13.0500, 80.2824],
  "elliot's beach besant nagar": [12.9990, 80.2720],
  "thiruvanmiyur beach": [12.9841, 80.2673],
  "covelong beach": [12.7897, 80.2546],
  "fort st. george": [13.0797, 80.2874],
  "kapaleeshwarar heritage precinct": [13.0339, 80.2699],
  "government museum egmore": [13.0694, 80.2564],
  "valluvar kottam": [13.0545, 80.2417],
  "express avenue mall": [13.0586, 80.2643],
  "phoenix marketcity chennai": [12.9916, 80.2166],
  "vr chennai": [13.0801, 80.1973],
  "forum vijaya mall": [13.0499, 80.2096],
  "guindy national park": [13.0049, 80.2383],
  "semmozhi poonga": [13.0518, 80.2521],
  "theosophical society gardens": [13.0142, 80.2674],
  "tower park anna nagar": [13.0853, 80.2101],
  "kapaleeshwarar temple": [13.0339, 80.2699],
  "parthasarathy temple": [13.0539, 80.2768],
  "marundeeswarar temple": [12.9852, 80.2602],
  "ashtalakshmi temple": [12.9963, 80.2707],
  "pulicat lake bird sanctuary": [13.4214, 80.3186],
  "vandalur reserve": [12.8794, 80.0817],
  "muttukadu backwaters": [12.8266, 80.2439],
  "charminar": [17.3616, 78.4747],
  "golconda fort": [17.3833, 78.4011],
  "chowmahalla palace": [17.3578, 78.4717],
  "qutb shahi tombs": [17.3950, 78.3968],
  "salar jung museum": [17.3714, 78.4804],
  "amb cinemas mall": [17.4576, 78.3635],
  "sarath city capital mall": [17.4576, 78.3635],
  "inorbit mall cyberabad": [17.4348, 78.3866],
  "gvk one mall": [17.4192, 78.4485],
  "nexus hyderabad mall": [17.4842, 78.3894],
  "kbr national park": [17.4173, 78.4213],
  "indira park": [17.4137, 78.4827],
  "lumbini park": [17.4098, 78.4730],
  "sanjeevaiah park": [17.4346, 78.4847],
  "ntr gardens": [17.4126, 78.4675],
  "birla mandir": [17.4062, 78.4691],
  "sanghi temple": [17.2669, 78.6758],
  "chilkur balaji temple": [17.3585, 78.2989],
  "peddamma temple": [17.4301, 78.4071],
  "jagannath temple hyderabad": [17.4153, 78.4263],
  "durgam cheruvu cable bridge & lake": [17.4305, 78.3886],
  "ananthagiri hills": [17.3118, 77.8682],
  "hussain sagar lakefront": [17.4239, 78.4738],
  "mrugavani national park": [17.3489, 78.3447],
  "ramoji film city": [17.2543, 78.6808],
  "wonderla hyderabad": [17.2173, 78.5284],
  "snow world": [17.4143, 78.4808],
  "jalavihar water park": [17.4293, 78.4692],
  "wild waters": [17.3822, 78.1742],
  "rk beach": [17.7143, 83.3236],
  "rushikonda beach": [17.7825, 83.3851],
  "yarada beach": [17.6552, 83.2720],
  "bheemili beach": [17.8902, 83.4554],
  "tenneti park beach": [17.7484, 83.3502],
  "ins kurusura submarine museum": [17.7173, 83.3301],
  "kailasagiri heritage zone": [17.7492, 83.3422],
  "victory at sea memorial": [17.7158, 83.3268],
  "thotlakonda buddhist complex": [17.8266, 83.4095],
  "ross hill church": [17.6945, 83.2932],
  "cm central mall": [17.7219, 83.3075],
  "cmr shopping mall dwaraka": [17.7279, 83.3072],
  "varun beach mall": [17.7135, 83.3189],
  "vizag central": [17.7175, 83.3037],
  "kailasagiri park": [17.7492, 83.3422],
  "tenneti park": [17.7484, 83.3502],
  "indira gandhi zoological park": [17.7681, 83.3446],
  "vmrda central park": [17.7231, 83.3056],
  "mudasarlova park": [17.7647, 83.2944],
  "simhachalam temple": [17.7663, 83.2505],
  "kanaka mahalakshmi temple": [17.7011, 83.2974],
  "sampath vinayagar temple": [17.7243, 83.3118],
  "iskcon temple vizag": [17.7819, 83.3768],
  "dolphin's nose viewpoint": [17.6775, 83.2945],
  "kambalakonda wildlife sanctuary": [17.7758, 83.3312],
  "borra caves": [18.2804, 83.0385],
  "katiki waterfalls": [18.2736, 83.0189],
  "araku valley viewpoint": [18.3273, 82.8775],
  "kanaka durga temple": [16.5152, 80.6059],
  "subramanya swamy temple indrakeeladri": [16.5159, 80.6064],
  "iskcon temple vijayawada": [16.4694, 80.6186],
  "mangalagiri panakala swamy temple": [16.4307, 80.5683],
  "undavalli caves": [16.4969, 80.5818],
  "kondapalli fort": [16.6263, 80.5318],
  "victoria museum": [16.5094, 80.6258],
  "gandhi hill": [16.5218, 80.6163],
  "pvp square mall": [16.5037, 80.6421],
  "trendset mall": [16.5008, 80.6542],
  "lepl centro mall": [16.4987, 80.6562],
  "rajiv gandhi park": [16.5082, 80.6137],
  "bhavani island park": [16.5155, 80.5892],
  "raghavaiah park": [16.5088, 80.6231],
  "prakasam barrage riverfront": [16.5067, 80.6053],
  "bangalore palace": [12.9988, 77.5921],
  "tipu sultan's summer palace": [12.9593, 77.5736],
  "vidhana soudha": [12.9797, 77.5908],
  "national gallery of modern art": [12.9896, 77.5880],
  "orion mall": [13.0110, 77.5549],
  "phoenix marketcity": [12.9958, 77.6964],
  "ub city": [12.9716, 77.5961],
  "lulu mall bengaluru": [12.9813, 77.5621],
  "nexus shantiniketan": [12.9895, 77.7281],
  "cubbon park": [12.9779, 77.5952],
  "lalbagh botanical garden": [12.9507, 77.5848],
  "bannerghatta biological park": [12.8009, 77.5777],
  "iskcon temple bangalore": [13.0098, 77.5511],
  "bull temple": [12.9419, 77.5680],
  "banashankari temple": [12.9152, 77.5736],
  "nandi hills": [13.3702, 77.6835],
  "sankey tank": [13.0108, 77.5731],
  "ulsoor lake": [12.9822, 77.6194],
  "chunchi falls": [12.3563, 77.4439],
  "wonderla bengaluru": [12.8346, 77.4010],
  "snow city": [13.0063, 77.5920],
  "fun world": [13.0068, 77.5917],
  "baga beach": [15.5553, 73.7517],
  "calangute beach": [15.5439, 73.7553],
  "anjuna beach": [15.5736, 73.7407],
  "palolem beach": [15.0100, 74.0232],
  "miramar beach": [15.4824, 73.8072],
  "basilica of bom jesus": [15.5009, 73.9116],
  "aguada fort": [15.4920, 73.7737],
  "chapora fort": [15.6063, 73.7366],
  "se cathedral": [15.5038, 73.9122],
  "mall de goa": [15.5245, 73.8294],
  "caculo mall": [15.4938, 73.8168],
  "dr. salim ali bird sanctuary": [15.5125, 73.8687],
  "bondla wildlife sanctuary": [15.4375, 74.1045],
  "campal gardens": [15.4929, 73.8143],
  "mangeshi temple": [15.4446, 73.9663],
  "shantadurga temple": [15.4114, 73.9721],
  "mahalakshmi temple panaji": [15.4963, 73.8286],
  "dudhsagar waterfalls": [15.3144, 74.3143],
  "harvalem waterfalls": [15.5529, 74.0243],
  "chorao island": [15.5241, 73.8825]
};

const spotGeocodeCache = {};

function lookupSpotExactCoords(spotName, cityName) {
  const clean = String(spotName || '').trim().toLowerCase();
  if (!clean) return null;
  if (SPOT_COORDS_DB[clean]) return SPOT_COORDS_DB[clean];
  const matchedKey = Object.keys(SPOT_COORDS_DB).find(k => clean.includes(k) || k.includes(clean));
  if (matchedKey) return SPOT_COORDS_DB[matchedKey];
  const cacheKey = `${clean}|${String(cityName || '').trim().toLowerCase()}`;
  return spotGeocodeCache[cacheKey] || null;
}

async function resolveExactSpotCoordsAsync(spotName, cityName) {
  const immediate = lookupSpotExactCoords(spotName, cityName);
  if (immediate) return immediate;

  const cacheKey = `${String(spotName || '').trim().toLowerCase()}|${String(cityName || '').trim().toLowerCase()}`;
  if (hasGeoKey()) {
    try {
      const loc = await geocode(indiaSearchText(spotName, cityName));
      const lat = Number(loc.lat);
      const lon = Number(loc.lon);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        spotGeocodeCache[cacheKey] = [lat, lon];
        return [lat, lon];
      }
    } catch (e) {}
  }
  return null;
}

function triggerGenerationBlur(active = false) {
  document.querySelectorAll('.preview-blur-target, #heroPreviewImg').forEach(img => {
    img.classList.remove('is-blurred');
    img.style.filter = 'none';
  });
}

function normalizeCityKey(city) {
  const c = String(city || '').trim().toLowerCase();
  if (c.includes('vizag') || c.includes('visakhapatnam')) return 'visakhapatnam';
  if (c.includes('bangalore') || c.includes('bengaluru')) return 'bengaluru';
  if (c.includes('hyd')) return 'hyderabad';
  if (c.includes('vijayawada')) return 'vijayawada';
  if (c.includes('chennai') || c.includes('madras')) return 'chennai';
  if (c.includes('goa')) return 'goa';
  return c;
}

function getUniqueCategorySpotName(city, cat, dayNum, slotIdx, usedSpotsSet) {
  const key = normalizeCityKey(city);
  const cityBucket = CITY_ATTRACTIONS_DB[key];
  const list = cityBucket?.[cat];

  if (Array.isArray(list) && list.length > 0) {
    for (let offset = 0; offset < list.length; offset++) {
      const idx = ((dayNum - 1) * 2 + slotIdx + offset) % list.length;
      const candidate = list[idx];
      const norm = candidate.toLowerCase();
      if (!usedSpotsSet.has(norm)) {
        usedSpotsSet.add(norm);
        return candidate;
      }
    }
  }

  const suffixList = {
    "Temples": ["Sri Venkateswara Temple", "Shiva Temple", "Devi Temple", "Hanuman Temple", "Ganesh Temple"],
    "Malls": ["City Central Mall", "Town Plaza Mall", "High Street Shopping Arcade", "Metro Galleria Mall", "Grand Arcade"],
    "Parks": ["Central Park", "Botanical Garden", "Lakeview Park", "Eco Park", "Children's Park"],
    "Historical Places": ["Heritage Fort", "Old Town Monument", "Royal Palace", "Archaeological Museum", "Memorial Arch"],
    "Nature & Waterfalls": ["Scenic Viewpoint", "Waterfall Point", "Green Valley", "Riverfront Point", "Hilltop View"],
    "Beaches": ["Main Beach", "Sunset Point Beach", "Golden Sands Beach", "Bay View Beach", "Lighthouse Beach"],
    "Amusement & Water Parks": ["Fun & Adventure Park", "Water World Park", "Family Amusement Park", "Splash Zone"]
  };
  const pool = suffixList[cat] || ["Popular Spot"];

  for (let offset = 0; offset < pool.length; offset++) {
    const pick = pool[((dayNum - 1) + slotIdx + offset) % pool.length];
    const candidate = `${pick} – ${city}`;
    const norm = candidate.toLowerCase();
    if (!usedSpotsSet.has(norm)) {
      usedSpotsSet.add(norm);
      return candidate;
    }
  }

  const fallback = `${pool[0]} (${city} – Day ${dayNum}.${slotIdx + 1})`;
  usedSpotsSet.add(fallback.toLowerCase());
  return fallback;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

function money(n) {
  return '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
}

function resolveSmartStationOrStand(rawPlace, city = '') {
  const p = String(rawPlace || '').trim();
  const c = String(city || '').trim();
  const lowerP = p.toLowerCase();
  const lowerC = c.toLowerCase();

  if (/\b(bus\s*stand|bus\s*stop|bus\s*depot|rtc\s*stand|main\s*bus)\b/i.test(lowerP)) {
    if (lowerC.includes('vizag') || lowerC.includes('visakhapatnam')) return 'Dwaraka Bus Station RTC Complex, Visakhapatnam, Andhra Pradesh, India';
    if (lowerC.includes('hyderabad') || lowerC.includes('secunderabad')) return 'Mahatma Gandhi Bus Station MGBS, Hyderabad, Telangana, India';
    if (lowerC.includes('vijayawada')) return 'PNBS Pandit Nehru Bus Station, Vijayawada, Andhra Pradesh, India';
    if (lowerC.includes('chennai')) return 'CMBT Koyambedu Bus Terminus, Chennai, Tamil Nadu, India';
    if (lowerC.includes('bengaluru') || lowerC.includes('bangalore')) return 'Kempegowda Bus Station Majestic, Bengaluru, Karnataka, India';
    if (c) return `${c} main RTC bus stand bus station, India`;
  }

  if (/^(railway\s*station|train\s*station|main\s*station|junction)$/i.test(lowerP)) {
    if (lowerC.includes('hyderabad')) return 'Secunderabad Junction Railway Station, Hyderabad, Telangana, India';
    if (lowerC.includes('vizag') || lowerC.includes('visakhapatnam')) return 'Visakhapatnam Junction Railway Station, Visakhapatnam, Andhra Pradesh, India';
    if (lowerC.includes('vijayawada')) return 'Vijayawada Junction Railway Station, Vijayawada, Andhra Pradesh, India';
    if (lowerC.includes('chennai')) return 'Puratchi Thalaivar Dr MGR Central Railway Station, Chennai, Tamil Nadu, India';
    if (lowerC.includes('bengaluru') || lowerC.includes('bangalore')) return 'KSR Bengaluru City Junction Railway Station, Bengaluru, Karnataka, India';
    if (c) return `${c} main railway station junction, India`;
  }

  let q = p;
  if (c && !q.toLowerCase().includes(c.toLowerCase())) q = q ? `${q}, ${c}` : c;
  if (!/\bindia\b/i.test(q)) q = q ? `${q}, India` : 'India';
  return q;
}

function indiaSearchText(place, city = '') {
  return resolveSmartStationOrStand(place, city);
}

function hasGeoKey() {
  return Boolean(GEOAPIFY_API_KEY && GEOAPIFY_API_KEY.trim());
}

function safeValue(id, fallback = '') {
  return $(id)?.value ?? fallback;
}

function safeText(id, value) {
  const el = $(id);
  if (el) el.textContent = value;
}

function scrollToSection(id) {
  if (!itineraryGenerated) return;
  const el = $(id);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function toggleSpotFinder() {
  if (!itineraryGenerated) return;
  const box = $('spotFinderBox');
  if (!box) return;
  box.classList.toggle('hidden');
  if (!box.classList.contains('hidden')) {
    setTimeout(() => resizeMap('trip'), 150);
  }
}

function damtourFormatName(rawName) {
  return String(rawName || '').trim().split(/\s+/).filter(Boolean)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

function damtourInitials(source) {
  const clean = String(source || '').trim();
  if (!clean) return 'DT';
  const base = clean.includes('@') ? clean.split('@')[0].replace(/[._-]+/g, ' ') : clean;
  const parts = base.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  return base.slice(0, 2).toUpperCase();
}

function damtourSyncAvatar() {
  const savedName = safeValue('profileName').trim();
  const email = damtourSession?.user?.email || '';
  safeText('profileAvatar', damtourInitials(savedName || email || 'DT'));
}

const ROUTE_MAP = {
  home: 'homeScreen',
  trip: 'tripScreen',
  ai: 'tripScreen',
  explore: 'exploreScreen',
  history: 'historyScreen',
  saved: 'historyScreen',
  profile: 'profileScreen'
};

const SCREEN_TO_ROUTE = {
  homeScreen: 'home',
  tripScreen: 'trip',
  exploreScreen: 'explore',
  historyScreen: 'saved',
  profileScreen: 'profile'
};

function updateDynamicSEO(canonicalRoute, skipPush = false) {
  const baseOrigin = 'https://www.damtour.online';
  const url = new URL(baseOrigin + '/');
  const fromVal = safeValue('from').trim();
  const toVal = safeValue('to').trim();
  const daysVal = safeValue('days').trim();
  const startDateVal = safeValue('aiStartDate').trim();
  const exploreCityVal = safeValue('exploreCity').trim();

  let title = 'DAM Tour – Smart Tour & Budget Planner';
  let description = 'Plan day-by-day tours, compare travel modes, map nearby hotels and attractions, and estimate your full trip budget with DAM Tour.';

  if (canonicalRoute === 'trip') {
    url.searchParams.set('page', 'trip');
    if (fromVal) url.searchParams.set('from', fromVal);
    if (toVal) url.searchParams.set('to', toVal);
    if (daysVal) url.searchParams.set('days', daysVal.replace(/\s+/g, '-').toLowerCase());
    if (startDateVal) url.searchParams.set('start', startDateVal);
    if (fromVal && toVal) {
      title = `${fromVal} to ${toVal} ${daysVal || ''} Tour Plan, Hotels, Food & Budget | DAM Tour`.replace(/\s+/g, ' ').trim();
      description = `${fromVal} to ${toVal} ${daysVal || ''} itinerary, hotel & food costs, day-wise stops, and full budget estimate on DAM Tour.`.replace(/\s+/g, ' ').trim();
    } else if (toVal) {
      title = `${toVal} Tour Itinerary, Hotels, Food & Budget (${daysVal || 'Day-wise'}) | DAM Tour`;
      description = `Plan a ${daysVal || 'day-by-day'} trip to ${toVal}. View hotels, food estimates, tourist spots, and full budget on DAM Tour.`;
    } else {
      title = 'AI & Interactive Tour Planner – Itinerary, Hotels & Budget | DAM Tour';
    }
  } else if (canonicalRoute === 'explore') {
    url.searchParams.set('page', 'explore');
    title = exploreCityVal ? `Places to Visit in ${exploreCityVal} – Temples, Beaches, Parks & Malls | DAM Tour` : 'Explore Tourist Places Across India | DAM Tour';
  } else if (canonicalRoute === 'saved') {
    url.searchParams.set('page', 'saved');
    title = 'Saved Trips & Itineraries | DAM Tour';
  } else if (canonicalRoute === 'profile') {
    url.searchParams.set('page', 'profile');
    title = 'Account & Profile | DAM Tour';
  }

  document.title = title;
  $('metaDescription')?.setAttribute('content', description);
  $('canonicalLink')?.setAttribute('href', url.toString());
  $('ogUrl')?.setAttribute('content', url.toString());
  $('ogTitle')?.setAttribute('content', title);
  $('ogDescription')?.setAttribute('content', description);

  if (!skipPush) {
    const nextSearch = url.search || '/';
    if ((window.location.search || '/') !== nextSearch) {
      window.history.pushState({ route: canonicalRoute }, title, nextSearch);
    }
  }
}

function navigateTo(route, skipPush = false) {
  const cleanRoute = String(route || 'home').toLowerCase();
  const screenId = ROUTE_MAP[cleanRoute] || 'homeScreen';
  const canonicalRoute = SCREEN_TO_ROUTE[screenId] || 'home';
  showScreen(screenId);
  updateDynamicSEO(canonicalRoute, skipPush);
}

function applyQueryParamsToInputs(params) {
  const page = (params.get('page') || '').toLowerCase();
  const from = params.get('from');
  const to = params.get('to') || params.get('dest');
  const days = params.get('days');
  const start = params.get('start');
  const pax = params.get('pax') || params.get('people');
  const budget = params.get('budget');
  const city = params.get('city');

  if (from && $('from')) $('from').value = from;
  if (to) {
    if ($('to')) $('to').value = to;
    if ($('homeDestination')) $('homeDestination').value = to;
  }
  if (start && $('aiStartDate')) $('aiStartDate').value = start;
  if (pax && $('people')) {
    const pOpt = Array.from($('people').options).find(o => o.value.startsWith(String(pax)));
    if (pOpt) $('people').value = pOpt.value;
  }
  if (budget && $('budget')) $('budget').value = budget;
  if (days && $('days')) {
    const numDays = parseInt(days, 10);
    if (numDays) {
      const matchOpt = Array.from($('days').options).find(o => parseInt(o.value, 10) === numDays);
      if (matchOpt) $('days').value = matchOpt.value;
    }
  }
  if (city && $('exploreCity')) $('exploreCity').value = city;

  let route = 'home';
  if (page && ROUTE_MAP[page]) route = page;
  else if (to || from) route = 'trip';
  else if (city) route = 'explore';

  showScreen(ROUTE_MAP[route] || 'homeScreen');
  updateDynamicSEO(route, true);
  if (from && to) autoCalculateRouteDistance();
}

function handleRouteFromURL() {
  const params = new URLSearchParams(window.location.search);
  if (Array.from(params.keys()).length > 0) {
    applyQueryParamsToInputs(params);
    return;
  }
  const rawHash = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
  if (!rawHash) {
    showScreen('homeScreen');
    updateDynamicSEO('home', true);
    return;
  }
  const [section] = rawHash.split('/');
  const screenId = ROUTE_MAP[section] || 'homeScreen';
  const canonicalRoute = SCREEN_TO_ROUTE[screenId] || 'home';
  showScreen(screenId);
  updateDynamicSEO(canonicalRoute, true);
}

window.addEventListener('hashchange', handleRouteFromURL);
window.addEventListener('popstate', handleRouteFromURL);

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  $(id)?.classList.add('active');
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.screen === id));

  if (id === 'tripScreen' && !damtourRestoringTrip) {
    syncGeneratedSectionsVisibility();
    if (itineraryGenerated) {
      if ($('dayExplore')) $('dayExplore').classList.remove('hidden');
      renderDayExplore();
      renderAIDayTabsAndMap();
      updateLiveSummary();
    } else {
      if ($('dayExplore')) $('dayExplore').classList.add('hidden');
      if ($('aiRouteMap')) $('aiRouteMap').classList.add('hidden');
    }
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (id === 'exploreScreen') renderExploreCategories();
  if (id === 'profileScreen') loadProfile();
  if (id === 'historyScreen' && damtourSession?.user) damtourLoadHistory();
}

function startFromHome() {
  let v = safeValue('homeDestination').trim();
  if (!v) { alert('Please enter a destination.'); return; }
  if ($('to')) $('to').value = v;
  navigateTo('trip');
  autoCalculateRouteDistance();
}

function chooseCity(c) {
  if ($('homeDestination')) $('homeDestination').value = c;
  if ($('to')) $('to').value = c;
  navigateTo('trip');
  autoCalculateRouteDistance();
}

function toggleAICategory(btn) {
  if (!btn) return;
  const activeChips = Array.from(document.querySelectorAll('#aiCategoryChips .ai-chip.active'));
  if (!btn.classList.contains('active') && activeChips.length >= 5) {
    alert('You can pick up to 5 categories at a time.');
    return;
  }
  btn.classList.toggle('active');
}

function getSelectedAICategories() {
  return Array.from(document.querySelectorAll('#aiCategoryChips .ai-chip.active'))
    .map(b => b.dataset.cat).filter(Boolean).slice(0, 5);
}

function hasMinimumCategoriesSelected(silent = false) {
  const chosen = getSelectedAICategories();
  if (chosen.length < MIN_SELECTED_CATEGORIES) {
    if (!silent) alert(`Please select at least ${MIN_SELECTED_CATEGORIES} categories to generate your trip plan.`);
    return false;
  }
  return true;
}

function formatDayDate(startDateStr, dayOffset) {
  if (!startDateStr) return '';
  const d = new Date(startDateStr + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return '';
  d.setDate(d.getDate() + (dayOffset - 1));
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function buildSmartIndianItinerary(source, dest, days, pax, cats, startDateStr) {
  const baseCoords = lookupFallbackCoords(dest) || [17.3850, 78.4867];
  const slots = ['Morning', 'Afternoon', 'Evening'];
  const dayPlans = [];
  const usedSpots = new Set();

  for (let d = 1; d <= days; d++) {
    const stops = [];
    for (let s = 0; s < 3; s++) {
      const cat = cats[(d + s - 1) % cats.length] || 'Historical Places';
      const meta = categoryData[cat] || { slot: slots[s], cost: 150 };
      const stopName = getUniqueCategorySpotName(dest, cat, d, s, usedSpots);
      const exactCoords = lookupSpotExactCoords(stopName, dest);
      const angle = (d * 3 + s) * 0.75;
      const radiusDeg = 0.015 + s * 0.008;
      const lat = exactCoords ? exactCoords[0] : Number((baseCoords[0] + Math.sin(angle) * radiusDeg).toFixed(5));
      const lon = exactCoords ? exactCoords[1] : Number((baseCoords[1] + Math.cos(angle) * radiusDeg).toFixed(5));

      stops.push({
        name: stopName,
        category: cat,
        time: slots[s] || meta.slot,
        lat,
        lon,
        hasExactCoords: Boolean(exactCoords),
        entryPerPerson: meta.cost,
        foodPerPerson: s === 1 ? 180 : 120,
        localTravelTotal: s === 0 ? 0 : 100
      });
    }
    dayPlans.push({ day: d, dateLabel: formatDayDate(startDateStr, d), stops });
  }
  return dayPlans;
}

function getStayDaysCount() {
  return Math.max(1, tripDaysCount());
}

async function generateAITripPlan(silent = false) {
  const source = safeValue('from').trim() || 'Hyderabad';
  const dest = safeValue('to').trim();
  const startDate = safeValue('aiStartDate').trim();
  const pax = peopleCount();
  const days = tripDaysCount();

  if (!dest) {
    if (!silent) alert('Please enter a destination city.');
    return;
  }
  if (!hasMinimumCategoriesSelected(silent)) return;

  const cats = getSelectedAICategories();
  if ($('from') && !$('from').value.trim()) $('from').value = source;

  const genBtn = $('generateTripBtn');
  const prevBtnText = genBtn ? genBtn.innerHTML : '';
  if (genBtn && !silent) {
    genBtn.disabled = true;
    genBtn.innerHTML = '&#10024; Generating Smart Plan...';
  }

  clearedOutboundFare = false;
  clearedReturnFare = false;
  userEditedOutboundFare = false;
  userEditedReturnFare = false;

  itineraryGenerated = true;
  triggerGenerationBlur(false);
  syncGeneratedSectionsVisibility();
  if ($('dayExplore')) $('dayExplore').classList.remove('hidden');

  let dayPlans = null;
  if (hasGeminiKey()) {
    try {
      dayPlans = await fetchGeminiItinerary(source, dest, days, pax, cats, startDate);
    } catch (err) {
      console.warn('Gemini fallback to local DB:', err);
    }
  }
  if (!dayPlans) {
    dayPlans = buildSmartIndianItinerary(source, dest, days, pax, cats, startDate);
  }

  const c1 = lookupFallbackCoords(source);
  const c2 = lookupFallbackCoords(dest);
  const distKm = (c1 && c2) ? Math.max(25, haversineKm(c1[0], c1[1], c2[0], c2[1])) : (estimatedDistanceKm || 220);
  estimatedDistanceKm = distKm;

  const outboundPerPerson = calculateSlabFarePerPerson(safeValue('mode'), distKm);
  const returnPerPerson = calculateSlabFarePerPerson(safeValue('returnMode'), distKm);

  const stayDays = getStayDaysCount();
  const rooms = Math.max(1, Math.ceil(pax / 2));
  const hotelName = `${dest} Comfort Stay (${stayDays} Day${stayDays > 1 ? 's' : ''})`;
  const stayTotal = 1600 * stayDays * rooms;

  aiPlanState = {
    source, dest, startDate, pax, days, cats, distKm,
    outboundPerPerson, returnPerPerson, hotelName, stayTotal, dayPlans
  };

  if ($('routeDistance')) $('routeDistance').value = String(distKm);
  if ($('actualFare')) $('actualFare').value = String(outboundPerPerson);
  if ($('returnFare')) $('returnFare').value = String(returnPerPerson);
  if ($('selectedHotelName')) $('selectedHotelName').value = hotelName;
  if ($('hotelAmount')) $('hotelAmount').value = String(stayTotal);
  if ($('stayArea') && !safeValue('stayArea').trim()) $('stayArea').value = dest;

  if ($('dayExplore')) {
    delete $('dayExplore').dataset.renderedDays;
    renderDayExplore();

    dayPlans.forEach(dp => {
      const list = $('day-list-' + dp.day);
      if (!list) return;
      list.innerHTML = '';
      dp.stops.forEach(st => {
        appendSavedPlace(dp.day, {
          name: st.name,
          lat: st.lat,
          lon: st.lon,
          formatted: dest,
          foodPerPerson: st.foodPerPerson,
          localTravelTotal: st.localTravelTotal || 100,
          showTransitByDefault: false,
          travelAdded: false
        }, st.time);
      });
    });
  }

  activeAIDay = 1;
  renderAIDayTabsAndMap();
  updateAmountPreviews();
  updateDynamicSEO('trip', false);

  if (genBtn && !silent) {
    genBtn.disabled = false;
    genBtn.innerHTML = prevBtnText;
  }
  if (!silent) setTimeout(() => scrollToSection('itinerarySection'), 120);
}

function renderAIDayTabsAndMap() {
  const tabsEl = $('aiDayTabs');
  const mapEl = $('aiRouteMap');
  if (!tabsEl || !aiPlanState || !itineraryGenerated) return;

  tabsEl.innerHTML = aiPlanState.dayPlans.map(dp =>
    `<button type="button" class="ai-day-tab ${dp.day === activeAIDay ? 'active' : ''}" onclick="selectAIDay(${dp.day})">
      Day ${dp.day}${dp.dateLabel ? ' · ' + esc(dp.dateLabel) : ''}
    </button>`
  ).join('');

  if (mapEl) {
    mapEl.classList.remove('hidden');
    setTimeout(() => renderAIRouteMap(activeAIDay), 120);
  }
}

function selectAIDay(dayNum) {
  if (!itineraryGenerated) return;
  activeAIDay = dayNum;
  document.querySelectorAll('#aiDayTabs .ai-day-tab').forEach(btn => {
    btn.classList.toggle('active', btn.textContent.trim().startsWith(`Day ${dayNum}`));
  });
  const cardEl = $('day-card-' + dayNum);
  if (cardEl) cardEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  setTimeout(() => renderAIRouteMap(dayNum), 120);
}

function getLiveDayStopsForMap(dayNum) {
  const dest = safeValue('to').trim() || aiPlanState?.dest || '';
  const list = $('day-list-' + dayNum);
  if (list) {
    const cards = Array.from(list.querySelectorAll('.saved-place'));
    if (cards.length > 0) {
      return cards.map((card, idx) => {
        const name = card.dataset.name || `Stop ${idx + 1}`;
        const time = card.dataset.time || 'Morning';
        const exact = lookupSpotExactCoords(name, dest);
        let lat = exact ? exact[0] : Number(card.dataset.lat);
        let lon = exact ? exact[1] : Number(card.dataset.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
          const fallback = lookupFallbackCoords(dest) || [17.3850, 78.4867];
          lat = fallback[0];
          lon = fallback[1];
        } else {
          card.dataset.lat = String(lat);
          card.dataset.lon = String(lon);
        }
        return { name, time, lat, lon };
      });
    }
  }
  const dayPlan = aiPlanState?.dayPlans?.find(d => d.day === dayNum) || aiPlanState?.dayPlans?.[0];
  return dayPlan ? dayPlan.stops : [];
}

async function renderAIRouteMap(dayNum) {
  if (!itineraryGenerated || !window.L || !$('aiRouteMap')) return;
  const dest = safeValue('to').trim() || aiPlanState?.dest || '';
  const stops = getLiveDayStopsForMap(dayNum);
  if (!stops.length) return;

  for (let i = 0; i < stops.length; i++) {
    const resolved = await resolveExactSpotCoordsAsync(stops[i].name, dest);
    if (resolved) { stops[i].lat = resolved[0]; stops[i].lon = resolved[1]; }
  }

  const coords = stops.filter(s => Number.isFinite(s.lat) && Number.isFinite(s.lon)).map(s => [s.lat, s.lon]);
  const center = coords[0] || lookupFallbackCoords(dest) || [17.3850, 78.4867];
  const map = ensureMap('aiRoute', 'aiRouteMap', center, 13);
  if (!map) return;

  coords.forEach((pt, idx) => {
    const stop = stops[idx];
    L.marker(pt).addTo(geoState.markers.aiRoute).bindPopup(`<b>${idx + 1}. ${esc(stop.name)}</b><br>${esc(stop.time)}`);
  });

  if (coords.length > 1) {
    const roadCoords = await fetchMapboxRouteCoords(coords);
    if (roadCoords && roadCoords.length > 1) {
      L.polyline(roadCoords, { color: '#1e3a34', weight: 4 }).addTo(geoState.markers.aiRoute);
      map.fitBounds(roadCoords, { padding: [28, 28] });
    } else {
      L.polyline(coords, { color: '#1e3a34', weight: 4, dashArray: '6,6' }).addTo(geoState.markers.aiRoute);
      map.fitBounds(coords, { padding: [28, 28] });
    }
  } else if (coords.length === 1) {
    map.setView(coords[0], 14);
  }
  setTimeout(() => resizeMap('aiRoute'), 100);
}

const CITY_COORDS_FALLBACK = {
  'hyderabad': [17.3850, 78.4867], 'chennai': [13.0827, 80.2707], 'bengaluru': [12.9716, 77.5946],
  'bangalore': [12.9716, 77.5946], 'mumbai': [19.0760, 72.8777], 'vijayawada': [16.5062, 80.6480],
  'visakhapatnam': [17.6868, 83.2185], 'vizag': [17.6868, 83.2185], 'tirupati': [13.6288, 79.4192],
  'delhi': [28.6139, 77.2090], 'pune': [18.5204, 73.8567], 'goa': [15.2993, 74.1240],
  'kochi': [9.9312, 76.2673], 'ooty': [11.4102, 76.6950], 'mysuru': [12.2958, 76.6394],
  'mysore': [12.2958, 76.6394], 'warangal': [17.9689, 79.5941], 'guntur': [16.3067, 80.4365],
  'nellore': [14.4426, 79.9865], 'kurnool': [15.8281, 78.0373], 'rajahmundry': [17.0005, 81.8040],
  'kakinada': [16.9891, 82.2475]
};

function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = deg => deg * Math.PI / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 1.22);
}

function lookupFallbackCoords(cityName) {
  const key = String(cityName || '').trim().toLowerCase();
  if (!key) return null;
  if (CITY_COORDS_FALLBACK[key]) return CITY_COORDS_FALLBACK[key];
  const match = Object.keys(CITY_COORDS_FALLBACK).find(k => key.includes(k));
  return match ? CITY_COORDS_FALLBACK[match] : null;
}

async function autoCalculateRouteDistance() {
  const from = safeValue('from').trim();
  const to = safeValue('to').trim();
  const statusEl = $('distanceStatus');
  const distInput = $('routeDistance');
  if (!from || !to) return;

  const routeKey = `${from.toLowerCase()}->${to.toLowerCase()}`;
  if (routeKey === lastResolvedRouteKey && estimatedDistanceKm > 0) {
    updateAmountPreviews();
    return;
  }

  try {
    let c1 = lookupFallbackCoords(from);
    let c2 = lookupFallbackCoords(to);
    if ((!c1 || !c2) && hasGeoKey()) {
      if (!c1) { const g1 = await geocode(indiaSearchText(from)); c1 = [Number(g1.lat), Number(g1.lon)]; }
      if (!c2) { const g2 = await geocode(indiaSearchText(to)); c2 = [Number(g2.lat), Number(g2.lon)]; }
    }
    if (c1 && c2) {
      const km = Math.max(20, haversineKm(c1[0], c1[1], c2[0], c2[1]));
      estimatedDistanceKm = km;
      lastResolvedRouteKey = routeKey;
      if (distInput) distInput.value = km;
      safeText('distanceBadge', `~${km} km`);
      if (statusEl) statusEl.textContent = `Estimated route distance: ~${km} km (${from} to ${to}).`;
      updateAmountPreviews();
    }
  } catch (e) {}
}

function getActiveDistanceKm() {
  const manualRouteKm = Number(safeValue('routeDistance')) || 0;
  const ownVehicleKm = Number(safeValue('distance')) || 0;
  return manualRouteKm || ownVehicleKm || estimatedDistanceKm || 0;
}

function calculateSlabFarePerPerson(mode, distanceKm) {
  const km = Number(distanceKm) || 0;
  if (km <= 0) return 0;
  const m = String(mode || '').toLowerCase();

  if (m.includes('train')) {
    const s1 = Math.min(km, 250) * 0.90;
    const s2 = Math.max(0, Math.min(km, 1000) - 250) * 0.55;
    const s3 = Math.max(0, Math.min(km, 2000) - 1000) * 0.35;
    const s4 = Math.max(0, km - 2000) * 0.25;
    return Math.max(120, Math.round((120 + s1 + s2 + s3 + s4) / 10) * 10);
  }

  if (m.includes('bus')) {
    const s1 = Math.min(km, 200) * 1.35;
    const s2 = Math.max(0, Math.min(km, 800) - 200) * 0.95;
    const s3 = Math.max(0, km - 800) * 0.70;
    return Math.max(150, Math.round((100 + s1 + s2 + s3) / 50) * 50);
  }

  if (m.includes('flight')) {
    const s1 = Math.min(km, 600) * 4.2;
    const s2 = Math.max(0, Math.min(km, 1800) - 600) * 2.4;
    const s3 = Math.max(0, km - 1800) * 1.4;
    return Math.round((1600 + s1 + s2 + s3) / 100) * 100;
  }

  if (m.includes('any')) {
    return calculateSlabFarePerPerson('train', km);
  }

  return 0;
}

function peopleCount() {
  let v = safeValue('people', '2');
  return v.includes('6+') ? 6 : (parseInt(v) || 2);
}

function tripDaysCount() {
  return Math.max(1, parseInt(safeValue('days')) || 3);
}

function showTransportOptions() {
  let mode = safeValue('mode');
  let box = $('transportOptions');
  if (!box) return;

  if (mode !== 'Own vehicle') {
    box.classList.add('hidden');
    box.innerHTML = '';
    updateAmountPreviews();
    return;
  }

  box.classList.remove('hidden');
  const currentKm = getActiveDistanceKm();

  box.innerHTML = `
    <h4 style="margin:0 0 10px">Road trip fuel &amp; toll details</h4>
    <div class="grid">
      <div class="field">
        <label for="distance">ONE-WAY DISTANCE (KM)</label>
        <input id="distance" type="number" min="1" value="${currentKm || ''}" placeholder="Distance in km">
      </div>
      <div class="field">
        <label for="fuelType">FUEL TYPE</label>
        <select id="fuelType">
          <option>Petrol</option><option>Diesel</option><option>CNG</option><option>Electric</option>
        </select>
      </div>
      <div class="field">
        <label for="mileage">MILEAGE (KM / UNIT)</label>
        <input id="mileage" type="number" value="15" min="1">
      </div>
      <div class="field">
        <label for="fuelPrice">FUEL PRICE (₹ / UNIT)</label>
        <input id="fuelPrice" type="number" min="1" value="105">
      </div>
      <div class="field full">
        <label for="toll">ROUND-TRIP TOLL (₹)</label>
        <input id="toll" type="number" min="0" value="0">
        <small class="amount-preview" id="roadPreview"></small>
      </div>
    </div>`;

  updateAmountPreviews();
}

async function searchArrival(kind = 'map') {
  let p = safeValue('arrivalPoint').trim();
  let dest = safeValue('to').trim();
  let status = $('arrivalMapStatus');
  const mapEl = $('arrivalMap');
  if (!status) return;

  if (!p) {
    if (kind === 'hotels' || kind === 'restaurants') {
      p = dest;
      if ($('arrivalPoint')) $('arrivalPoint').value = dest;
    } else {
      status.textContent = 'Type a station, terminal, airport or arrival location first.';
      return;
    }
  }

  if (itineraryGenerated && mapEl) mapEl.classList.remove('hidden');
  let resolvedQuery = indiaSearchText(p, dest);

  if (kind === 'map') {
    status.textContent = 'Finding your arrival location…';
    try {
      let loc = await geocode(resolvedQuery);
      let center = [Number(loc.lat), Number(loc.lon)];
      let map = ensureMap('arrival', 'arrivalMap', center, 15);
      if (!map) throw new Error('Map library did not load.');
      L.marker(center).addTo(geoState.markers.arrival).bindPopup('<b>' + esc(loc.name || p) + '</b><br>' + esc(loc.formatted || dest)).openPopup();
      map.setView(center, 15);
      status.textContent = `Showing ${loc.name || p} on the map.`;
      setTimeout(() => resizeMap('arrival'), 100);
    } catch (e) { status.textContent = e.message; }
    return;
  }

  let category = kind === 'hotels' ? 'accommodation.hotel' : 'catering.restaurant';
  status.textContent = 'Searching nearby places…';
  try {
    let r = await searchPlacesAround(resolvedQuery, category, 20);
    geoState.places.arrival = r.places;
    ensureMap('arrival', 'arrivalMap', r.center, 14);
    addMapMarkers('arrival', r.places);
    renderPlaceCards('arrivalResults', r.places, kind === 'hotels' ? 'stay' : 'arrival');
    status.textContent = `Found ${r.places.length} nearby results around ${r.location?.name || p}.`;
    setTimeout(() => resizeMap('arrival'), 100);
  } catch (e) { status.textContent = e.message; }
}

function isCoastal(c) {
  return /goa|vizag|visakhapatnam|chennai|mumbai|puri|kovalam|kochi|kerala|mangaluru|mangalore|pondicherry|puducherry/i.test(c);
}
function hasAmusement(c) {
  return /hyderabad|bengaluru|bangalore|kochi|chennai|goa|mumbai|pune|delhi|noida|mysuru|mysore/i.test(c);
}
function categoriesFor(c) {
  let a = ['Temples', 'Parks', 'Malls', 'Historical Places', 'Nature & Waterfalls'];
  if (isCoastal(c)) a.push('Beaches');
  if (hasAmusement(c)) a.push('Amusement & Water Parks');
  return a;
}

function renderExploreCategories() {
  let el = $('exploreCity');
  let target = $('exploreCategories');
  if (!el || !target) return;
  let city = el.value.trim();
  const icons = {
    'Temples': '🛕', 'Parks': '🌳', 'Malls': '🛍️', 'Historical Places': '🏛️',
    'Nature & Waterfalls': '🏞️', 'Beaches': '🏖️', 'Amusement & Water Parks': '🎢'
  };
  target.innerHTML = categoriesFor(city || '').map(c =>
    `<button type="button" class="explore-category-card" onclick="openExploreCategory('${esc(c)}',this)">
      <span class="explore-category-icon" aria-hidden="true">${icons[c] || '📍'}</span>
      <span class="explore-category-name">${esc(c)}</span>
    </button>`
  ).join('');
}

function openExploreCategory(cat, button) {
  let city = safeValue('exploreCity').trim();
  if (!city) { alert('First enter a city, town or village name.'); $('exploreCity')?.focus(); return; }
  updateDynamicSEO('explore', false);
  document.querySelectorAll('.explore-category-card').forEach(x => x.classList.remove('active'));
  if (button) button.classList.add('active');
  let lookup =
    cat === 'Temples' ? 'religion' : cat === 'Parks' ? 'leisure.park' :
    cat === 'Malls' ? 'commercial.shopping_mall' : cat === 'Historical Places' ? 'tourism.sights' :
    cat === 'Nature & Waterfalls' ? 'natural' : cat === 'Beaches' ? 'beach' : 'entertainment';
  searchGeneralPlaces(city, lookup, cat);
}
/* =========================================================
   EDITABLE CARDS, LIVE BUDGET SUMMARY & SUPABASE (PART 2)
========================================================= */

function syncGeneratedSectionsVisibility() {
  const show = Boolean(itineraryGenerated);
  const toggleIds = [
    'generatedOutputsContainer', 'liveBudgetPill', 'jumpToCardsBtn',
    'dayExplore', 'aiDayTabs', 'aiRouteMap',
    'arrivalMap', 'stayMap', 'tripExploreMap', 'aiBudgetBanner'
  ];

  toggleIds.forEach(id => {
    const el = $(id);
    if (!el) return;
    if (id === 'generatedOutputsContainer' || id === 'liveBudgetPill' || id === 'jumpToCardsBtn') {
      el.classList.toggle('hidden', !show);
      el.style.display = show ? '' : 'none';
    } else if (id === 'aiDayTabs') {
      el.classList.toggle('hidden', !show);
      if (!show) el.innerHTML = '';
    } else if (id === 'aiBudgetBanner') {
      if (!show) { el.classList.add('hidden'); el.style.display = 'none'; }
      else { el.style.display = ''; }
    } else {
      el.classList.toggle('hidden', !show);
    }
  });

  if (!show && $('spotFinderBox')) {
    $('spotFinderBox').classList.add('hidden');
  }
}

function renderDayExplore() {
  let days = tripDaysCount();
  let city = safeValue('to').trim();
  let container = $('dayExplore');
  if (!container) return;

  if (!itineraryGenerated) {
    container.classList.add('hidden');
    container.innerHTML = '';
    delete container.dataset.renderedDays;
    syncGeneratedSectionsVisibility();
    return;
  }

  container.classList.remove('hidden');
  if (container.dataset.renderedDays === String(days) && $('day-list-1')) {
    updateAmountPreviews();
    return;
  }

  let out = '';
  for (let d = 1; d <= days; d++) {
    out += `
      <div class="day-card-shell" id="day-card-${d}">
        <div class="day-heading">
          <h4>Day ${d}${city ? ' &ndash; ' + esc(city) : ''}</h4>
          <span class="badge">Day ${d}</span>
        </div>
        <div class="place-form no-print">
          <input id="place-${d}" placeholder="Add custom stop for Day ${d}">
          <select id="time-${d}">
            <option>Morning</option><option>Afternoon</option><option>Evening</option><option>Night</option>
          </select>
          <button type="button" onclick="addDayPlace(${d})">+ Add</button>
        </div>
        <div id="day-list-${d}"></div>
      </div>`;
  }

  container.innerHTML = out;
  container.dataset.renderedDays = String(days);
  updateAmountPreviews();
}

function addDayPlace(day) {
  let name = safeValue('place-' + day).trim();
  let time = safeValue('time-' + day);
  let city = safeValue('to').trim();
  if (!name) { alert('Enter a place name first.'); return; }

  itineraryGenerated = true;
  triggerGenerationBlur(false);
  syncGeneratedSectionsVisibility();
  if (!$('day-list-' + day)) {
    delete $('dayExplore')?.dataset.renderedDays;
    renderDayExplore();
  }

  let list = $('day-list-' + day);
  if (!list) return;
  if (Array.from(list.querySelectorAll('.saved-place')).some(x => x.dataset.name.toLowerCase() === name.toLowerCase())) {
    alert('This place is already added to this day.');
    return;
  }

  const exactCoords = lookupSpotExactCoords(name, city);
  appendSavedPlace(day, {
    name,
    lat: exactCoords ? exactCoords[0] : null,
    lon: exactCoords ? exactCoords[1] : null,
    formatted: city,
    localTravelTotal: 100,
    showTransitByDefault: false,
    travelAdded: false
  }, time);

  $('place-' + day).value = '';
  if (activeAIDay === day) setTimeout(() => renderAIRouteMap(day), 100);
}

function toggleCardTransitPanel(btn) {
  if (!itineraryGenerated) return;
  const card = btn?.closest('.saved-place');
  const panel = card?.querySelector('.journey-panel');
  if (!panel) return;
  const willOpen = panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !willOpen);
  card.dataset.travelAdded = willOpen ? 'true' : 'false';
  btn.textContent = willOpen ? 'Hide Travel' : '+ Add Travel';
  updateAmountPreviews();
}

function appendSavedPlace(day, place, time) {
  let list = $('day-list-' + day);
  if (!list) return;
  let name = String(place.name || '').trim();
  if (!name) return;

  let prev = list.querySelectorAll('.saved-place');
  let card = document.createElement('div');
  const city = safeValue('to').trim();
  const exactCoords = lookupSpotExactCoords(name, city);
  const resolvedLat = exactCoords ? exactCoords[0] : (place.lat ?? '');
  const resolvedLon = exactCoords ? exactCoords[1] : (place.lon ?? '');

  const defaultFood = place.foodPerPerson ?? '';
  const defaultLocalAmt = place.localTravelTotal ?? 100;
  const isAdded = Boolean(place.travelAdded ?? place.showTransitByDefault);

  card.className = 'saved-place';
  card.dataset.name = name;
  card.dataset.time = time || 'Morning';
  card.dataset.lat = resolvedLat;
  card.dataset.lon = resolvedLon;
  card.dataset.travelAdded = isAdded ? 'true' : 'false';

  card.innerHTML = `
    <div class="saved-place-header">
      <strong>${esc(name)}</strong>
      <span class="badge">${esc(time || 'Morning')}</span>
    </div>
    <div class="place-links no-print">
      <button type="button" class="secondary" onclick="showFoodNearPlace(this)">Nearby Food</button>
      ${prev.length ? `<button type="button" class="secondary" onclick="toggleCardTransitPanel(this)">${isAdded ? 'Hide Travel' : '+ Add Travel'}</button>` : ''}
      <button type="button" class="secondary" onclick="this.closest('.saved-place').remove();updateAmountPreviews();renderAIRouteMap(${day})">Remove</button>
    </div>
    <div class="meal-panel">
      <b>Food &amp; entry estimate per person (₹)</b>
      <div class="meal-grid">
        <div>
          <label>AMOUNT / PERSON (₹)</label>
          <input class="food-input" type="number" min="0" value="${defaultFood}" placeholder="0" oninput="updateAmountPreviews()">
          <small class="amount-preview food-preview">Per-person &times; travellers = total</small>
        </div>
      </div>
    </div>`;

  if (prev.length) {
    let previous = prev[prev.length - 1];
    let journey = document.createElement('div');
    journey.className = `journey-panel${isAdded ? '' : ' hidden'}`;
    journey.innerHTML = `
      <b>Ride: ${esc(previous.dataset.name)} &rarr; ${esc(name)}</b>
      <div class="journey-grid" style="margin-top:8px">
        <div>
          <label>MODE</label>
          <select class="local-mode" onchange="applyLocalModeEstimate(this)">
            <option value="Auto / Cab">Auto / Cab</option>
            <option value="Metro">Metro</option>
            <option value="Local Bus">Local Bus</option>
            <option value="Walking">Walking</option>
          </select>
        </div>
        <div>
          <label>FARE (₹)</label>
          <input class="local-amount" type="number" min="0" value="${defaultLocalAmt}" oninput="updateAmountPreviews()">
          <small class="amount-preview local-preview">Total: ₹${defaultLocalAmt}</small>
        </div>
        <div>
          <label>TYPE</label>
          <select class="local-type" onchange="updateAmountPreviews()">
            <option value="ride">Total ride</option>
            <option value="person">Per person</option>
          </select>
        </div>
      </div>`;
    card.appendChild(journey);
  }

  list.appendChild(card);
  updateAmountPreviews();
}

function applyLocalModeEstimate(sel) {
  let panel = sel.closest('.journey-panel');
  if (!panel) return;
  let mode = sel.value;
  let amountInput = panel.querySelector('.local-amount');
  let typeSelect = panel.querySelector('.local-type');
  if (!amountInput || !typeSelect) return;

  if (mode === 'Walking') { amountInput.value = 0; typeSelect.value = 'ride'; }
  else if (mode === 'Local Bus') { amountInput.value = 25; typeSelect.value = 'person'; }
  else if (mode === 'Metro') { amountInput.value = 40; typeSelect.value = 'person'; }
  else { amountInput.value = 100; typeSelect.value = 'ride'; }
  updateAmountPreviews();
}

function addExpense() {
  let name = safeValue('expense-name').trim();
  let amount = Number(safeValue('expense-amount'));
  let cat = safeValue('expense-category');
  if (!name || !Number.isFinite(amount) || amount <= 0) { alert('Enter an expense name and valid amount.'); return; }

  otherExpenses += amount;
  otherExpenseRows.push({ name, amount, cat });

  let row = document.createElement('div');
  row.className = 'summary-row';
  row.innerHTML = `<span>${esc(cat)} &middot; ${esc(name)}</span><b>${money(amount)}</b>`;
  $('expense-list')?.appendChild(row);

  $('expense-name').value = '';
  $('expense-amount').value = '';
  updateAmountPreviews();
}

function calculateEstimate() {
  let people = peopleCount();
  let food = 0;
  let local = 0;

  document.querySelectorAll('.saved-place').forEach(c => {
    c.querySelectorAll('.food-input').forEach(i => {
      food += (Number(i.value) || 0) * people;
    });
    if (c.dataset.travelAdded === 'true') {
      const panel = c.querySelector('.journey-panel:not(.hidden)');
      if (panel) {
        let amount = Number(panel.querySelector('.local-amount')?.value) || 0;
        let type = panel.querySelector('.local-type')?.value;
        local += amount * (type === 'person' ? people : 1);
      }
    }
  });

  return { food, local };
}

function syncAutoFareInput(inputId, autoValue, flagName) {
  const inputEl = $(inputId);
  if (!inputEl) return;

  const isUserEdited = flagName === 'out' ? userEditedOutboundFare : userEditedReturnFare;
  const isCleared = flagName === 'out' ? clearedOutboundFare : clearedReturnFare;
  const prevAuto = flagName === 'out' ? lastAutoOutboundFare : lastAutoReturnFare;

  if (isCleared || isUserEdited) {
    if (flagName === 'out') lastAutoOutboundFare = autoValue > 0 ? autoValue : null;
    else lastAutoReturnFare = autoValue > 0 ? autoValue : null;
    return;
  }

  if (autoValue > 0 && (inputEl.value === '' || Number(inputEl.value) === prevAuto)) {
    inputEl.value = String(autoValue);
  }

  if (flagName === 'out') lastAutoOutboundFare = autoValue > 0 ? autoValue : null;
  else lastAutoReturnFare = autoValue > 0 ? autoValue : null;
}

function getEffectiveOutboundCost() {
  let people = peopleCount();
  let mode = safeValue('mode');
  let km = getActiveDistanceKm();

  if (mode === 'Own vehicle') {
    let dist = Number(safeValue('distance')) || km;
    let mileage = Number(safeValue('mileage')) || 15;
    let price = Number(safeValue('fuelPrice')) || 105;
    let toll = Number(safeValue('toll')) || 0;
    return { perPerson: 0, total: (dist && mileage && price) ? (dist * 2 / mileage) * price + toll : 0, isAuto: true, isRoad: true };
  }

  let autoPerPerson = calculateSlabFarePerPerson(mode, km);
  syncAutoFareInput('actualFare', autoPerPerson, 'out');
  let perPerson = Number(safeValue('actualFare')) || 0;
  return { perPerson, total: perPerson * people, isAuto: !userEditedOutboundFare && !clearedOutboundFare, isRoad: false };
}

function getEffectiveReturnCost() {
  let people = peopleCount();
  let n = safeValue('returnPeople') === 'same' ? people : Number(safeValue('returnPeople'));
  let returnMode = safeValue('returnMode');
  let km = getActiveDistanceKm();

  if (returnMode === 'Own vehicle' && safeValue('mode') === 'Own vehicle') {
    return { perPerson: 0, total: 0, isAuto: true, includedInRoad: true };
  }

  let autoPerPerson = calculateSlabFarePerPerson(returnMode, km);
  syncAutoFareInput('returnFare', autoPerPerson, 'ret');
  let perPerson = Number(safeValue('returnFare')) || 0;
  return { perPerson, total: perPerson * n, isAuto: !userEditedReturnFare && !clearedReturnFare, includedInRoad: false };
}

function updateAmountPreviews() {
  let people = peopleCount();
  let km = getActiveDistanceKm();
  safeText('distanceBadge', `~${km} km`);
  if (!itineraryGenerated) return;

  let out = $('outboundPreview');
  let outCalc = getEffectiveOutboundCost();
  if (out) {
    out.textContent = outCalc.isRoad
      ? `Round-trip fuel + toll: ${money(outCalc.total)}`
      : (outCalc.total > 0 ? `${money(outCalc.perPerson)} × ${people} = ${money(outCalc.total)}` : 'Cleared / ₹0');
  }

  let rp = $('returnPreview');
  let retCalc = getEffectiveReturnCost();
  let n = safeValue('returnPeople') === 'same' ? people : Number(safeValue('returnPeople'));
  if (rp) {
    rp.textContent = retCalc.includedInRoad
      ? 'Included in round-trip road fuel.'
      : (retCalc.total > 0 ? `${money(retCalc.perPerson)} × ${n} = ${money(retCalc.total)}` : 'Cleared / ₹0');
  }

  let hotel = $('hotelAmount');
  let hp = $('hotelPreview');
  if (hotel && hp) {
    let v = Number(hotel.value) || 0;
    let stayDays = getStayDaysCount();
    hp.textContent = v > 0 ? `${money(v)} for ${stayDays} day(s)` : '';
  }

  document.querySelectorAll('.saved-place').forEach(c =>
    c.querySelectorAll('.food-input').forEach(i => {
      let p = i.parentElement.querySelector('.food-preview');
      let v = Number(i.value) || 0;
      if (p) p.textContent = v ? `${money(v)} × ${people} = ${money(v * people)}` : 'Per-person × travellers';
    })
  );

  document.querySelectorAll('.journey-panel').forEach(p => {
    let i = p.querySelector('.local-amount');
    let t = p.querySelector('.local-type');
    let v = Number(i?.value) || 0;
    let pr = p.querySelector('.local-preview');
    if (pr) {
      pr.textContent = v
        ? (t?.value === 'person' ? `${money(v)} × ${people} = ${money(v * people)}` : `Total: ${money(v)}`)
        : '';
    }
  });

  updateLiveSummary();
}

function updateLiveSummary() {
  if (!itineraryGenerated) return;
  let from = safeValue('from').trim() || 'Origin';
  let to = safeValue('to').trim() || 'Destination';
  let people = peopleCount();
  let mode = safeValue('mode');
  let km = getActiveDistanceKm();

  let going = getEffectiveOutboundCost().total;
  let returnCost = getEffectiveReturnCost().total;
  let hotel = Number(safeValue('hotelAmount')) || 0;
  let extra = calculateEstimate();
  let total = Math.round(going + returnCost + hotel + otherExpenses + extra.food + extra.local);
  let budget = Number(safeValue('budget')) || 0;
  let perHead = Math.round(total / Math.max(1, people));

  safeText('livePillSummary', `Total Estimate: ${money(total)}`);
  safeText('livePillPerPerson', `${money(perHead)} / person`);

  currentSummary = {
    from, to, people, days: safeValue('days'), mode, distanceKm: km,
    going, returnCost, hotel, selectedHotel: safeValue('selectedHotelName').trim(),
    other: otherExpenses, food: extra.food, local: extra.local, total, budget
  };

  safeText('tripTitle', `${safeValue('days')} Tour to ${to}`);
  safeText('tripSubtitle', `${from} → ${to}${km ? ` (~${km} km)` : ''} · ${people} traveller(s) · ${mode}`);

  let hotelLabel = currentSummary.selectedHotel ? `Stay (${currentSummary.selectedHotel})` : 'Hotel & Stay';
  let rows = [
    ['Going travel', going],
    ['Return travel', returnCost],
    [hotelLabel, hotel],
    ['Food & entry at stops', extra.food],
    ['Local stop-to-stop rides (added)', extra.local],
    ['Additional expenses', otherExpenses]
  ];

  let html = rows.map(r => `<div class="summary-row"><span>${esc(r[0])}</span><b>${money(r[1])}</b></div>`).join('');
  html += `<div class="summary-row total"><span>Estimated total cost</span><b>${money(total)}</b></div>`;

  const banner = $('aiBudgetBanner');
  if (!aiPlanState) {
    banner?.classList.add('hidden');
  } else if (budget > 0) {
    const diff = budget - total;
    html += `
      <div class="summary-row"><span>Target Budget</span><b>${money(budget)}</b></div>
      <div class="summary-row">
        <span>${diff >= 0 ? 'Remaining Balance' : 'Over Budget By'}</span>
        <b style="color:${diff < 0 ? '#b42318' : '#157347'}">${money(Math.abs(diff))}</b>
      </div>`;
    if (banner) {
      banner.classList.remove('hidden');
      banner.style.display = '';
      banner.className = `ai-budget-banner ${diff >= 0 ? 'ai-budget-ok' : 'ai-budget-over'}`;
      banner.textContent = diff >= 0
        ? `Within Budget! Estimated ${money(total)} vs ${money(budget)} target · Remaining: ${money(diff)}`
        : `Over Budget! Estimated ${money(total)} vs ${money(budget)} target · Extra needed: ${money(Math.abs(diff))}`;
    }
  } else if (banner) {
    banner.classList.remove('hidden');
    banner.style.display = '';
    banner.className = 'ai-budget-banner';
    banner.textContent = `Itinerary Ready: ${money(total)} total (${money(perHead)} / person) for ${safeValue('days')} in ${to}.`;
  }

  if ($('summaryRows')) $('summaryRows').innerHTML = html;
}

function downloadTripPDF() { window.print(); }

function saveProfile() {
  let raw = safeValue('profileName').trim();
  if (!raw) { alert('Please enter your name.'); return; }
  let name = damtourFormatName(raw);
  if ($('profileName')) $('profileName').value = name;
  try { localStorage.setItem('damtour_profile_name', name); } catch (e) {}
  safeText('profileGreeting', 'Hello, ' + name + '!');
  damtourSyncAvatar();
  alert('Name saved on this device.');
}

function loadProfile() {
  let n = '';
  try { n = damtourFormatName(localStorage.getItem('damtour_profile_name') || ''); } catch (e) {}
  if ($('profileName')) $('profileName').value = n;
  safeText('profileGreeting', n ? 'Hello, ' + n + '!' : 'Welcome to DAM Tour');
  damtourSyncAvatar();
}

function editProfile() { $('profileName')?.focus(); }

async function geoRequest(url) {
  let r = await fetch(url);
  if (!r.ok) throw new Error('Map search failed (HTTP ' + r.status + ').');
  return r.json();
}

async function geocode(text) {
  if (!hasGeoKey()) throw new Error('Add your Geoapify API key at the top of script.js.');
  let u = 'https://api.geoapify.com/v1/geocode/search?text=' + encodeURIComponent(indiaSearchText(text)) +
    '&format=json&limit=1&filter=countrycode:in&apiKey=' + encodeURIComponent(GEOAPIFY_API_KEY);
  let d = await geoRequest(u);
  if (!d.results?.length) throw new Error('Location not found in India.');
  return d.results[0];
}

function ensureMap(key, id, center = [20.5937, 78.9629], zoom = 12) {
  if (!window.L || !$(id)) return null;
  if (!geoState.maps[key]) {
    let map = L.map(id).setView(center, zoom);
    if (typeof hasMapboxToken === 'function' && hasMapboxToken()) {
      L.tileLayer(`https://api.mapbox.com/styles/v1/mapbox/streets-v12/tiles/{z}/{x}/{y}?access_token=${encodeURIComponent(MAPBOX_ACCESS_TOKEN)}`, {
        maxZoom: 19,
        tileSize: 512,
        zoomOffset: -1,
        attribution: '&copy; Mapbox &copy; OpenStreetMap'
      }).addTo(map);
    } else {
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors'
      }).addTo(map);
    }
    geoState.maps[key] = map;
    geoState.markers[key] = L.layerGroup().addTo(map);
  } else {
    geoState.maps[key].setView(center, zoom);
    geoState.markers[key].clearLayers();
  }
  return geoState.maps[key];
}

function resizeMap(key) { if (geoState.maps[key]) geoState.maps[key].invalidateSize(); }

function addMapMarkers(key, places) {
  let layer = geoState.markers[key];
  if (!layer) return;
  layer.clearLayers();
  places.forEach(p => {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return;
    L.marker([p.lat, p.lon]).addTo(layer).bindPopup('<b>' + esc(p.name) + '</b><br>' + esc(p.address || ''));
  });
}

function estimateHotelNightlyRate(place, index = 0) {
  const name = String(place.name || '').toLowerCase();
  if (/resort|palace|taj|marriott|hyatt|radisson|novotel|itc/.test(name)) return 4500;
  if (/suites|boutique|grand|royal|plaza|inn|regency/.test(name)) return 2400;
  if (/hostel|dorm|zostel|lodge|guest/.test(name)) return 950;
  return [1400, 1650, 1900, 1250][index % 4];
}

function placeProps(p, idx = 0) {
  let x = p.properties || {};
  let base = {
    name: x.name || x.address_line1 || 'Unnamed place',
    lat: Number(x.lat), lon: Number(x.lon),
    address: x.formatted || x.address_line2 || '',
    categories: x.categories || []
  };
  base.nightlyEstimate = estimateHotelNightlyRate(base, idx);
  return base;
}

async function searchPlacesAround(query, categories, limit = 20) {
  if (!hasGeoKey()) throw new Error('Add your Geoapify API key at the top of script.js.');
  let loc = await geocode(indiaSearchText(query));
  let lat = Number(loc.lat), lon = Number(loc.lon);
  let url = 'https://api.geoapify.com/v2/places?categories=' + encodeURIComponent(categories) +
    '&filter=circle:' + lon + ',' + lat + ',7000&bias=proximity:' + lon + ',' + lat +
    '&limit=' + Math.min(limit, 20) + '&apiKey=' + encodeURIComponent(GEOAPIFY_API_KEY);
  let data = await geoRequest(url);
  let places = (data.features || []).map((f, i) => placeProps(f, i)).filter(p => Number.isFinite(p.lat));
  return { center: [lat, lon], places, location: loc };
}

function selectStayHotel(hotelName, nightlyRate, button) {
  const stayDays = getStayDaysCount();
  const rooms = Math.max(1, Math.ceil(peopleCount() / 2));
  const totalStay = nightlyRate * stayDays * rooms;
  if ($('selectedHotelName')) $('selectedHotelName').value = hotelName;
  if ($('hotelAmount')) $('hotelAmount').value = totalStay;
  updateAmountPreviews();
  document.querySelectorAll('.select-hotel-btn').forEach(btn => { btn.textContent = 'Select Stay'; btn.classList.remove('secondary'); });
  if (button) { button.textContent = 'Selected ✓'; button.classList.add('secondary'); }
}

function renderPlaceCards(targetId, places, kind) {
  let target = $(targetId);
  if (!target) return;
  if (!places.length) { target.innerHTML = '<p class="hint">No matching places found.</p>'; return; }
  let visible = 4, stayDays = getStayDaysCount();
  target.innerHTML = places.slice(0, 20).map((p, i) => {
    const isHotelCard = (kind === 'stay' && (p.categories || []).some(c => c.includes('accommodation')));
    const nightly = p.nightlyEstimate || 1500;
    return `<article class="map-place ${i >= visible ? 'progressive-hidden hidden' : ''}">
      <strong>${i + 1}. ${esc(p.name)}</strong>
      <p class="muted" style="margin:2px 0">${esc(p.address || '')}</p>
      ${isHotelCard ? `<p style="margin:6px 0;color:var(--brand);font-weight:700">Est. ${money(nightly)}/day · ~${money(nightly * stayDays)} total</p>
      <button type="button" class="select-hotel-btn" onclick="selectStayHotel('${esc(p.name)}', ${nightly}, this)">Select Stay</button>` : ''}
      ${kind === 'trip' ? `<div class="day-choice"><select class="choose-day">${Array.from({ length: tripDaysCount() }, (_, d) => `<option value="${d + 1}">Day ${d + 1}</option>`).join('')}</select>
      <button type="button" onclick="addGeoPlace(${i},this)">+ Add to Card</button></div>` : ''}
    </article>`;
  }).join('') + (places.length > visible ? `<button type="button" class="show-more-btn" onclick="showMoreResults('${targetId}')">Show More (${places.length - visible})</button>` : '');
}

function showMoreResults(targetId) {
  let target = $(targetId);
  if (!target) return;
  target.querySelectorAll('.progressive-hidden').forEach(el => el.classList.remove('hidden'));
  target.querySelector('.show-more-btn')?.remove();
}

async function searchStayPlaces(category) {
  if (!itineraryGenerated) return;
  let area = safeValue('stayArea').trim() || safeValue('to').trim();
  let city = safeValue('to').trim();
  let status = $('stayMapStatus');
  if (!area) { if (status) status.textContent = 'Enter a destination or stay area first.'; return; }
  $('stayMap')?.classList.remove('hidden');
  if (status) status.textContent = 'Searching nearby hotels…';
  try {
    let r = await searchPlacesAround(indiaSearchText(area, city), category, 20);
    geoState.places.stay = r.places;
    ensureMap('stay', 'stayMap', r.center, 14);
    addMapMarkers('stay', r.places);
    renderPlaceCards('stayResults', r.places, 'stay');
    if (status) status.textContent = `Found ${r.places.length} stays near ${area}.`;
    setTimeout(() => resizeMap('stay'), 100);
  } catch (e) { if (status) status.textContent = e.message; }
}

async function searchTripAttractions() {
  if (!itineraryGenerated) return;
  let city = safeValue('to').trim();
  let status = $('tripExploreStatus');
  if (!city) { if (status) status.textContent = 'Enter your destination city above first.'; return; }
  let category = safeValue('tripExploreCategory');
  if (status) status.textContent = 'Searching spots in ' + city + '…';
  try {
    let r = await searchPlacesAround(indiaSearchText(city), category, 20);
    geoState.places.trip = r.places;
    ensureMap('trip', 'tripExploreMap', r.center, 13);
    addMapMarkers('trip', r.places);
    renderPlaceCards('tripExploreResults', r.places, 'trip');
    if (status) status.textContent = `Found ${r.places.length} spots in ${city}.`;
    setTimeout(() => resizeMap('trip'), 100);
  } catch (e) { if (status) status.textContent = e.message; }
}

function addGeoPlace(index, button) {
  let p = geoState.places.trip[index];
  if (!p) return;
  itineraryGenerated = true;
  triggerGenerationBlur(false);
  syncGeneratedSectionsVisibility();
  let day = Number(button?.closest('.map-place')?.querySelector('.choose-day')?.value) || 1;
  if (!$('day-list-' + day)) { delete $('dayExplore')?.dataset.renderedDays; renderDayExplore(); }
  appendSavedPlace(day, p, 'Morning');
  if (activeAIDay === day) setTimeout(() => renderAIRouteMap(day), 100);
  if (button) { button.textContent = 'Added ✓'; button.disabled = true; button.classList.add('secondary'); }
}

function showFoodNearPlace(button) {
  let place = button.closest('.saved-place');
  if (!place) return;
  let old = place.querySelector('.food-near-panel');
  if (old) { old.remove(); return; }
  let panel = document.createElement('div');
  panel.className = 'food-near-panel';
  panel.innerHTML = '<div class="hint">Searching restaurants near ' + esc(place.dataset.name) + '…</div><div class="food-near-results map-results"></div>';
  place.appendChild(panel);
  searchPlacesAround(indiaSearchText(place.dataset.name, safeValue('to').trim()), 'catering.restaurant', 10)
    .then(r => {
      panel.querySelector('.hint').remove();
      panel.querySelector('.food-near-results').innerHTML = r.places.slice(0, 4).map((p, i) =>
        `<div class="map-place"><strong>${i + 1}. ${esc(p.name)}</strong><p class="muted">${esc(p.address)}</p></div>`
      ).join('') || '<p class="hint">No nearby restaurants found.</p>';
    })
    .catch(e => { panel.querySelector('.hint').textContent = e.message; });
}

async function searchGeneralPlaces(city, category, label) {
  let status = $('exploreCategoryPanel');
  if (!status) return;
  status.innerHTML = `<p class="hint">Finding ${esc(label)} in ${esc(city)}…</p>`;
  try {
    let r = await searchPlacesAround(indiaSearchText(city), category, 20);
    geoState.places.general = r.places;
    ensureMap('general', 'generalExploreMap', r.center, 13);
    addMapMarkers('general', r.places);
    let target = $('generalExploreResults');
    if (!target) return;
    target.innerHTML = r.places.slice(0, 20).map((p, i) =>
      `<article class="explore-place-card ${i >= 4 ? 'progressive-hidden hidden' : ''}">
        <span class="badge">${esc(label)}</span>
        <h4 style="margin:6px 0 4px">${esc(p.name)}</h4>
        <p class="muted">${esc(p.address || '')}</p>
        <div class="explore-add-row">
          <select id="explore-day-${i}">${Array.from({ length: tripDaysCount() }, (_, d) => `<option value="${d + 1}">Day ${d + 1}</option>`).join('')}</select>
          <button type="button" class="explore-add-btn" onclick="addGeneralExplorePlace(${i},this)">+ Add to Trip</button>
        </div>
      </article>`
    ).join('');
    status.innerHTML = `<p class="hint">Found ${r.places.length} ${esc(label)} places near ${esc(city)}.</p>`;
    setTimeout(() => resizeMap('general'), 100);
  } catch (e) { status.innerHTML = `<p class="hint">${esc(e.message)}</p>`; }
}

function addGeneralExplorePlace(index, button) {
  const place = geoState.places.general[index];
  if (!place) return;
  const city = safeValue('exploreCity').trim();
  if ($('to') && !$('to').value.trim()) $('to').value = city;
  itineraryGenerated = true;
  triggerGenerationBlur(false);
  syncGeneratedSectionsVisibility();
  const selectedDay = Number(button?.closest('.explore-place-card')?.querySelector('select')?.value) || 1;
  if (!$('day-list-' + selectedDay)) { delete $('dayExplore')?.dataset.renderedDays; renderDayExplore(); }
  appendSavedPlace(selectedDay, place, 'Morning');
  if (button) { button.textContent = 'Added ✓'; button.disabled = true; }
}

function initializePlannerListeners() {
  [
    'routeDistance', 'actualFare', 'returnFare', 'returnPeople',
    'hotelAmount', 'selectedHotelName', 'expense-amount',
    'people', 'mode', 'returnMode', 'from', 'to'
  ].forEach(id => {
    let el = $(id);
    if (!el) return;

    el.addEventListener('input', e => {
      if (e.target.id === 'actualFare') {
        const val = String(e.target.value || '').trim();
        clearedOutboundFare = val === '';
        userEditedOutboundFare = val !== '';
      }
      if (e.target.id === 'returnFare') {
        const val = String(e.target.value || '').trim();
        clearedReturnFare = val === '';
        userEditedReturnFare = val !== '';
      }
      updateAmountPreviews();
    });

    el.addEventListener('change', e => {
      if (e.target.id === 'mode' || e.target.id === 'routeDistance') {
        userEditedOutboundFare = false;
        clearedOutboundFare = false;
      }
      if (e.target.id === 'returnMode' || e.target.id === 'routeDistance') {
        userEditedReturnFare = false;
        clearedReturnFare = false;
      }
      updateAmountPreviews();
      if (e.target.id === 'from' || e.target.id === 'to') autoCalculateRouteDistance();
    });
  });

  document.addEventListener('input', e => {
    if (['distance', 'mileage', 'fuelPrice', 'toll'].includes(e.target.id)) updateAmountPreviews();
  });

  $('exploreCity')?.addEventListener('input', () => renderExploreCategories());

  $('days')?.addEventListener('change', () => {
    if (!itineraryGenerated) return;
    delete $('dayExplore').dataset.renderedDays;
    renderDayExplore();
    updateAmountPreviews();
  });
}

let damtourSupabase = null;
let damtourSession = null;
let damtourHistory = [];
let damtourEditingTripId = null;
let damtourRestoringTrip = false;

function damtourGetClient() {
  if (damtourSupabase) return damtourSupabase;
  if (!window.supabase?.createClient) throw new Error('Supabase library did not load.');
  if (!DAMTOUR_SUPABASE_URL.trim() || !DAMTOUR_SUPABASE_PUBLISHABLE_KEY.trim()) {
    throw new Error('Add your Supabase URL and Publishable key in script.js.');
  }
  damtourSupabase = window.supabase.createClient(DAMTOUR_SUPABASE_URL, DAMTOUR_SUPABASE_PUBLISHABLE_KEY);
  return damtourSupabase;
}

function damtourCollectTrip() {
  const fields = {};
  document.querySelectorAll('#tripScreen input[id], #tripScreen select[id]').forEach(el => { fields[el.id] = el.value; });
  const days = [];
  document.querySelectorAll('#dayExplore [id^="day-list-"]').forEach(list => {
    const day = Number(list.id.replace('day-list-', ''));
    const places = Array.from(list.querySelectorAll('.saved-place')).map(card => ({
      name: card.dataset.name || '',
      time: card.dataset.time || 'Morning',
      lat: card.dataset.lat || '',
      lon: card.dataset.lon || '',
      foodAmount: card.querySelector('.food-input')?.value || '',
      localMode: card.querySelector('.journey-panel .local-mode')?.value || '',
      localAmount: card.querySelector('.journey-panel .local-amount')?.value || '',
      localType: card.querySelector('.journey-panel .local-type')?.value || '',
      transitOpen: card.dataset.travelAdded === 'true' && !card.querySelector('.journey-panel')?.classList.contains('hidden')
    }));
    days.push({ day, places });
  });
  return { version: 2, fields, days, expenses: otherExpenseRows, summary: currentSummary, savedAt: new Date().toISOString() };
}

function damtourRestoreTrip(data) {
  if (!data) throw new Error('Invalid trip data.');
  Object.entries(data.fields || {}).forEach(([id, value]) => {
    const el = $(id);
    if (el) el.value = value == null ? '' : String(value);
  });
  itineraryGenerated = true;
  triggerGenerationBlur(false);
  syncGeneratedSectionsVisibility();
  delete $('dayExplore').dataset.renderedDays;
  renderDayExplore();

  (data.days || []).forEach(dayData => {
    const day = Number(dayData.day) || 1;
    (dayData.places || []).forEach(saved => {
      const opened = Boolean(saved.transitOpen);
      appendSavedPlace(day, {
        name: saved.name, lat: saved.lat || null, lon: saved.lon || null,
        foodPerPerson: saved.foodAmount ?? '', localTravelTotal: saved.localAmount ?? 100,
        showTransitByDefault: opened, travelAdded: opened
      }, saved.time || 'Morning');
      const cards = $('day-list-' + day)?.querySelectorAll('.saved-place');
      const card = cards?.[cards.length - 1];
      if (!card) return;
      if (saved.localMode && card.querySelector('.local-mode')) card.querySelector('.local-mode').value = saved.localMode;
      if (saved.localType && card.querySelector('.local-type')) card.querySelector('.local-type').value = saved.localType;
    });
  });

  otherExpenses = 0;
  otherExpenseRows = [];
  if ($('expense-list')) $('expense-list').innerHTML = '';
  (data.expenses || []).forEach(item => {
    otherExpenses += Number(item.amount) || 0;
    otherExpenseRows.push(item);
    const row = document.createElement('div');
    row.className = 'summary-row';
    row.innerHTML = `<span>${esc(item.cat)} &middot; ${esc(item.name)}</span><b>${money(item.amount)}</b>`;
    $('expense-list')?.appendChild(row);
  });

  updateAmountPreviews();
  damtourRestoringTrip = true;
  navigateTo('trip');
  damtourRestoringTrip = false;
  activeAIDay = 1;
  setTimeout(() => renderAIRouteMap(1), 150);
  if ($('saveTripBtn')) $('saveTripBtn').textContent = 'Update Saved Trip';
}

async function signInWithGoogle() {
  try {
    const sb = damtourGetClient();
    const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin + window.location.pathname } });
    if (error) throw error;
  } catch (e) { alert(e.message || 'Google sign-in failed.'); }
}

async function signUpUser() {
  const email = safeValue('authEmail').trim(), password = safeValue('authPassword');
  if (!email || password.length < 6) { alert('Enter a valid email and a password with at least 6 characters.'); return; }
  try {
    const sb = damtourGetClient();
    const { data, error } = await sb.auth.signUp({ email, password });
    if (error) throw error;
    alert(data.session ? 'Account created and signed in.' : 'Check your email for the confirmation link.');
  } catch (e) { alert(e.message || 'Could not create account.'); }
}

async function signInUser() {
  const email = safeValue('authEmail').trim(), password = safeValue('authPassword');
  if (!email || !password) { alert('Enter email and password.'); return; }
  try {
    const sb = damtourGetClient();
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
  } catch (e) { alert(e.message || 'Sign in failed.'); }
}

async function signOutUser() {
  try { const sb = damtourGetClient(); await sb.auth.signOut(); damtourEditingTripId = null; }
  catch (e) { alert(e.message || 'Sign out failed.'); }
}

function damtourUpdateAuthUI() {
  const signedIn = !!damtourSession?.user;
  window.damtourSession = damtourSession;
  $('authForms')?.classList.toggle('hidden', signedIn);
  $('signedInPanel')?.classList.toggle('hidden', !signedIn);
  $('historyGuestNotice')?.classList.toggle('hidden', signedIn);
  $('historyAccountNotice')?.classList.toggle('hidden', !signedIn);
  safeText('authStatusText', signedIn ? 'Signed in. Saved trips sync across devices.' : 'Plan freely as a guest or sign in to save your trips.');
  safeText('signedInEmail', damtourSession?.user?.email || '');
  safeText('savedTripCount', signedIn ? `${damtourHistory.length}` : 'Sign in required');
  damtourSyncAvatar();
  const saveBtn = $('saveTripBtn');
  if (saveBtn) saveBtn.textContent = signedIn ? (damtourEditingTripId ? 'Update Saved Trip' : 'Save Trip') : 'Sign in to Save';
  if (typeof window.updateMenuAuthState === 'function') window.updateMenuAuthState();
}

async function damtourLoadHistory() {
  if (!damtourSession?.user) { damtourHistory = []; damtourRenderHistory(); damtourUpdateAuthUI(); return; }
  try {
    const sb = damtourGetClient();
    const { data, error } = await sb.from('damtour_trips').select('id,title,trip_data,created_at,updated_at').order('updated_at', { ascending: false });
    if (error) throw error;
    damtourHistory = data || [];
    damtourRenderHistory();
    damtourUpdateAuthUI();
  } catch (e) {
    if ($('tripHistoryList')) $('tripHistoryList').innerHTML = `<div class="card airvago-card"><p class="hint">${esc(e.message)}</p></div>`;
  }
}

function damtourRenderHistory() {
  const target = $('tripHistoryList');
  if (!target) return;
  if (!damtourSession?.user) { target.innerHTML = '<div class="card airvago-card"><p class="muted">Sign in to save and view your trips.</p></div>'; return; }
  if (!damtourHistory.length) { target.innerHTML = '<div class="card airvago-card"><p class="muted">No saved trips yet. Build a plan and tap Save Trip.</p></div>'; return; }
  target.innerHTML = damtourHistory.map(trip => {
    const title = esc(trip.title || 'My Tour');
    const date = trip.updated_at ? new Date(trip.updated_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    const estTotal = trip.trip_data?.summary?.total ? money(trip.trip_data.summary.total) : '';
    const pax = trip.trip_data?.summary?.people ? `${trip.trip_data.summary.people} pax` : '';
    return `<article class="saved-trip-card"><div><div class="airvago-card-top"><span class="eyebrow">SAVED ITINERARY</span>${estTotal ? `<span class="airvago-pill-badge">${esc(estTotal)}</span>` : ''}</div><h3>${title}</h3><p class="muted">${pax ? esc(pax) + ' &middot; ' : ''}Updated ${esc(date)}</p></div><div class="actions"><button type="button" onclick="loadSavedTrip('${esc(trip.id)}')">Open &amp; Edit</button><button type="button" class="secondary" onclick="deleteSavedTrip('${esc(trip.id)}')">Delete</button></div></article>`;
  }).join('');
}

async function saveCurrentTrip() {
  if (!damtourSession?.user) { navigateTo('profile'); alert('Please sign in to save your trip.'); return; }
  try {
    const sb = damtourGetClient();
    const payload = damtourCollectTrip();
    const title = `${safeValue('days') || 'Trip'} to ${safeValue('to').trim() || 'Destination'}`;
    const { data, error } = await sb.from('damtour_trips').upsert({
      ...(damtourEditingTripId ? { id: damtourEditingTripId } : {}),
      user_id: damtourSession.user.id, title, trip_data: payload, updated_at: new Date().toISOString()
    }).select('id').single();
    if (error) throw error;
    damtourEditingTripId = data?.id || damtourEditingTripId;
    await damtourLoadHistory();
    alert('Trip saved!');
  } catch (e) { alert(e.message || 'Could not save trip.'); }
}

function loadSavedTrip(id) {
  const trip = damtourHistory.find(x => x.id === id);
  if (!trip) return;
  damtourEditingTripId = trip.id;
  damtourRestoreTrip(trip.trip_data);
}

async function deleteSavedTrip(id) {
  if (!confirm('Delete this saved trip?')) return;
  try {
    const sb = damtourGetClient();
    const { error } = await sb.from('damtour_trips').delete().eq('id', id);
    if (error) throw error;
    await damtourLoadHistory();
  } catch (e) { alert(e.message || 'Could not delete trip.'); }
}

async function damtourInitAuth() {
  try {
    const sb = damtourGetClient();
    const { data } = await sb.auth.getSession();
    damtourSession = data.session;
    damtourUpdateAuthUI();
    await damtourLoadHistory();
    sb.auth.onAuthStateChange((_event, session) => {
      damtourSession = session;
      damtourUpdateAuthUI();
      Promise.resolve().then(() => damtourLoadHistory());
    });
  } catch (e) { damtourSession = null; damtourUpdateAuthUI(); }
}

function damtourInitializeApp() {
  itineraryGenerated = false;
  triggerGenerationBlur(false);
  syncGeneratedSectionsVisibility();
  initializePlannerListeners();
  renderExploreCategories();
  renderDayExplore();
  showTransportOptions();
  loadProfile();
  handleRouteFromURL();
  damtourInitAuth();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', damtourInitializeApp, { once: true });
} else {
  damtourInitializeApp();
}
