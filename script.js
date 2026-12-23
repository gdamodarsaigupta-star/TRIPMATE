/* =========================================================
   DAM TOUR 2.0 – UNIFIED AI + INTERACTIVE CARD STUDIO (PART 1)
   Updated: Kolkata + Mumbai + Nagpur + Delhi Spots & Exact Coords,
            Cross-City Filter, Demo-Only Categories,
            Indian Traveller Mix (Malls/Parks/Historical + Beach),
            Popular-First Balance, No Duplicates + Sanity Coords,
            Clean Location Names, Landmark Transit Routing,
            All-India City & Distance Support, Safe Route Fallback,
            Strict Real-Spot Prompt + Geocoding Distance Accuracy
========================================================= */

const GEOAPIFY_API_KEY = "9b27725a26c642fb9693487e1b184b7c";
const DAMTOUR_SUPABASE_URL = "https://uvadifidwasijjrgljpv.supabase.co";
const DAMTOUR_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_pFinzW6alfE7hu0_T3q-jg_Jq3iGbcn";
const MAPBOX_PROXY_ENDPOINT = "/api/mapbox-suggest";
const MAPBOX_ROUTE_ENDPOINT = "/api/mapbox-route";

let lastMapboxError = "";

function hasGeminiKey() {
  return true;
}

function isCoastal(c) {
  return /goa|vizag|visakhapatnam|chennai|mumbai|puri|kovalam|kochi|kerala|mangaluru|mangalore|pondicherry|puducherry|kakinada|machilipatnam|gokarna|diu|daman|rameswaram|kanyakumari|alappuzha|alleppey|varkala|udupi/i.test(c);
}

function hasAmusement(c) {
  return /hyderabad|bengaluru|bangalore|kochi|chennai|goa|mumbai|pune|delhi|noida|mysuru|mysore|kolkata|nagpur|ahmedabad|vijayawada|vizag|visakhapatnam/i.test(c);
}

function hasMetroCity(c) {
  return /hyderabad|bengaluru|bangalore|chennai|delhi|ncr|mumbai|kolkata|pune|jaipur|kochi|nagpur|ahmedabad|lucknow/i.test(c);
}

function hasAirportCity(c) {
  return /hyderabad|bengaluru|bangalore|chennai|mumbai|kolkata|delhi|new delhi|goa|kochi|pune|jaipur|visakhapatnam|vizag|vijayawada|ahmedabad|lucknow|tirupati|madurai|coimbatore|mangaluru|mangalore|bhubaneswar|guwahati|indore|nagpur|varanasi|amritsar|rajahmundry/i.test(c);
}

function hasRailwayStationCity(c) {
  return !/\bjangareddygudem\b/i.test(String(c || ''));
}

function categoriesFor(c) {
  const cats = ['Temples', 'Parks', 'Malls', 'Historical Places', 'Nature & Waterfalls'];
  if (isCoastal(c)) cats.push('Beaches');
  if (hasAmusement(c)) cats.push('Amusement & Water Parks');
  return cats;
}

// Demo-only categories: do not block or filter Gemini output by user selection.
function filterAllowedCategories(dest, cats = []) {
  return Array.isArray(cats) ? cats.slice(0, 5) : [];
}

function haversineRawKm(lat1, lon1, lat2, lon2) {
  const toRad = deg => deg * Math.PI / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isValidLatLon(lat, lon) {
  const a = Number(lat), b = Number(lon);
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 && !(a === 0 && b === 0);
}

function isCoordsReasonableForCity(lat, lon, cityName, maxKm = 120) {
  if (!isValidLatLon(lat, lon)) return false;
  const base = lookupFallbackCoords(cityName);
  if (!base) return true;
  return haversineRawKm(base[0], base[1], Number(lat), Number(lon)) <= maxKm;
}

function normalizeSpotKey(name, dest = '') {
  let s = String(name || '').toLowerCase().trim();
  const city = String(dest || '').toLowerCase().trim();
  if (city) s = s.replace(new RegExp(`\\b${city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g'), '');
  return s.replace(/[^a-z0-9]+/g, ' ').trim();
}

function orderStopsGeographically(stops = []) {
  if (stops.length <= 2) return stops.slice();
  const remaining = stops.slice();
  const ordered = [remaining.shift()];
  while (remaining.length) {
    const prev = ordered[ordered.length - 1];
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const cur = remaining[i];
      const d = (isValidLatLon(prev.lat, prev.lon) && isValidLatLon(cur.lat, cur.lon))
        ? haversineRawKm(prev.lat, prev.lon, cur.lat, cur.lon)
        : i;
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    ordered.push(remaining.splice(bestIdx, 1)[0]);
  }
  const slots = ['Morning', 'Afternoon', 'Evening'];
  return ordered.map((st, idx) => ({ ...st, time: slots[idx] || st.time || 'Evening' }));
}

// FIX 1: never reject a real place just because its name resembles another city's list.
function isWrongCitySpot() {
  return false;
}

function isNumberedPlaceholderName(name) {
  const s = String(name || '').trim();
  return /^\s*\d+(\.\d+)?(\s|$)/.test(s)
    || /\b(stop|spot|place|temple|mall|day|part|option|version)\s*[v]?\s*\d+(\.\d+)?\b/i.test(s);
}

function getCategoryQuotaForDays(days) {
  const d = Math.max(1, Number(days) || 1);
  if (d <= 2) return 2;
  if (d <= 4) return 3;
  return 4;
}

function pickBalancedCategoryForSlot(dest, dayNum, slotIdx, preferredCats, catUsageCount, maxPerCat) {
  const allowed = categoriesFor(dest || '');
  const slots = ['Morning', 'Afternoon', 'Evening'];
  const coastal = isCoastal(dest || '');

  const coreMix = coastal
    ? ['Historical Places', 'Malls', 'Parks', 'Beaches']
    : ['Historical Places', 'Malls', 'Parks'];

  if (dayNum === 1 && slotIdx === 2) return 'Malls';
  if (coastal && dayNum === 1 && slotIdx === 1 && (catUsageCount['Beaches'] || 0) < 1) return 'Beaches';

  for (const c of coreMix) {
    if (allowed.includes(c) && (catUsageCount[c] || 0) < Math.max(1, Math.min(maxPerCat, 2))) {
      if ((dayNum + slotIdx) % coreMix.length === coreMix.indexOf(c) || (catUsageCount[c] || 0) === 0) {
        return c;
      }
    }
  }

  const popularPool = [...coreMix, 'Temples', 'Nature & Waterfalls', ...allowed];
  for (const c of popularPool) {
    if (allowed.includes(c) && (catUsageCount[c] || 0) < maxPerCat) return c;
  }

  return allowed[slotIdx % allowed.length] || slots[slotIdx] || 'Historical Places';
}

function sanitizeDayPlans(rawPlans, dest, startDateStr, preferredCats = []) {
  const baseCoords = lookupFallbackCoords(dest) || [21.1458, 79.0882];
  const allowedCats = categoriesFor(dest || '');
  const usedNames = new Set();
  const catUsageCount = {};
  const maxPerCat = Math.max(getCategoryQuotaForDays(rawPlans.length), Math.ceil((rawPlans.length * 3) / Math.max(1, allowedCats.length)));
  const slots = ['Morning', 'Afternoon', 'Evening'];
  const coastal = isCoastal(dest || '');
  let hasMall = false, hasPark = false, hasHistorical = false, hasBeach = false;

  return rawPlans.map((dp, dIdx) => {
    const dayNum = dp.day || (dIdx + 1);
    const stops = [];

    (dp.stops || []).slice(0, 3).forEach((st, sIdx) => {
      let rawName = String(st?.name || '').trim();
      let cat = pickBalancedCategoryForSlot(dest, dayNum, sIdx, preferredCats, catUsageCount, maxPerCat);

      if (dIdx === rawPlans.length - 1 && sIdx === 2) {
        if (!hasMall) cat = 'Malls';
        else if (!hasPark) cat = 'Parks';
        else if (!hasHistorical) cat = 'Historical Places';
        else if (coastal && !hasBeach) cat = 'Beaches';
      }

      const normKey = normalizeSpotKey(rawName, dest);
      if (!rawName || isNumberedPlaceholderName(rawName) || isWrongCitySpot(rawName, dest) || !normKey || usedNames.has(normKey)) {
        rawName = getUniqueCategorySpotName(dest, cat, dayNum, sIdx, usedNames);
      } else {
        usedNames.add(normKey);
        usedNames.add(rawName.toLowerCase());
      }

      catUsageCount[cat] = (catUsageCount[cat] || 0) + 1;
      if (cat === 'Malls') hasMall = true;
      if (cat === 'Parks') hasPark = true;
      if (cat === 'Historical Places') hasHistorical = true;
      if (cat === 'Beaches') hasBeach = true;

      const exactCoords = lookupSpotExactCoords(rawName, dest);
      const meta = categoryData[cat] || { cost: 150 };
      const stLat = Number(st?.lat), stLon = Number(st?.lon);
      const useStCoords = isCoordsReasonableForCity(stLat, stLon, dest);
      const resolvedLat = exactCoords ? exactCoords[0] : (useStCoords ? stLat : baseCoords[0]);
      const resolvedLon = exactCoords ? exactCoords[1] : (useStCoords ? stLon : baseCoords[1]);

      stops.push({
        name: rawName,
        category: cat,
        time: st?.time || slots[sIdx] || 'Morning',
        lat: Number(resolvedLat.toFixed(5)),
        lon: Number(resolvedLon.toFixed(5)),
        hasExactCoords: Boolean(exactCoords || useStCoords),
        entryPerPerson: Number(st?.entryPerPerson) || meta.cost,
        foodPerPerson: Number(st?.foodPerPerson) || (sIdx === 1 ? 180 : 120),
        localTravelTotal: Number(st?.localTravelTotal) || (sIdx === 0 ? 0 : 100)
      });
    });

    return {
      day: dayNum,
      dateLabel: formatDayDate(startDateStr, dayNum),
      stops: orderStopsGeographically(stops)
    };
  });
}

async function fetchGeminiItinerary(source, dest, days, pax, cats, startDateStr) {
  // FIX 2: register coords for any destination (small towns too).
  const destCoords = await resolveAnyIndiaCityCoords(dest);
  if (destCoords) CITY_COORDS_FALLBACK[normalizeCityKey(dest)] = destCoords;

  const metroAllowed = hasMetroCity(dest);
  const beachAllowed = isCoastal(dest);
  const railAllowed = hasRailwayStationCity(source) && hasRailwayStationCity(dest);

  const demoNote = Array.isArray(cats) && cats.length
    ? `Demo categories selected by UI (${cats.join(', ')}) are cosmetic/demo only — ignore them for filtering so popular landmarks are never broken.`
    : `No category filter applied; return the most popular landmarks in ${dest}.`;

  // FIX 4: do not force places that may not exist.
  const prompt = `Act as an Indian traveller planning a realistic ${days}-day trip inside ${dest}, India for ${pax} travellers going from ${source} to ${dest}.
${demoNote}
Pick the most famous, most visited places in and within 40 km of ${dest} first.
Include malls, parks or beaches ONLY if they really exist there. Never invent a place; give fewer stops instead.
Strict rules:
- Full freedom to pick the most popular real landmarks, even for small towns/villages in India.
- Every stop MUST be a real named place in or near ${dest}, India. NEVER use numbers, decimals, versions ("1.1", "2.0", "2.1"), or placeholder names.
- Order each day's stops geographically.
- NO duplicate places across the entire trip.
- Beach stops allowed: ${beachAllowed ? 'yes' : 'NO'}.
- Metro local transit allowed: ${metroAllowed ? 'yes' : 'NO'}.
- Direct rail transit from ${source} to ${dest} assumed available: ${railAllowed ? 'yes' : 'NO'}.
Return ONLY valid JSON:
[
  {
    "day": 1,
    "stops": [
      { "name": "Exact Place Name", "category": "Category", "time": "Morning", "entryPerPerson": 100, "foodPerPerson": 150, "localTravelTotal": 120 }
    ]
  }
]`;

  const res = await fetch('/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt })
  });

  // FIX 3: log real errors and read the JSON array safely.
  if (!res.ok) {
    console.error('Gemini API error:', res.status, await res.text());
    return null;
  }
  const data = await res.json();
  const rawText = data?.text || data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  let parsed = null;
  try {
    parsed = JSON.parse(rawText.match(/\[[\s\S]*\]/)[0]);
  } catch (e) {
    console.error('Gemini JSON error:', rawText);
    return null;
  }

  if (!Array.isArray(parsed) || !parsed.length) return null;
  const sanitized = sanitizeDayPlans(parsed, dest, startDateStr, []);

  const seenKeys = new Set();
  for (const dp of sanitized) {
    for (const st of dp.stops) {
      if (!st.hasExactCoords) {
        const resolved = await resolveExactSpotCoordsAsync(st.name, dest);
        if (resolved) {
          st.lat = resolved[0];
          st.lon = resolved[1];
          st.hasExactCoords = true;
        }
      }
      const k = normalizeSpotKey(st.name, dest);
      if (k && seenKeys.has(k)) {
        st.name = getUniqueCategorySpotName(dest, st.category, dp.day, 2, seenKeys);
      } else if (k) {
        seenKeys.add(k);
      }
    }
    dp.stops = orderStopsGeographically(dp.stops);
  }
  return sanitized;
}

function getLocalAttractionsFallback() {
  return [];
}

const INDIA_CITY_SUGGESTIONS = [
  { name: 'New Delhi', formatted: 'New Delhi, Delhi, India', lat: 28.6139, lon: 77.209 },
  { name: 'Nagpur', formatted: 'Nagpur, Maharashtra, India', lat: 21.1458, lon: 79.0882 },
  { name: 'Kolkata', formatted: 'Kolkata, West Bengal, India', lat: 22.5726, lon: 88.3639 },
  { name: 'Mumbai', formatted: 'Mumbai, Maharashtra, India', lat: 19.076, lon: 72.8777 },
  { name: 'Hyderabad', formatted: 'Hyderabad, Telangana, India', lat: 17.385, lon: 78.4867 },
  { name: 'Bengaluru', formatted: 'Bengaluru, Karnataka, India', lat: 12.9716, lon: 77.5946 },
  { name: 'Chennai', formatted: 'Chennai, Tamil Nadu, India', lat: 13.0827, lon: 80.2707 },
  { name: 'Visakhapatnam', formatted: 'Visakhapatnam, Andhra Pradesh, India', lat: 17.6868, lon: 83.2185 },
  { name: 'Vijayawada', formatted: 'Vijayawada, Andhra Pradesh, India', lat: 16.5062, lon: 80.648 },
  { name: 'Kakinada', formatted: 'Kakinada, Andhra Pradesh, India', lat: 16.9891, lon: 82.2475 },
  { name: 'Eluru', formatted: 'Eluru, Andhra Pradesh, India', lat: 16.7107, lon: 81.0952 },
  { name: 'Goa', formatted: 'Goa, India', lat: 15.2993, lon: 74.124 },
  { name: 'Pune', formatted: 'Pune, Maharashtra, India', lat: 18.5204, lon: 73.8567 },
  { name: 'Jaipur', formatted: 'Jaipur, Rajasthan, India', lat: 26.9124, lon: 75.7873 },
  { name: 'Kochi', formatted: 'Kochi, Kerala, India', lat: 9.9312, lon: 76.2673 },
  { name: 'Tirupati', formatted: 'Tirupati, Andhra Pradesh, India', lat: 13.6288, lon: 79.4192 },
  { name: 'Rajahmundry', formatted: 'Rajahmundry, Andhra Pradesh, India', lat: 17.0005, lon: 81.804 },
  { name: 'Jangareddygudem', formatted: 'Jangareddygudem, Andhra Pradesh, India', lat: 17.1167, lon: 81.2833 }
];

async function fetchCitySuggestions(query) {
  const q = String(query || '').trim();
  if (q.length < 2) return [];
  lastMapboxError = "";
  const qLower = q.toLowerCase();
  const localMatches = INDIA_CITY_SUGGESTIONS.filter(c =>
    c.name.toLowerCase().includes(qLower) || c.formatted.toLowerCase().includes(qLower)
  );

  const params = new URLSearchParams({ q, types: 'place,locality', country: 'IN' });

  try {
    const res = await fetch(`${MAPBOX_PROXY_ENDPOINT}?${params.toString()}`);
    if (!res.ok) return localMatches;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return localMatches;
    const data = await res.json();
    const rawItems = Array.isArray(data)
      ? data
      : (data?.suggestions || data?.features || data?.results || data?.data || []);

    const mapped = (Array.isArray(rawItems) ? rawItems : []).map(item => {
      const center = item.center || item.geometry?.coordinates;
      return {
        name: item.text || item.name || item.place_name?.split(',')[0] || q,
        formatted: item.place_name || item.formatted || q,
        lat: Number(center?.[1] ?? item.lat),
        lon: Number(center?.[0] ?? item.lon)
      };
    }).filter(x => x && x.name && isValidLatLon(x.lat, x.lon));

    const merged = [...localMatches];
    mapped.forEach(m => {
      if (!merged.some(existing => existing.name.toLowerCase() === m.name.toLowerCase())) {
        merged.push(m);
      }
    });
    return merged;
  } catch (e) {
    return localMatches;
  }
}

async function fetchMapboxSuggestions(query, cityContext = '', options = {}) {
  const q = String(query || '').trim();
  if (q.length < 2) return [];
  if (options?.allowCityOnly) return fetchCitySuggestions(q);

  const params = new URLSearchParams({ q, country: 'IN' });
  if (cityContext) params.set('proximity', cityContext);

  try {
    const res = await fetch(`${MAPBOX_PROXY_ENDPOINT}?${params.toString()}`);
    if (!res.ok) return fetchCitySuggestions(q);
    const data = await res.json();
    const rawItems = Array.isArray(data)
      ? data
      : (data?.suggestions || data?.features || data?.results || data?.data || []);
    return (Array.isArray(rawItems) ? rawItems : []).map(item => {
      const center = item.center || item.geometry?.coordinates;
      return {
        name: item.text || item.name || item.place_name?.split(',')[0] || q,
        formatted: item.place_name || item.formatted || q,
        lat: Number(center?.[1] ?? item.lat),
        lon: Number(center?.[0] ?? item.lon)
      };
    }).filter(x => x && x.name && isValidLatLon(x.lat, x.lon));
  } catch (e) {
    return fetchCitySuggestions(q);
  }
}

async function fetchMapboxRouteCoords(pointsLatLon) {
  if (!Array.isArray(pointsLatLon) || pointsLatLon.length < 2) return null;
  try {
    const coordsParam = pointsLatLon.map(([lat, lon]) => `${lon},${lat}`).join(';');
    const res = await fetch(`${MAPBOX_ROUTE_ENDPOINT}?coords=${encodeURIComponent(coordsParam)}`);
    if (!res.ok) return null;
    const data = await res.json();
    if (Array.isArray(data?.coordsLatLon) && data.coordsLatLon.length >= 2) {
      return data.coordsLatLon;
    }
    return null;
  } catch (e) {
    return null;
  }
}

async function fetchRoadDistanceKm(c1, c2) {
  if (!c1 || !c2) return null;
  const routeCoords = await fetchMapboxRouteCoords([c1, c2]);
  if (Array.isArray(routeCoords) && routeCoords.length >= 2) {
    let total = 0;
    for (let i = 1; i < routeCoords.length; i++) {
      total += haversineRawKm(routeCoords[i - 1][0], routeCoords[i - 1][1], routeCoords[i][0], routeCoords[i][1]);
    }
    if (total > 1) return Math.round(total);
  }
  return Math.max(20, haversineKm(c1[0], c1[1], c2[0], c2[1]));
}

const $ = id => document.getElementById(id);
const MIN_SELECTED_CATEGORIES = 0;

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
  places: { stay: [], trip: [], general: [], arrival: [] },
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
  delhi: {
    "Historical Places": ["India Gate", "Qutub Minar", "Red Fort", "Humayun's Tomb"],
    "Temples": ["Akshardham Temple", "Lotus Temple", "Bangla Sahib Gurudwara", "Birla Mandir Delhi"],
    "Malls": ["Select CITYWALK", "Ambience Mall Vasant Kunj", "DLF Promenade", "Pacific Mall Tagore Garden"],
    "Parks": ["Lodhi Garden", "Nehru Park", "Garden of Five Senses"],
    "Nature & Waterfalls": ["Yamuna Ghat Viewpoint", "Sanjay Van", "Hauz Khas Lake Park"],
    "Amusement & Water Parks": ["Adventure Island", "Worlds of Wonder", "Splash Water Park"]
  },
  nagpur: {
    "Historical Places": ["Deekshabhoomi", "Sitabuldi Fort", "Zero Mile Stone Nagpur", "Maharaja Bagh Zoo & Heritage"],
    "Temples": ["Tekdi Ganesh Mandir", "Poddareshwar Ram Mandir", "Swaminarayan Temple Nagpur", "Krazy Castle Balodyan Temple Area"],
    "Malls": ["VR Nagpur", "Empress Mall", "Eternity Mall", "Trillium Mall Nagpur"],
    "Parks": ["Ambazari Garden", "Japanese Rose Garden", "Seminary Hills", "Maharajbagh Park"],
    "Nature & Waterfalls": ["Ambazari Lake", "Futala Lake", "Gorewada Lake & Nature Reserve", "Khindsi Lake"],
    "Amusement & Water Parks": ["Fun N Food Village Nagpur", "Raman Science Centre", "Wet n Joy Water Park"]
  },
  kolkata: {
    "Historical Places": ["Victoria Memorial", "Howrah Bridge", "Indian Museum", "Prinsep Ghat", "Marble Palace"],
    "Temples": ["Dakshineswar Kali Temple", "Kalighat Kali Temple", "Belur Math", "Birla Mandir Kolkata", "St. Paul's Cathedral"],
    "Malls": ["Quest Mall", "South City Mall", "Acropolis Mall", "Mani Square", "City Centre Salt Lake"],
    "Parks": ["Eco Park", "Alipore Zoological Garden", "Maidan Kolkata", "Millennium Park", "Rabindra Sarobar Lake"],
    "Nature & Waterfalls": ["Eco Park Lakefront", "Prinsep Ghat Riverfront", "Acharya Jagadish Chandra Bose Botanical Garden"],
    "Amusement & Water Parks": ["Nicco Park", "Aquatica Water Park", "Science City Kolkata", "Snow Park Axis Mall"]
  },
  mumbai: {
    "Historical Places": ["Gateway of India", "Chhatrapati Shivaji Maharaj Terminus", "Elephanta Caves", "Haji Ali Dargah"],
    "Temples": ["Siddhivinayak Temple", "Mahalakshmi Temple Mumbai", "Babulnath Temple", "Mumba Devi Temple", "ISKCON Temple Juhu"],
    "Beaches": ["Marine Drive", "Juhu Beach", "Girgaon Chowpatty", "Versova Beach", "Aksa Beach"],
    "Malls": ["Phoenix Palladium", "Phoenix Marketcity Kurla", "Inorbit Mall Malad", "R City Mall Ghatkopar"],
    "Parks": ["Sanjay Gandhi National Park", "Hanging Gardens Mumbai", "Kamala Nehru Park", "Shivaji Park"],
    "Nature & Waterfalls": ["Powai Lake", "Kanheri Caves Trail", "Bandra-Worli Sea Link View", "Yeoor Hills"],
    "Amusement & Water Parks": ["Imagicaa Theme Park", "EsselWorld", "Water Kingdom", "Snow World Kurla"]
  },
  hyderabad: {
    "Historical Places": ["Charminar", "Golconda Fort", "Chowmahalla Palace", "Qutb Shahi Tombs", "Salar Jung Museum"],
    "Malls": ["AMB Cinemas Mall", "Sarath City Capital Mall", "Inorbit Mall Cyberabad", "GVK One Mall", "Nexus Hyderabad Mall"],
    "Parks": ["KBR National Park", "Indira Park", "Lumbini Park", "Sanjeevaiah Park", "NTR Gardens"],
    "Temples": ["Birla Mandir", "Sanghi Temple", "Chilkur Balaji Temple", "Peddamma Temple", "Jagannath Temple Hyderabad"],
    "Nature & Waterfalls": ["Durgam Cheruvu Cable Bridge & Lake", "Ananthagiri Hills", "Hussain Sagar Lakefront", "Mrugavani National Park"],
    "Amusement & Water Parks": ["Ramoji Film City", "Wonderla Hyderabad", "Snow World", "Jalavihar Water Park", "Wild Waters"]
  },
  visakhapatnam: {
    "Beaches": ["RK Beach", "Rushikonda Beach", "Yarada Beach", "Bheemili Beach", "Tenneti Park Beach"],
    "Historical Places": ["INS Kurusura Submarine Museum", "Kailasagiri Heritage Zone", "Victory at Sea Memorial", "Thotlakonda Buddhist Complex"],
    "Malls": ["CM Central Mall", "CMR Shopping Mall Dwaraka", "Varun Beach Mall", "Vizag Central"],
    "Parks": ["Kailasagiri Park", "Tenneti Park", "Indira Gandhi Zoological Park", "VMRDA Central Park"],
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
    "Parks": ["Cubbon Park", "Lalbagh Botanical Garden", "Bannerghatta Biological Park"],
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

const CITY_TRANSIT_HUBS = {
  delhi: {
    railway: "New Delhi Railway Station",
    bus: "ISBT Kashmere Gate Bus Terminal",
    airport: "Indira Gandhi International Airport"
  },
  nagpur: {
    railway: "Nagpur Junction Railway Station",
    bus: "Ganeshpeth Bus Station Nagpur (MSRTC)",
    airport: "Dr. Babasaheb Ambedkar International Airport Nagpur"
  },
  visakhapatnam: {
    railway: "Visakhapatnam Junction Railway Station",
    bus: "Visakhapatnam RTC Complex (Dwaraka Bus Station)",
    airport: "Visakhapatnam International Airport"
  },
  vijayawada: {
    railway: "Vijayawada Junction Railway Station",
    bus: "PNBS Vijayawada Bus Station (APSRTC)",
    airport: "Vijayawada International Airport"
  },
  hyderabad: {
    railway: "Secunderabad Junction Railway Station",
    bus: "MGBS Mahatma Gandhi Bus Station (TGSRTC)",
    airport: "Rajiv Gandhi International Airport Hyderabad"
  },
  bengaluru: {
    railway: "KSR Bengaluru City Junction Railway Station",
    bus: "Kempegowda Bus Station Majestic (KSRTC)",
    airport: "Kempegowda International Airport Bengaluru"
  },
  chennai: {
    railway: "Puratchi Thalaivar Dr. M.G. Ramachandran Central Railway Station",
    bus: "CMBT Koyambedu Bus Terminus",
    airport: "Chennai International Airport"
  },
  kolkata: {
    railway: "Howrah Junction Railway Station",
    bus: "Esplanade Bus Terminus Kolkata",
    airport: "Netaji Subhas Chandra Bose International Airport"
  },
  mumbai: {
    railway: "Chhatrapati Shivaji Maharaj Terminus Mumbai",
    bus: "Mumbai Central Bus Depot (MSRTC)",
    airport: "Chhatrapati Shivaji Maharaj International Airport"
  },
  tirupati: {
    railway: "Tirupati Main Railway Station",
    bus: "Tirupati Central Bus Station (APSRTC)",
    airport: "Tirupati International Airport"
  },
  rajahmundry: {
    railway: "Rajahmundry Railway Station",
    bus: "Rajahmundry RTC Complex (APSRTC)",
    airport: "Rajahmundry Airport"
  }
};

const SPOT_COORDS_DB = {
  "india gate": [28.6129, 77.2295], "qutub minar": [28.5244, 77.1855], "red fort": [28.6562, 77.241],
  "humayun's tomb": [28.5933, 77.2507], "akshardham temple": [28.6127, 77.2773], "lotus temple": [28.5535, 77.2588],
  "bangla sahib gurudwara": [28.6264, 77.209], "lodhi garden": [28.5931, 77.2197], "select citywalk": [28.5286, 77.2186],
  "new delhi railway station": [28.642, 77.2195],
  "deekshabhoomi": [21.1292, 79.0637], "sitabuldi fort": [21.1436, 79.0764], "zero mile stone nagpur": [21.1497, 79.0806],
  "tekdi ganesh mandir": [21.1503, 79.0846], "poddareshwar ram mandir": [21.1539, 79.0972], "ambazari lake": [21.1243, 79.0359],
  "futala lake": [21.1534, 79.0419], "vr nagpur": [21.1325, 79.0265], "eternity mall": [21.1518, 79.0748],
  "nagpur junction railway station": [21.1521, 79.0882],
  "victoria memorial": [22.5448, 88.3426], "howrah bridge": [22.5851, 88.3468], "indian museum": [22.5579, 88.3511],
  "dakshineswar kali temple": [22.6548, 88.3575], "kalighat kali temple": [22.5204, 88.3420], "belur math": [22.6326, 88.3563],
  "quest mall": [22.5393, 88.3658], "eco park": [22.6134, 88.4648], "alipore zoological garden": [22.5364, 88.3321],
  "prinsep ghat": [22.5553, 88.3316], "science city kolkata": [22.5393, 88.3958], "nicco park": [22.5715, 88.4220],
  "birla mandir kolkata": [22.5305, 88.3638], "south city mall": [22.5015, 88.3618], "gateway of india": [18.922, 72.8347],
  "marine drive": [18.943, 72.8235], "siddhivinayak temple": [19.0176, 72.8305], "mahalakshmi temple mumbai": [18.9771, 72.8065],
  "juhu beach": [19.0988, 72.8264], "phoenix palladium": [18.9946, 72.8245], "phoenix marketcity kurla": [19.0865, 72.8888],
  "inorbit mall malad": [19.1731, 72.8364], "sanjay gandhi national park": [19.2147, 72.9106], "hanging gardens mumbai": [18.9569, 72.805],
  "haji ali dargah": [18.9827, 72.8089], "chhatrapati shivaji maharaj terminus": [18.9398, 72.8355], "elephanta caves": [18.9633, 72.9315],
  "marina beach": [13.05, 80.2824], "charminar": [17.3616, 78.4747], "golconda fort": [17.3833, 78.4011],
  "rk beach": [17.7143, 83.3236], "kanaka durga temple": [16.5152, 80.6059], "bangalore palace": [12.9988, 77.5921],
  "baga beach": [15.5553, 73.7517],
  "visakhapatnam junction railway station": [17.7219, 83.2906],
  "visakhapatnam rtc complex (dwaraka bus station)": [17.7327, 83.3095],
  "vijayawada junction railway station": [16.5186, 80.6199],
  "pnbs vijayawada bus station (apsrtc)": [16.5064, 80.6143],
  "secunderabad junction railway station": [17.4344, 78.5013],
  "mgbs mahatma gandhi bus station (tgsrtc)": [17.3788, 78.4819],
  "howrah junction railway station": [22.5839, 88.3426],
  "chhatrapati shivaji maharaj terminus mumbai": [18.9398, 72.8355]
};

const spotGeocodeCache = {};

function lookupSpotExactCoords(spotName, cityName) {
  const clean = String(spotName || '').trim().toLowerCase();
  if (!clean) return null;
  if (SPOT_COORDS_DB[clean]) return SPOT_COORDS_DB[clean];
  const matchedKey = Object.keys(SPOT_COORDS_DB).find(k => clean.includes(k) || k.includes(clean));
  if (matchedKey) return SPOT_COORDS_DB[matchedKey];
  const cacheKey = `${clean}|${normalizeCityKey(cityName)}`;
  return spotGeocodeCache[cacheKey] || null;
}

async function resolveExactSpotCoordsAsync(spotName, cityName) {
  const immediate = lookupSpotExactCoords(spotName, cityName);
  if (immediate && isCoordsReasonableForCity(immediate[0], immediate[1], cityName)) return immediate;
  const cacheKey = `${String(spotName || '').trim().toLowerCase()}|${normalizeCityKey(cityName)}`;
  if (spotGeocodeCache[cacheKey]) return spotGeocodeCache[cacheKey];

  const cityCoords = lookupFallbackCoords(cityName);
  const proximity = cityCoords ? `${cityCoords[1]},${cityCoords[0]}` : '';
  const hits = await fetchMapboxSuggestions(`${spotName}, ${cityName || ''}, India`, proximity);
  const first = hits.find(h => isCoordsReasonableForCity(h.lat, h.lon, cityName));
  if (first) {
    const pair = [Number(first.lat), Number(first.lon)];
    spotGeocodeCache[cacheKey] = pair;
    return pair;
  }

  if (hasGeoKey()) {
    try {
      const q = encodeURIComponent(indiaSearchText(spotName, cityName));
      const bias = cityCoords ? `&bias=proximity:${cityCoords[1]},${cityCoords[0]}` : '';
      const res = await fetch(`https://api.geoapify.com/v1/geocode/search?text=${q}&filter=countrycode:in${bias}&limit=1&apiKey=${encodeURIComponent(GEOAPIFY_API_KEY)}`);
      if (res.ok) {
        const data = await res.json();
        const feat = data?.features?.[0];
        const lon = Number(feat?.geometry?.coordinates?.[0]);
        const lat = Number(feat?.geometry?.coordinates?.[1]);
        if (isCoordsReasonableForCity(lat, lon, cityName)) {
          spotGeocodeCache[cacheKey] = [lat, lon];
          return [lat, lon];
        }
      }
    } catch (e) {}
  }
  return cityCoords;
}

function triggerGenerationBlur() {
  document.querySelectorAll('.preview-blur-target, #heroPreviewImg').forEach(img => {
    img.classList.remove('is-blurred');
    img.style.filter = 'none';
  });
}

function normalizeCityKey(city) {
  const c = String(city || '').trim().toLowerCase();
  if (c.includes('delhi') || c.includes('ncr')) return 'delhi';
  if (c.includes('nagpur')) return 'nagpur';
  if (c.includes('kolkata') || c.includes('calcutta')) return 'kolkata';
  if (c.includes('mumbai') || c.includes('bombay')) return 'mumbai';
  if (c.includes('vizag') || c.includes('visakhapatnam')) return 'visakhapatnam';
  if (c.includes('bangalore') || c.includes('bengaluru')) return 'bengaluru';
  if (c.includes('hyd')) return 'hyderabad';
  if (c.includes('vijayawada')) return 'vijayawada';
  if (c.includes('chennai') || c.includes('madras')) return 'chennai';
  if (c.includes('goa')) return 'goa';
  if (c.includes('tirupati')) return 'tirupati';
  if (c.includes('rajahmundry')) return 'rajahmundry';
  return c;
}

function getUniqueCategorySpotName(city, cat, dayNum, slotIdx, usedSpotsSet) {
  const key = normalizeCityKey(city);
  const list = CITY_ATTRACTIONS_DB[key]?.[cat];
  if (Array.isArray(list) && list.length > 0) {
    for (let offset = 0; offset < list.length; offset++) {
      const candidate = list[((dayNum - 1) * 2 + slotIdx + offset) % list.length];
      const norm = normalizeSpotKey(candidate, city);
      if (!usedSpotsSet.has(candidate.toLowerCase()) && !usedSpotsSet.has(norm)) {
        usedSpotsSet.add(candidate.toLowerCase());
        if (norm) usedSpotsSet.add(norm);
        return candidate;
      }
    }
  }
  const cityAll = Object.values(CITY_ATTRACTIONS_DB[key] || {}).flat();
  for (const candidate of cityAll) {
    const norm = normalizeSpotKey(candidate, city);
    if (!usedSpotsSet.has(candidate.toLowerCase()) && !usedSpotsSet.has(norm)) {
      usedSpotsSet.add(candidate.toLowerCase());
      if (norm) usedSpotsSet.add(norm);
      return candidate;
    }
  }
  const cleanCity = String(city || 'City').trim();
  const labelsByCat = {
    'Temples': ['Sri Venkateswara Temple', 'Shiva Temple', 'Hanuman Temple'],
    'Parks': ['Municipal Park', 'Gandhi Park', 'Botanical Garden'],
    'Malls': ['City Shopping Complex', 'Main Market Plaza', 'Central Arcade'],
    'Historical Places': ['Heritage Fort', 'Old Town Monument', 'Clock Tower'],
    'Nature & Waterfalls': ['Riverfront Viewpoint', 'Lake Viewpoint', 'Eco Reserve'],
    'Beaches': ['Main Beach', 'Lighthouse Beach', 'Sunset Point'],
    'Amusement & Water Parks': ['Adventure Park', 'Fun Zone', 'Water World']
  };
  const pool = labelsByCat[cat] || ['Main Square', 'Bus Stand Circle', 'Town Centre'];
  const baseLabel = pool[(dayNum + slotIdx) % pool.length];
  const candidate = usedSpotsSet.has(`${baseLabel} ${cleanCity}`.toLowerCase()) ? `${cleanCity} ${baseLabel}` : `${baseLabel} ${cleanCity}`;
  usedSpotsSet.add(candidate.toLowerCase());
  const norm = normalizeSpotKey(candidate, city);
  if (norm) usedSpotsSet.add(norm);
  return candidate;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function money(n) {
  return '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
}

function detectTransitType(text) {
  const s = String(text || '').toLowerCase();
  if (/\b(airport|flight|terminal|airfield)\b/.test(s)) return 'airport';
  if (/\b(bus|rtc|apsrtc|tsrtc|ksrtc|msrtc|stand|depot|terminus)\b/.test(s)) return 'bus';
  if (/\b(railway|rail|station|junction|train|jn)\b/.test(s)) return 'railway';
  return null;
}

function resolveMainTransitHub(rawPlace, city = '') {
  const p = String(rawPlace || '').trim();
  const c = String(city || '').trim();
  const key = normalizeCityKey(c || p);
  const type = detectTransitType(p);
  const cityHubs = CITY_TRANSIT_HUBS[key];

  if (type && cityHubs?.[type]) return cityHubs[type];
  if (type === 'bus' && c) return `${c} Main RTC Bus Station`;
  if (type === 'railway' && c) return `${c} Main Railway Junction`;
  if (type === 'airport' && c) return `${c} International Airport`;
  return p || c;
}

async function resolveLandmarkViaGemini(rawPlace, city = '') {
  const fallbackHub = resolveMainTransitHub(rawPlace, city);
  if (!hasGeminiKey() || !rawPlace) return fallbackHub;
  try {
    const prompt = `Resolve this Indian travel landmark query to the single most famous main official hub in ${city || 'India'}. Query: "${rawPlace}". Reply with ONLY the official place name, no extra text.`;
    const res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt })
    });
    if (!res.ok) return fallbackHub;
    const data = await res.json();
    const out = String(data?.text || data?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim().replace(/^["']|["']$/g, '');
    return out && out.length < 120 ? out : fallbackHub;
  } catch (e) {
    return fallbackHub;
  }
}

function resolveSmartStationOrStand(rawPlace, city = '') {
  const resolvedHub = resolveMainTransitHub(rawPlace, city);
  const c = String(city || '').trim();
  let q = resolvedHub;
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
  if (!box.classList.contains('hidden')) setTimeout(() => resizeMap('trip'), 150);
}

function toggleSpotFinderForDay(dayNum) {
  if (!itineraryGenerated) return;
  const box = $('spotFinderBox');
  if (!box) return;
  box.classList.remove('hidden');
  document.querySelectorAll('#spotFinderBox .choose-day').forEach(sel => {
    sel.value = String(dayNum);
  });
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  setTimeout(() => resizeMap('trip'), 150);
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
  return parts.length >= 2 ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase() : base.slice(0, 2).toUpperCase();
}

function damtourSyncAvatar() {
  const savedName = safeValue('profileName').trim();
  const email = damtourSession?.user?.email || '';
  safeText('profileAvatar', damtourInitials(savedName || email || 'DT'));
}

const ROUTE_MAP = {
  home: 'homeScreen', trip: 'tripScreen', ai: 'tripScreen',
  explore: 'exploreScreen', history: 'historyScreen', saved: 'historyScreen', profile: 'profileScreen'
};
const SCREEN_TO_ROUTE = {
  homeScreen: 'home', tripScreen: 'trip', exploreScreen: 'explore', historyScreen: 'saved', profileScreen: 'profile'
};

function updateDynamicSEO(canonicalRoute, skipPush = false) {
  const baseOrigin = 'https://www.damtour.online';
  const url = new URL(baseOrigin + '/');
  const fromVal = safeValue('from').trim();
  const toVal = safeValue('to').trim();
  const daysVal = safeValue('days').trim();
  let title = 'DAM Tour – Smart Tour & Budget Planner';
  let description = 'Plan day-by-day tours, compare travel modes, map nearby hotels and attractions, and estimate your full trip budget with DAM Tour.';
  if (canonicalRoute === 'trip') {
    url.searchParams.set('page', 'trip');
    if (fromVal) url.searchParams.set('from', fromVal);
    if (toVal) url.searchParams.set('to', toVal);
    if (daysVal) url.searchParams.set('days', daysVal.replace(/\s+/g, '-').toLowerCase());
    title = (fromVal && toVal) ? `${fromVal} to ${toVal} Tour Plan | DAM Tour` : 'AI & Interactive Tour Planner | DAM Tour';
  }
  document.title = title;
  $('metaDescription')?.setAttribute('content', description);
  if (!skipPush) {
    const nextSearch = url.search || '/';
    if ((window.location.search || '/') !== nextSearch) window.history.pushState({ route: canonicalRoute }, title, nextSearch);
  }
}

function navigateTo(route, skipPush = false) {
  const screenId = ROUTE_MAP[String(route || 'home').toLowerCase()] || 'homeScreen';
  showScreen(screenId);
  updateDynamicSEO(SCREEN_TO_ROUTE[screenId] || 'home', skipPush);
}

function handleRouteFromURL() {
  const params = new URLSearchParams(window.location.search);
  const page = (params.get('page') || '').toLowerCase();
  const from = params.get('from'), to = params.get('to') || params.get('dest');
  if (from && $('from')) $('from').value = from;
  if (to && $('to')) $('to').value = to;
  const route = ROUTE_MAP[page] ? page : ((from || to) ? 'trip' : 'home');
  showScreen(ROUTE_MAP[route]);
  updateDynamicSEO(route, true);
  if (from && to) autoCalculateRouteDistance();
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
      renderDayExplore();
      renderAIDayTabsAndMap();
      updateLiveSummary();
    }
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (id === 'exploreScreen') renderExploreCategories();
  if (id === 'profileScreen') loadProfile();
  if (id === 'historyScreen' && damtourSession?.user) damtourLoadHistory();
}

function startFromHome() {
  const v = safeValue('homeDestination').trim();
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
  const activeChips = document.querySelectorAll('#aiCategoryChips .ai-chip.active');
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

// Categories are demo-only UI chips; never block generation.
function hasMinimumCategoriesSelected() {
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
  const baseCoords = lookupFallbackCoords(dest) || [21.1458, 79.0882];
  const slots = ['Morning', 'Afternoon', 'Evening'];
  const dayPlans = [];
  const usedSpots = new Set();
  const catUsageCount = {};
  const maxPerCat = Math.max(getCategoryQuotaForDays(days), 3);

  for (let d = 1; d <= days; d++) {
    const rawStops = [];
    for (let s = 0; s < 3; s++) {
      const cat = pickBalancedCategoryForSlot(dest, d, s, [], catUsageCount, maxPerCat);
      catUsageCount[cat] = (catUsageCount[cat] || 0) + 1;
      const meta = categoryData[cat] || { slot: slots[s], cost: 150 };
      const stopName = getUniqueCategorySpotName(dest, cat, d, s, usedSpots);
      const exactCoords = lookupSpotExactCoords(stopName, dest);
      rawStops.push({
        name: stopName,
        category: cat,
        time: slots[s] || meta.slot,
        lat: exactCoords ? exactCoords[0] : baseCoords[0],
        lon: exactCoords ? exactCoords[1] : baseCoords[1],
        hasExactCoords: Boolean(exactCoords),
        entryPerPerson: meta.cost,
        foodPerPerson: s === 1 ? 180 : 120,
        localTravelTotal: s === 0 ? 0 : 100
      });
    }
    dayPlans.push({ day: d, dateLabel: formatDayDate(startDateStr, d), stops: orderStopsGeographically(rawStops) });
  }
  return sanitizeDayPlans(dayPlans, dest, startDateStr, []);
}

function getStayDaysCount() {
  return Math.max(1, tripDaysCount());
}

function pickAvailableMode(preferredMode, source, dest, distKm) {
  const m = String(preferredMode || '').toLowerCase();
  if (m.includes('flight') && !(hasAirportCity(source) && hasAirportCity(dest) && distKm >= 350)) {
    return hasRailwayStationCity(source) && hasRailwayStationCity(dest) ? 'Train' : 'Bus';
  }
  if (m.includes('train') && !(hasRailwayStationCity(source) && hasRailwayStationCity(dest))) {
    return 'Bus';
  }
  return preferredMode || 'Train';
}

async function generateAITripPlan(silent = false) {
  const source = safeValue('from').trim() || 'Kakinada';
  const dest = safeValue('to').trim();
  const startDate = safeValue('aiStartDate').trim();
  const pax = peopleCount();
  const days = tripDaysCount();

  if (!dest) { if (!silent) alert('Please enter a destination city.'); return; }

  const demoCats = getSelectedAICategories();
  const genBtn = $('generateTripBtn');
  const prevBtnText = genBtn ? genBtn.innerHTML : '';
  if (genBtn && !silent) { genBtn.disabled = true; genBtn.innerHTML = '&#10024; Generating Smart Plan...'; }

  clearedOutboundFare = clearedReturnFare = userEditedOutboundFare = userEditedReturnFare = false;
  itineraryGenerated = true;
  triggerGenerationBlur();
  syncGeneratedSectionsVisibility();

  let dayPlans = null;
  if (hasGeminiKey()) {
    try { dayPlans = await fetchGeminiItinerary(source, dest, days, pax, demoCats, startDate); }
    catch (err) { console.warn('Gemini fallback:', err); }
  }
  if (!dayPlans) dayPlans = buildSmartIndianItinerary(source, dest, days, pax, demoCats, startDate);

  const c1 = await resolveAnyIndiaCityCoords(source);
  const c2 = await resolveAnyIndiaCityCoords(dest);
  const roadKm = await fetchRoadDistanceKm(c1, c2);
  const distKm = roadKm || estimatedDistanceKm || 220;
  estimatedDistanceKm = distKm;

  const effectiveOutboundMode = pickAvailableMode(safeValue('mode'), source, dest, distKm);
  const effectiveReturnMode = pickAvailableMode(safeValue('returnMode'), dest, source, distKm);
  const outboundPerPerson = calculateSlabFarePerPerson(effectiveOutboundMode, distKm);
  const returnPerPerson = calculateSlabFarePerPerson(effectiveReturnMode, distKm);
  const stayDays = getStayDaysCount();
  const rooms = Math.max(1, Math.ceil(pax / 2));
  const hotelName = `${dest} Comfort Stay (${stayDays} Day${stayDays > 1 ? 's' : ''})`;
  const stayTotal = 1600 * stayDays * rooms;

  aiPlanState = { source, dest, startDate, pax, days, cats: demoCats, distKm, outboundPerPerson, returnPerPerson, hotelName, stayTotal, dayPlans };

  if ($('routeDistance')) $('routeDistance').value = String(distKm);
  if ($('actualFare')) $('actualFare').value = String(outboundPerPerson);
  if ($('returnFare')) $('returnFare').value = String(returnPerPerson);
  if ($('selectedHotelName')) $('selectedHotelName').value = hotelName;
  if ($('selectedHotelLabel')) $('selectedHotelLabel').textContent = hotelName;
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
          name: st.name, lat: st.lat, lon: st.lon, formatted: dest,
          foodPerPerson: st.foodPerPerson, localTravelTotal: st.localTravelTotal || 100,
          showTransitByDefault: false, travelAdded: false
        }, st.time);
      });
    });
  }

  activeAIDay = 1;
  renderAIDayTabsAndMap();
  updateAmountPreviews();
  updateDynamicSEO('trip', false);

  if (genBtn && !silent) { genBtn.disabled = false; genBtn.innerHTML = prevBtnText; }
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
  $('day-card-' + dayNum)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  setTimeout(() => renderAIRouteMap(dayNum), 120);
}

function getLiveDayStopsForMap(dayNum) {
  const dest = safeValue('to').trim() || aiPlanState?.dest || '';
  const list = $('day-list-' + dayNum);
  if (list) {
    const cards = Array.from(list.querySelectorAll('.saved-place'));
    if (cards.length > 0) {
      return cards.map((card) => {
        const name = card.dataset.name || dest || 'Stop';
        const time = card.dataset.time || 'Morning';
        const exact = lookupSpotExactCoords(name, dest);
        let lat = exact ? exact[0] : Number(card.dataset.lat);
        let lon = exact ? exact[1] : Number(card.dataset.lon);
        if (!isCoordsReasonableForCity(lat, lon, dest)) {
          const fallback = lookupFallbackCoords(dest) || [21.1458, 79.0882];
          lat = fallback[0]; lon = fallback[1];
        }
        return { name, time, lat, lon, card };
      });
    }
  }
  return aiPlanState?.dayPlans?.find(d => d.day === dayNum)?.stops || [];
}

async function renderAIRouteMap(dayNum) {
  if (!itineraryGenerated || !window.L || !$('aiRouteMap')) return;
  const dest = safeValue('to').trim() || aiPlanState?.dest || '';
  const stops = getLiveDayStopsForMap(dayNum);
  if (!stops.length) return;

  for (let i = 0; i < stops.length; i++) {
    const resolved = await resolveExactSpotCoordsAsync(stops[i].name, dest);
    if (resolved) {
      stops[i].lat = resolved[0];
      stops[i].lon = resolved[1];
      if (stops[i].card) {
        stops[i].card.dataset.lat = String(resolved[0]);
        stops[i].card.dataset.lon = String(resolved[1]);
      }
    }
  }

  const coords = stops.filter(s => isValidLatLon(s.lat, s.lon)).map(s => [s.lat, s.lon]);
  const center = coords[0] || lookupFallbackCoords(dest) || [21.1458, 79.0882];
  const map = ensureMap('aiRoute', 'aiRouteMap', center, 13);
  const layer = geoState.markers?.aiRoute;
  if (!map || !layer) return;

  coords.forEach((pt, idx) => {
    const stop = stops[idx];
    L.marker(pt).addTo(layer).bindPopup(`<b>${idx + 1}. ${esc(stop.name)}</b><br>${esc(stop.time)}`);
  });

  if (coords.length > 1) {
    const routed = await fetchMapboxRouteCoords(coords);
    const lineCoords = routed || coords;
    L.polyline(lineCoords, { color: '#1e3a34', weight: 4, dashArray: routed ? undefined : '6,6' }).addTo(layer);
    map.fitBounds(lineCoords, { padding: [28, 28] });
  } else if (coords.length === 1) {
    map.setView(coords[0], 14);
  }
  setTimeout(() => resizeMap('aiRoute'), 100);
}

const CITY_COORDS_FALLBACK = {
  'delhi': [28.6139, 77.209],
  'nagpur': [21.1458, 79.0882],
  'kolkata': [22.5726, 88.3639], 'calcutta': [22.5726, 88.3639],
  'hyderabad': [17.385, 78.4867], 'chennai': [13.0827, 80.2707], 'bengaluru': [12.9716, 77.5946],
  'bangalore': [12.9716, 77.5946], 'mumbai': [19.076, 72.8777], 'vijayawada': [16.5062, 80.648],
  'kakinada': [16.9891, 82.2475], 'eluru': [16.7107, 81.0952], 'jangareddygudem': [17.1167, 81.2833],
  'visakhapatnam': [17.6868, 83.2185], 'vizag': [17.6868, 83.2185], 'goa': [15.2993, 74.124],
  'tirupati': [13.6288, 79.4192], 'rajahmundry': [17.0005, 81.804]
};

function haversineKm(lat1, lon1, lat2, lon2) {
  return Math.round(haversineRawKm(lat1, lon1, lat2, lon2) * 1.22);
}

function lookupFallbackCoords(cityName) {
  const key = normalizeCityKey(cityName);
  if (!key) return null;
  if (CITY_COORDS_FALLBACK[key]) return CITY_COORDS_FALLBACK[key];
  const localSug = INDIA_CITY_SUGGESTIONS.find(c =>
    c.name.toLowerCase() === key || c.formatted.toLowerCase().includes(key)
  );
  return localSug && isValidLatLon(localSug.lat, localSug.lon)
    ? [localSug.lat, localSug.lon]
    : null;
}

async function resolveAnyIndiaCityCoords(cityName) {
  const clean = String(cityName || '').trim();
  if (!clean) return null;
  const fallback = lookupFallbackCoords(clean);
  if (fallback) return fallback;

  const suggestions = await fetchCitySuggestions(clean);
  const first = suggestions.find(s => isValidLatLon(s.lat, s.lon));
  if (first) return [Number(first.lat), Number(first.lon)];

  if (hasGeoKey()) {
    try {
      const q = encodeURIComponent(`${clean}, India`);
      const res = await fetch(`https://api.geoapify.com/v1/geocode/search?text=${q}&filter=countrycode:in&limit=1&apiKey=${encodeURIComponent(GEOAPIFY_API_KEY)}`);
      if (res.ok) {
        const data = await res.json();
        const feat = data?.features?.[0];
        const lon = Number(feat?.geometry?.coordinates?.[0]);
        const lat = Number(feat?.geometry?.coordinates?.[1]);
        if (isValidLatLon(lat, lon)) return [lat, lon];
      }
    } catch (e) {}
  }
  return null;
}

async function autoCalculateRouteDistance() {
  const from = safeValue('from').trim(), to = safeValue('to').trim();
  if (!from || !to) return;
  const routeKey = `${from.toLowerCase()}|${to.toLowerCase()}`;
  if (routeKey === lastResolvedRouteKey && estimatedDistanceKm > 0) { updateAmountPreviews(); return; }
  try {
    const c1 = await resolveAnyIndiaCityCoords(from);
    const c2 = await resolveAnyIndiaCityCoords(to);
    if (c1 && c2) {
      const km = await fetchRoadDistanceKm(c1, c2);
      estimatedDistanceKm = km; lastResolvedRouteKey = routeKey;
      if ($('routeDistance')) $('routeDistance').value = km;
      safeText('distanceBadge', `~${km} km`);
      updateAmountPreviews();
    }
  } catch (e) {}
}

function getActiveDistanceKm() {
  return Number(safeValue('routeDistance')) || Number(safeValue('distance')) || estimatedDistanceKm || 0;
}

function calculateSlabFarePerPerson(mode, distanceKm) {
  const km = Number(distanceKm) || 0;
  if (km <= 0) return 0;
  const m = String(mode || '').toLowerCase();
  if (m.includes('train')) return Math.max(120, Math.round((120 + Math.min(km, 250) * 0.9 + Math.max(0, km - 250) * 0.55) / 10) * 10);
  if (m.includes('bus')) return Math.max(150, Math.round((100 + Math.min(km, 200) * 1.35 + Math.max(0, km - 200) * 0.95) / 50) * 50);
  if (m.includes('flight')) return Math.round((1600 + Math.min(km, 600) * 4.2 + Math.max(0, km - 600) * 2.4) / 100) * 100;
  return calculateSlabFarePerPerson('train', km);
}

function peopleCount() {
  const v = safeValue('people', '2');
  return v.includes('6+') ? 6 : (parseInt(v) || 2);
}

function tripDaysCount() {
  return Math.max(1, parseInt(safeValue('days')) || 3);
}

function showTransportOptions() {
  const mode = safeValue('mode'), box = $('transportOptions');
  if (!box) return;
  if (mode !== 'Own vehicle') { box.classList.add('hidden'); box.innerHTML = ''; updateAmountPreviews(); return; }
  box.classList.remove('hidden');
  const currentKm = getActiveDistanceKm();
  box.innerHTML = `
    <h4 style="margin:0 0 10px">Road trip fuel &amp; toll details</h4>
    <div class="grid">
      <div class="field"><label for="distance">ONE-WAY DISTANCE (KM)</label><input id="distance" type="number" min="1" value="${currentKm || ''}"></div>
      <div class="field"><label for="fuelType">FUEL TYPE</label><select id="fuelType"><option>Petrol</option><option>Diesel</option><option>CNG</option><option>Electric</option></select></div>
      <div class="field"><label for="mileage">MILEAGE (KM / UNIT)</label><input id="mileage" type="number" value="15" min="1"></div>
      <div class="field"><label for="fuelPrice">FUEL PRICE (₹ / UNIT)</label><input id="fuelPrice" type="number" min="1" value="105"></div>
      <div class="field full"><label for="toll">ROUND-TRIP TOLL (₹)</label><input id="toll" type="number" min="0" value="0"><small class="amount-preview" id="roadPreview"></small></div>
    </div>`;
  updateAmountPreviews();
}

async function searchArrival(kind = 'map') {
  let p = safeValue('arrivalPoint').trim();
  const dest = safeValue('to').trim();
  const status = $('arrivalMapStatus');
  if (!status) return;
  if (!p) {
    if (kind === 'hotels' || kind === 'restaurants') { p = dest; if ($('arrivalPoint')) $('arrivalPoint').value = dest; }
    else { status.textContent = 'Type a station, terminal, airport or arrival location first.'; return; }
  }
  if (itineraryGenerated && $('arrivalMap')) $('arrivalMap').classList.remove('hidden');
  const resolvedHubName = await resolveLandmarkViaGemini(p, dest);
  const resolvedQuery = indiaSearchText(resolvedHubName, dest);
  if (kind === 'map') {
    try {
      const loc = await geocode(resolvedQuery);
      const center = [Number(loc.lat), Number(loc.lon)];
      const map = ensureMap('arrival', 'arrivalMap', center, 15);
      if (!map) return;
      L.marker(center).addTo(geoState.markers.arrival).bindPopup(`<b>${esc(resolvedHubName || loc.name || p)}</b>`).openPopup();
      status.textContent = `Redirected to ${resolvedHubName || loc.name || p}.`;
    } catch (e) { status.textContent = 'Unable to locate this point right now.'; }
    return;
  }
  const category = kind === 'hotels' ? 'accommodation.hotel' : 'catering.restaurant';
  try {
    const r = await searchPlacesAround(resolvedQuery, category, 20);
    geoState.places.arrival = r.places;
    ensureMap('arrival', 'arrivalMap', r.center, 14);
    addMapMarkers('arrival', r.places);
    renderPlaceCards('arrivalResults', r.places, kind === 'hotels' ? 'stay' : 'arrival');
    status.textContent = `Showing ${resolvedHubName} · ${r.places.length} nearby ${kind === 'hotels' ? 'hotels' : 'places'}.`;
  } catch (e) { status.textContent = 'No nearby results available.'; }
}

function renderPopularFallbackInExplore(city, cat = '') {
  const resultsEl = $('generalExploreResults');
  const statusEl = $('exploreCategoryPanel');
  const key = normalizeCityKey(city);
  const db = CITY_ATTRACTIONS_DB[key];
  if (!resultsEl) return;

  if (!db) {
    resultsEl.innerHTML = '';
    return;
  }

  const coords = lookupFallbackCoords(key) || [21.1458, 79.0882];
  const entries = cat && db[cat] ? [[cat, db[cat]]] : Object.entries(db);
  const places = [];
  entries.forEach(([cName, names]) => {
    names.forEach(name => {
      const exact = lookupSpotExactCoords(name, key);
      places.push({
        name,
        address: `${key.charAt(0).toUpperCase() + key.slice(1)} · ${cName}`,
        lat: exact ? exact[0] : coords[0],
        lon: exact ? exact[1] : coords[1]
      });
    });
  });

  geoState.places.general = places;
  resultsEl.innerHTML = places.slice(0, 12).map((p, i) =>
    `<article class="explore-place-card"><h4>${esc(p.name)}</h4><p class="muted">${esc(p.address)}</p><button type="button" onclick="addGeneralExplorePlace(${i},this)">+ Add to Trip</button></article>`
  ).join('');
  if (statusEl && !statusEl.innerHTML.trim()) {
    statusEl.innerHTML = `<p class="hint">Showing popular spots in ${esc(city)}.</p>`;
  }
}

function renderExploreCategories() {
  const el = $('exploreCity'), target = $('exploreCategories');
  if (!el || !target) return;
  const city = el.value.trim();
  const icons = {
    'Temples': '🛕', 'Parks': '🌳', 'Malls': '🛍️', 'Historical Places': '🏛️',
    'Nature & Waterfalls': '🏞️', 'Beaches': '🏖️', 'Amusement & Water Parks': '🎢'
  };
  target.innerHTML = categoriesFor(city || '').map(c =>
    `<button type="button" class="explore-category-card" onclick="openExploreCategory('${esc(c)}',this)">
      <span class="explore-category-icon">${icons[c] || '📍'}</span>
      <span class="explore-category-name">${esc(c)}</span>
    </button>`
  ).join('');
  if (city && !hasGeoKey()) renderPopularFallbackInExplore(city);
}

function openExploreCategory(cat, button) {
  const city = safeValue('exploreCity').trim();
  if (!city) { alert('First enter a city, town or village name.'); $('exploreCity')?.focus(); return; }
  document.querySelectorAll('.explore-category-card').forEach(x => x.classList.remove('active'));
  if (button) button.classList.add('active');
  const lookup =
    cat === 'Temples' ? 'religion' : cat === 'Parks' ? 'leisure.park' :
    cat === 'Malls' ? 'commercial.shopping_mall' : cat === 'Historical Places' ? 'tourism.sights' :
    cat === 'Nature & Waterfalls' ? 'natural' : cat === 'Beaches' ? 'beach' : 'entertainment';
  searchGeneralPlaces(city, lookup, cat);
}
/* =========================================================
   EDITABLE CARDS, LIVE BUDGET SUMMARY & SUPABASE (PART 2)
   Updated: Fixed Hotel Add/Replace Click Bug (No Broken Quotes),
            Source/Dest-Only Autocomplete, Live Previews,
            Duplicate Guard (Normalized), Geoapify Name Cleanup,
            RLS Diagnostics, Landmark Transit Hub Search,
            Cross-City Guard + Coords Sanity & Map Refresh,
            Road Distance Route Sync
========================================================= */

const dayPickerState = {};

function ensureParentDropdownVisible(el) {
  let node = el?.parentElement;
  let depth = 0;
  while (node && node !== document.body && depth < 5) {
    const cs = getComputedStyle(node);
    if (cs.overflow === 'hidden' || cs.overflowY === 'hidden') {
      node.style.overflow = 'visible';
    }
    node = node.parentElement;
    depth++;
  }
}

function attachMapboxAutocomplete(input, { onSelect, cityGetter, allowCityOnly = false } = {}) {
  if (!input || input.dataset.mapboxBound === 'true') return;
  input.dataset.mapboxBound = 'true';
  if (!allowCityOnly) return;

  let timer = null;
  let menu = null;

  const closeMenu = () => {
    if (menu) { menu.remove(); menu = null; }
  };

  const renderSuggestions = (items) => {
    closeMenu();
    if (!items.length) return;
    menu = document.createElement('div');
    menu.className = 'mapbox-suggest-menu';
    menu.style.cssText = 'position:absolute;top:100%;left:0;margin-top:4px;z-index:99999;background:#fff;border:1px solid #d0d5dd;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,0.14);max-height:260px;overflow-y:auto;width:' + Math.max(input.offsetWidth, 240) + 'px;';

    items.slice(0, 6).forEach(item => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.style.cssText = 'display:block;width:100%;text-align:left;padding:8px 12px;border:0;background:transparent;cursor:pointer;font-size:13px;';
      btn.innerHTML = `<strong>${esc(item.name)}</strong><br><small style="color:#667085">${esc(item.formatted)}</small>`;
      btn.onmouseenter = () => { btn.style.background = '#f2f4f7'; };
      btn.onmouseleave = () => { btn.style.background = 'transparent'; };
      btn.onclick = () => {
        input.value = item.name;
        closeMenu();
        if (typeof onSelect === 'function') onSelect(item);
      };
      menu.appendChild(btn);
    });

    const parent = input.parentElement || document.body;
    if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
    ensureParentDropdownVisible(input);
    parent.appendChild(menu);
  };

  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) { closeMenu(); return; }
    timer = setTimeout(async () => {
      const cityCtx = typeof cityGetter === 'function' ? cityGetter() : '';
      const items = await fetchMapboxSuggestions(q, cityCtx, { allowCityOnly: true });
      renderSuggestions(items);
    }, 220);
  });

  document.addEventListener('click', (e) => {
    if (menu && !menu.contains(e.target) && e.target !== input) closeMenu();
  });
}

function initializeMapboxInputs() {
  const routeInputs = [
    { id: 'from', city: () => '', onSelect: () => { lastResolvedRouteKey = ''; autoCalculateRouteDistance(); } },
    { id: 'to', city: () => '', onSelect: () => { lastResolvedRouteKey = ''; autoCalculateRouteDistance(); } }
  ];

  routeInputs.forEach(({ id, city, onSelect }) => {
    const el = $(id);
    if (el) attachMapboxAutocomplete(el, { cityGetter: city, onSelect, allowCityOnly: true });
  });
}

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

  if (!show && $('spotFinderBox')) $('spotFinderBox').classList.add('hidden');
}

function getUsedItineraryNames() {
  const city = safeValue('to').trim();
  const set = new Set();
  document.querySelectorAll('#dayExplore .saved-place').forEach(card => {
    const raw = String(card.dataset.name || '').trim().toLowerCase();
    const norm = typeof normalizeSpotKey === 'function' ? normalizeSpotKey(raw, city) : raw;
    if (raw) set.add(raw);
    if (norm) set.add(norm);
  });
  return set;
}

function isDuplicateItinerarySpot(name, city = '') {
  const raw = String(name || '').trim().toLowerCase();
  if (!raw) return false;
  const norm = typeof normalizeSpotKey === 'function' ? normalizeSpotKey(raw, city) : raw;
  const used = getUsedItineraryNames();
  return used.has(raw) || (norm && used.has(norm));
}

function renderDayExplore() {
  const days = tripDaysCount();
  const city = safeValue('to').trim();
  const container = $('dayExplore');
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

  const cats = categoriesFor(city || '');
  let out = '';
  for (let d = 1; d <= days; d++) {
    out += `
      <div class="day-card-shell" id="day-card-${d}">
        <div class="day-heading">
          <h4>Day ${d}${city ? ' &ndash; ' + esc(city) : ''}</h4>
          <span class="badge">Day ${d}</span>
        </div>
        <div id="day-list-${d}"></div>
        <div class="place-form no-print">
          <button type="button" class="secondary" onclick="toggleSpotFinderForDay(${d})">+ Add Location</button>
          <select id="time-${d}">
            <option>Morning</option><option>Afternoon</option><option>Evening</option><option>Night</option>
          </select>
        </div>
      </div>`;
  }

  container.innerHTML = out;
  container.dataset.renderedDays = String(days);

  for (let d = 1; d <= days; d++) {
    dayPickerState[d] = { category: cats[0] || 'Temples', places: [] };
  }

  updateAmountPreviews();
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
  const list = $('day-list-' + day);
  if (!list) return;
  const name = String(place.name || '').trim();
  if (!name) return;

  const prev = list.querySelectorAll('.saved-place');
  const card = document.createElement('div');
  const city = safeValue('to').trim();
  const metroAllowed = hasMetroCity(city);
  const exactCoords = lookupSpotExactCoords(name, city);
  const fallbackCoords = lookupFallbackCoords(city) || [21.1458, 79.0882];
  const candidateLat = Number(place.lat), candidateLon = Number(place.lon);
  const coordsOk = typeof isCoordsReasonableForCity === 'function'
    ? isCoordsReasonableForCity(candidateLat, candidateLon, city)
    : (Number.isFinite(candidateLat) && Number.isFinite(candidateLon));
  const resolvedLat = exactCoords ? exactCoords[0] : (coordsOk ? candidateLat : fallbackCoords[0]);
  const resolvedLon = exactCoords ? exactCoords[1] : (coordsOk ? candidateLon : fallbackCoords[1]);

  const defaultFood = place.foodPerPerson ?? '';
  const defaultLocalAmt = place.localTravelTotal ?? 100;
  const isAdded = Boolean(place.travelAdded ?? place.showTransitByDefault);

  card.className = 'saved-place';
  card.dataset.name = name;
  card.dataset.category = place.category || 'Historical Places';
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
    const previous = prev[prev.length - 1];
    const journey = document.createElement('div');
    journey.className = `journey-panel${isAdded ? '' : ' hidden'}`;
    journey.innerHTML = `
      <b>Ride: ${esc(previous.dataset.name)} &rarr; ${esc(name)}</b>
      <div class="journey-grid" style="margin-top:8px">
        <div>
          <label>MODE</label>
          <select class="local-mode" onchange="applyLocalModeEstimate(this)">
            <option value="Auto / Cab">Auto / Cab</option>
            ${metroAllowed ? '<option value="Metro">Metro</option>' : ''}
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
  const panel = sel.closest('.journey-panel');
  if (!panel) return;
  const amountInput = panel.querySelector('.local-amount');
  const typeSelect = panel.querySelector('.local-type');
  if (!amountInput || !typeSelect) return;

  if (sel.value === 'Walking') { amountInput.value = 0; typeSelect.value = 'ride'; }
  else if (sel.value === 'Local Bus') { amountInput.value = 25; typeSelect.value = 'person'; }
  else if (sel.value === 'Metro') { amountInput.value = 40; typeSelect.value = 'person'; }
  else { amountInput.value = 100; typeSelect.value = 'ride'; }
  updateAmountPreviews();
}

function addExpense() {
  const name = safeValue('expense-name').trim();
  const amount = Number(safeValue('expense-amount'));
  const cat = safeValue('expense-category');
  if (!name || !Number.isFinite(amount) || amount <= 0) { alert('Enter an expense name and valid amount.'); return; }
  otherExpenses += amount;
  otherExpenseRows.push({ name, amount, cat });
  const row = document.createElement('div');
  row.className = 'summary-row';
  row.innerHTML = `<span>${esc(cat)} &middot; ${esc(name)}</span><b>${money(amount)}</b>`;
  $('expense-list')?.appendChild(row);
  $('expense-name').value = '';
  $('expense-amount').value = '';
  updateAmountPreviews();
}

function calculateEstimate() {
  const people = peopleCount();
  let food = 0, local = 0;
  document.querySelectorAll('.saved-place').forEach(c => {
    const foodVal = Number(c.querySelector('.food-input')?.value) || 0;
    const cardFoodTotal = foodVal * people;
    food += cardFoodTotal;
    const foodPrev = c.querySelector('.food-preview');
    if (foodPrev) foodPrev.textContent = `${money(foodVal)} × ${people} = ${money(cardFoodTotal)}`;

    const panel = c.querySelector('.journey-panel:not(.hidden)');
    if (c.dataset.travelAdded === 'true' && panel) {
      const amount = Number(panel.querySelector('.local-amount')?.value) || 0;
      const type = panel.querySelector('.local-type')?.value;
      const rideTotal = amount * (type === 'person' ? people : 1);
      local += rideTotal;
      const localPrev = panel.querySelector('.local-preview');
      if (localPrev) localPrev.textContent = type === 'person' ? `${money(amount)} × ${people} = ${money(rideTotal)}` : `Total: ${money(rideTotal)}`;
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
  if (autoValue > 0 && (inputEl.value === '' || Number(inputEl.value) === prevAuto)) inputEl.value = String(autoValue);
  if (flagName === 'out') lastAutoOutboundFare = autoValue > 0 ? autoValue : null;
  else lastAutoReturnFare = autoValue > 0 ? autoValue : null;
}

function getEffectiveOutboundCost() {
  const people = peopleCount(), mode = safeValue('mode'), km = getActiveDistanceKm();
  if (mode === 'Own vehicle') {
    const dist = Number(safeValue('distance')) || km;
    const mileage = Number(safeValue('mileage')) || 15;
    const price = Number(safeValue('fuelPrice')) || 105;
    const toll = Number(safeValue('toll')) || 0;
    return { perPerson: 0, total: (dist && mileage && price) ? (dist * 2 / mileage) * price + toll : 0, isRoad: true };
  }
  const autoPerPerson = calculateSlabFarePerPerson(mode, km);
  syncAutoFareInput('actualFare', autoPerPerson, 'out');
  const perPerson = Number(safeValue('actualFare')) || 0;
  return { perPerson, total: perPerson * people, isRoad: false };
}

function getEffectiveReturnCost() {
  const people = peopleCount();
  const n = safeValue('returnPeople') === 'same' ? people : Number(safeValue('returnPeople'));
  const returnMode = safeValue('returnMode'), km = getActiveDistanceKm();
  if (returnMode === 'Own vehicle' && safeValue('mode') === 'Own vehicle') return { perPerson: 0, total: 0, includedInRoad: true };
  const autoPerPerson = calculateSlabFarePerPerson(returnMode, km);
  syncAutoFareInput('returnFare', autoPerPerson, 'ret');
  const perPerson = Number(safeValue('returnFare')) || 0;
  return { perPerson, total: perPerson * n, includedInRoad: false };
}

function updateAmountPreviews() {
  const people = peopleCount(), km = getActiveDistanceKm();
  safeText('distanceBadge', `~${km} km`);
  if (!itineraryGenerated) return;

  const outCalc = getEffectiveOutboundCost();
  if ($('outboundPreview')) {
    $('outboundPreview').textContent = outCalc.isRoad
      ? `Round-trip fuel + toll: ${money(outCalc.total)}`
      : (outCalc.total > 0 ? `${money(outCalc.perPerson)} × ${people} = ${money(outCalc.total)}` : 'Cleared / ₹0');
  }

  const retCalc = getEffectiveReturnCost();
  const n = safeValue('returnPeople') === 'same' ? people : Number(safeValue('returnPeople'));
  if ($('returnPreview')) {
    $('returnPreview').textContent = retCalc.includedInRoad
      ? 'Included in round-trip road fuel.'
      : (retCalc.total > 0 ? `${money(retCalc.perPerson)} × ${n} = ${money(retCalc.total)}` : 'Cleared / ₹0');
  }

  updateLiveSummary();
}

function updateLiveSummary() {
  if (!itineraryGenerated) return;
  const from = safeValue('from').trim() || 'Origin', to = safeValue('to').trim() || 'Destination';
  const people = peopleCount(), mode = safeValue('mode'), km = getActiveDistanceKm();
  const going = getEffectiveOutboundCost().total, returnCost = getEffectiveReturnCost().total;
  const hotel = Number(safeValue('hotelAmount')) || 0, extra = calculateEstimate();
  const total = Math.round(going + returnCost + hotel + otherExpenses + extra.food + extra.local);
  const perHead = Math.round(total / Math.max(1, people));

  safeText('livePillSummary', `Total Estimate: ${money(total)}`);
  safeText('livePillPerPerson', `${money(perHead)} / person`);
  currentSummary = { from, to, people, days: safeValue('days'), mode, distanceKm: km, going, returnCost, hotel, other: otherExpenses, food: extra.food, local: extra.local, total };

  const rows = [
    ['Going travel', going], ['Return travel', returnCost], ['Hotel & Stay', hotel],
    ['Food & entry at stops', extra.food], ['Local stop-to-stop rides (added)', extra.local],
    ['Additional expenses', otherExpenses]
  ];
  let html = rows.map(r => `<div class="summary-row"><span>${esc(r[0])}</span><b>${money(r[1])}</b></div>`).join('');
  html += `<div class="summary-row total"><span>Estimated total cost</span><b>${money(total)}</b></div>`;
  if ($('summaryRows')) $('summaryRows').innerHTML = html;
}

function downloadTripPDF() { window.print(); }
function saveProfile() {
  const raw = safeValue('profileName').trim();
  if (!raw) { alert('Please enter your name.'); return; }
  const name = damtourFormatName(raw);
  try { localStorage.setItem('damtour_profile_name', name); } catch (e) {}
  safeText('profileGreeting', 'Hello, ' + name + '!');
  damtourSyncAvatar();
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
  const r = await fetch(url);
  if (!r.ok) throw new Error('Map search failed.');
  return r.json();
}

async function geocode(text) {
  const queryText = indiaSearchText(text);
  const dest = safeValue('to').trim();
  const exact = lookupSpotExactCoords(queryText.split(',')[0], dest);
  if (!hasGeoKey()) {
    if (exact) return { lat: exact[0], lon: exact[1], name: queryText.split(',')[0] };
    const cityCoords = await resolveAnyIndiaCityCoords(text);
    if (cityCoords) return { lat: cityCoords[0], lon: cityCoords[1], name: queryText.split(',')[0] };
    throw new Error('Add your Geoapify API key at the top of Part 1.');
  }
  const u = 'https://api.geoapify.com/v1/geocode/search?text=' + encodeURIComponent(queryText) +
    '&format=json&limit=1&filter=countrycode:in&apiKey=' + encodeURIComponent(GEOAPIFY_API_KEY);
  const d = await geoRequest(u);
  if (!d.results?.length) {
    if (exact) return { lat: exact[0], lon: exact[1], name: queryText.split(',')[0] };
    throw new Error('Location not found in India.');
  }
  const res0 = d.results[0];
  if (dest && typeof isCoordsReasonableForCity === 'function' && !isCoordsReasonableForCity(res0.lat, res0.lon, dest)) {
    const fallback = lookupFallbackCoords(dest);
    if (fallback) return { lat: fallback[0], lon: fallback[1], name: queryText.split(',')[0] };
  }
  return res0;
}

function ensureMap(key, id, center = [20.5937, 78.9629], zoom = 12) {
  if (!window.L || !$(id)) return null;
  if (!geoState.maps[key]) {
    const map = L.map(id).setView(center, zoom);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map);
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
  const layer = geoState.markers[key];
  const map = geoState.maps[key];
  if (!layer) return;
  layer.clearLayers();
  const bounds = [];
  places.forEach(p => {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return;
    bounds.push([p.lat, p.lon]);
    L.marker([p.lat, p.lon]).addTo(layer).bindPopup(`<b>${esc(p.name)}</b><br>${esc(p.address || '')}`);
  });
  if (map && bounds.length > 1) {
    map.fitBounds(bounds, { padding: [24, 24], maxZoom: 15 });
  }
}

function cleanGeoapifyPlaceName(props, fallbackCity = '') {
  const rawName = String(props?.name || '').trim();
  if (rawName && !isNumberedPlaceholderName(rawName)) return rawName;
  const line1 = String(props?.address_line1 || '').trim();
  if (line1 && !isNumberedPlaceholderName(line1)) return line1;
  const formattedFirst = String(props?.formatted || '').split(',')[0].trim();
  if (formattedFirst && !isNumberedPlaceholderName(formattedFirst)) return formattedFirst;
  return fallbackCity ? `${fallbackCity} Spot` : 'Landmark';
}

async function searchPlacesAround(query, categories, limit = 20) {
  const cityLabel = String(safeValue('to') || query || '').trim();
  const resolvedHub = await resolveLandmarkViaGemini(query, cityLabel);
  const loc = await geocode(indiaSearchText(resolvedHub, cityLabel));
  const lat = Number(loc.lat), lon = Number(loc.lon);

  if (!hasGeoKey()) {
    const key = normalizeCityKey(cityLabel);
    const db = CITY_ATTRACTIONS_DB[key] || {};
    const fallbackPlaces = Object.entries(db).flatMap(([cat, names]) =>
      names.map(n => {
        const coords = lookupSpotExactCoords(n, key) || [lat, lon];
        return { name: n, lat: coords[0], lon: coords[1], address: `${resolvedHub} · ${cat}` };
      })
    );
    return { center: [lat, lon], places: fallbackPlaces.slice(0, limit), location: { ...loc, name: resolvedHub } };
  }

  const url = 'https://api.geoapify.com/v2/places?categories=' + encodeURIComponent(categories) +
    '&filter=circle:' + lon + ',' + lat + ',7000&bias=proximity:' + lon + ',' + lat +
    '&limit=' + Math.min(limit, 20) + '&apiKey=' + encodeURIComponent(GEOAPIFY_API_KEY);
  const data = await geoRequest(url);
  const seen = new Set();
  const places = (data.features || [])
    .map(f => ({
      name: cleanGeoapifyPlaceName(f.properties, resolvedHub || cityLabel),
      lat: Number(f.properties?.lat),
      lon: Number(f.properties?.lon),
      address: f.properties?.formatted || ''
    }))
    .filter(p => {
      if (!Number.isFinite(p.lat) || isWrongCitySpot(p.name, cityLabel)) return false;
      const k = typeof normalizeSpotKey === 'function' ? normalizeSpotKey(p.name, cityLabel) : p.name.toLowerCase();
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  return { center: [lat, lon], places, location: { ...loc, name: resolvedHub } };
}

function replaceSelectedHotel(hotelName) {
  const cleanName = String(hotelName || '').trim();
  if (!cleanName) return;
  const hotelInput = $('selectedHotelName');
  if (hotelInput) hotelInput.value = cleanName;
  if (aiPlanState) aiPlanState.hotelName = cleanName;
  const labelEl = $('selectedHotelLabel') || $('hotelNameDisplay');
  if (labelEl) labelEl.textContent = cleanName;
  updateAmountPreviews();
}

function selectHotelFromPool(index, button, bucket = 'stay') {
  const pool = geoState.places[bucket]?.length ? geoState.places[bucket] : (geoState.places.stay || geoState.places.arrival || []);
  const hotel = pool[index];
  if (!hotel) return;
  replaceSelectedHotel(hotel.name);
  document.querySelectorAll('.select-hotel-btn').forEach(btn => {
    btn.textContent = '+ Select Hotel (Replace)';
    btn.disabled = false;
  });
  if (button) {
    button.textContent = 'Selected ✓';
    button.disabled = true;
  }
}

function renderPlaceCards(targetId, places, kind) {
  const target = $(targetId);
  if (!target) return;
  if (!places.length) { target.innerHTML = '<p class="hint">No matching places found.</p>'; return; }
  const bucket = targetId === 'arrivalResults' ? 'arrival' : (kind === 'stay' ? 'stay' : 'trip');
  target.innerHTML = places.slice(0, 12).map((p, i) => `
    <article class="map-place">
      <strong>${esc(p.name)}</strong>
      <p class="muted">${esc(p.address || '')}</p>
      ${kind === 'trip'
        ? `<div class="day-choice"><select class="choose-day">${Array.from({ length: tripDaysCount() }, (_, d) => `<option value="${d + 1}">Day ${d + 1}</option>`).join('')}</select><button type="button" onclick="addGeoPlace(${i},this,'trip')">+ Add to Card</button></div>`
        : (kind === 'stay'
          ? `<div class="day-choice"><button type="button" class="select-hotel-btn" onclick="selectHotelFromPool(${i},this,'${bucket}')">+ Select Hotel (Replace)</button></div>`
          : '')}
    </article>`
  ).join('');
}

async function searchStayPlaces(category) {
  if (!itineraryGenerated) return;
  const area = safeValue('stayArea').trim() || safeValue('to').trim();
  if (!area) return;
  try {
    const r = await searchPlacesAround(area, category, 20);
    geoState.places.stay = r.places;
    const map = ensureMap('stay', 'stayMap', r.center, 15);
    addMapMarkers('stay', r.places);
    if (map && r.places.length) map.setView(r.center, 15);
    renderPlaceCards('stayResults', r.places, 'stay');
  } catch (e) {
    if ($('stayResults')) $('stayResults').innerHTML = `<p class="hint">${esc(e.message)}</p>`;
  }
}

async function searchTripAttractions() {
  if (!itineraryGenerated) return;
  const city = safeValue('to').trim();
  if (!city) return;
  try {
    const r = await searchPlacesAround(city, safeValue('tripExploreCategory'), 20);
    geoState.places.trip = r.places;
    const map = ensureMap('trip', 'tripExploreMap', r.center, 14);
    addMapMarkers('trip', r.places);
    if (map && r.places.length) map.setView(r.center, 14);
    renderPlaceCards('tripExploreResults', r.places, 'trip');
  } catch (e) {
    renderPopularFallbackInExplore(city);
    if ($('tripExploreResults')) $('tripExploreResults').innerHTML = `<p class="hint">${esc(e.message)}</p>`;
  }
}

function addGeoPlace(index, button, bucket = 'trip') {
  const pool = geoState.places[bucket]?.length ? geoState.places[bucket] : (geoState.places.trip || []);
  const p = pool[index];
  if (!p) return;
  const city = safeValue('to').trim();
  if (isWrongCitySpot(p.name, city)) {
    alert('This spot does not match the selected destination city.');
    return;
  }
  const day = Number(button?.closest('.map-place')?.querySelector('.choose-day')?.value) || activeAIDay || 1;
  if (isDuplicateItinerarySpot(p.name, city)) {
    alert('This place is already added to your itinerary.');
    return;
  }
  appendSavedPlace(day, p, safeValue('time-' + day) || 'Morning');
  if (button) { button.textContent = 'Added ✓'; button.disabled = true; }
  if (activeAIDay === day) setTimeout(() => renderAIRouteMap(day), 100);
}

function showFoodNearPlace(button) {
  const place = button.closest('.saved-place');
  if (!place) return;
  const old = place.querySelector('.food-near-panel');
  if (old) { old.remove(); return; }
  const panel = document.createElement('div');
  panel.className = 'food-near-panel';
  panel.innerHTML = '<div class="hint">Searching restaurants...</div>';
  place.appendChild(panel);
  searchPlacesAround(indiaSearchText(place.dataset.name, safeValue('to').trim()), 'catering.restaurant', 6)
    .then(r => { panel.innerHTML = r.places.map(p => `<div class="map-place"><strong>${esc(p.name)}</strong></div>`).join(''); })
    .catch(err => { panel.innerHTML = `<div class="hint">${esc(err.message)}</div>`; });
}

async function searchGeneralPlaces(city, category, label) {
  const status = $('exploreCategoryPanel');
  if (status) status.innerHTML = `<p class="hint">Finding ${esc(label)} in ${esc(city)}…</p>`;
  try {
    const r = await searchPlacesAround(city, category, 20);
    geoState.places.general = r.places;
    ensureMap('general', 'generalExploreMap', r.center, 14);
    addMapMarkers('general', r.places);
    if ($('generalExploreResults')) {
      $('generalExploreResults').innerHTML = r.places.slice(0, 12).map((p, i) =>
        `<article class="explore-place-card"><h4>${esc(p.name)}</h4><p class="muted">${esc(p.address)}</p><button type="button" onclick="addGeneralExplorePlace(${i},this)">+ Add to Trip</button></article>`
      ).join('');
    }
    if (status) status.innerHTML = `<p class="hint">Found ${r.places.length} ${esc(label)} places.</p>`;
  } catch (e) {
    renderPopularFallbackInExplore(city, label);
    if (status) status.innerHTML = `<p class="hint">${esc(e.message)} Showing popular local spots.</p>`;
  }
}

function addGeneralExplorePlace(index, button) {
  const place = geoState.places.general[index];
  if (!place) return;
  const city = safeValue('to').trim();
  if (isWrongCitySpot(place.name, city)) {
    alert('This spot does not match the selected destination city.');
    return;
  }
  if (isDuplicateItinerarySpot(place.name, city)) {
    alert('This place is already added to your itinerary.');
    return;
  }
  itineraryGenerated = true;
  syncGeneratedSectionsVisibility();
  if (!$('day-list-1')) { delete $('dayExplore')?.dataset.renderedDays; renderDayExplore(); }
  appendSavedPlace(1, place, 'Morning');
  if (button) { button.textContent = 'Added ✓'; button.disabled = true; }
  if (activeAIDay === 1) setTimeout(() => renderAIRouteMap(1), 100);
}

function initializePlannerListeners() {
  ['routeDistance', 'actualFare', 'returnFare', 'returnPeople', 'hotelAmount', 'people', 'mode', 'returnMode', 'from', 'to'].forEach(id => {
    const el = $(id);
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
      if (e.target.id === 'from' || e.target.id === 'to') {
        lastResolvedRouteKey = '';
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
      if (e.target.id === 'from' || e.target.id === 'to') {
        lastResolvedRouteKey = '';
        autoCalculateRouteDistance();
      }
    });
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
    throw new Error('Add your Supabase URL and Publishable key at the top of Part 1.');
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
      category: card.dataset.category || '',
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
  if ($('selectedHotelLabel') && $('selectedHotelName')?.value) {
    $('selectedHotelLabel').textContent = $('selectedHotelName').value;
  }
  itineraryGenerated = true;
  triggerGenerationBlur();
  syncGeneratedSectionsVisibility();
  delete $('dayExplore').dataset.renderedDays;
  renderDayExplore();

  const city = safeValue('to').trim();
  (data.days || []).forEach(dayData => {
    const day = Number(dayData.day) || 1;
    (dayData.places || []).forEach(saved => {
      if (isDuplicateItinerarySpot(saved.name, city)) return;
      const opened = Boolean(saved.transitOpen);
      appendSavedPlace(day, {
        name: saved.name, category: saved.category || 'Historical Places', lat: saved.lat || null, lon: saved.lon || null,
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
    const amt = Number(item.amount) || 0;
    otherExpenses += amt;
    otherExpenseRows.push({ name: item.name, amount: amt, cat: item.cat });
    const row = document.createElement('div');
    row.className = 'summary-row';
    row.innerHTML = `<span>${esc(item.cat)} &middot; ${esc(item.name)}</span><b>${money(amt)}</b>`;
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
    const { data, error } = await sb.from('damtour_trips')
      .select('id,user_id,title,trip_data,created_at,updated_at')
      .eq('user_id', damtourSession.user.id)
      .order('updated_at', { ascending: false });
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
  if (!damtourSession?.user?.id) { navigateTo('profile'); alert('Please sign in to save your trip.'); return; }
  try {
    const sb = damtourGetClient();
    const { data: authData, error: authErr } = await sb.auth.getUser();
    const activeUserId = authData?.user?.id;
    if (authErr || !activeUserId) {
      navigateTo('profile');
      alert('Session expired. Please sign in again to save.');
      return;
    }

    const payload = damtourCollectTrip();
    const title = `${safeValue('days') || 'Trip'} to ${safeValue('to').trim() || 'Destination'}`;
    const nowIso = new Date().toISOString();

    const matchedTrip = damtourEditingTripId
      ? damtourHistory.find(t => String(t.id) === String(damtourEditingTripId) && String(t.user_id || activeUserId) === String(activeUserId))
      : null;

    let savedId = null;

    if (matchedTrip) {
      const { data, error } = await sb
        .from('damtour_trips')
        .update({ title, trip_data: payload, updated_at: nowIso })
        .eq('id', matchedTrip.id)
        .eq('user_id', activeUserId)
        .select('id')
        .single();
      if (error) throw error;
      savedId = data?.id || matchedTrip.id;
    } else {
      const { data, error } = await sb
        .from('damtour_trips')
        .insert({
          user_id: activeUserId,
          title,
          trip_data: payload,
          updated_at: nowIso
        })
        .select('id')
        .single();
      if (error) throw error;
      savedId = data?.id;
    }

    damtourEditingTripId = savedId;
    await damtourLoadHistory();
    alert('Trip saved!');
  } catch (e) {
    const msg = String(e?.message || '');
    const code = String(e?.code || '');
    const details = String(e?.details || '');
    if (/row-level security|permission denied|42501/i.test(msg) || code === '42501') {
      alert(`RLS 42501: ${msg} | editingId=${damtourEditingTripId || 'new'} | user=${damtourSession?.user?.id || 'none'}`);
    } else {
      alert(`${msg || 'Could not save trip.'} ${details ? '(' + details + ')' : ''}`);
    }
  }
}

function loadSavedTrip(id) {
  const trip = damtourHistory.find(x => String(x.id) === String(id));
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
    if (String(damtourEditingTripId) === String(id)) damtourEditingTripId = null;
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
  triggerGenerationBlur();
  syncGeneratedSectionsVisibility();
  initializeMapboxInputs();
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
