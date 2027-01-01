/* =========================================================
   DAM TOUR 2.0 – UNIFIED AI + INTERACTIVE CARD STUDIO (PART 1)
   Geoapify-First Search-then-Plan + Groq Itinerary,
   Zero Hardcoded Dummy Names, Strict Deduping,
   Mall Rule Enforcement, Multi-Page Routing & Map Sync
   (Fully Updated — No Dummy Malls, No Duplicate Geoapify Calls,
    Safer Sanitizing & Exact Spot Coordinate Sync)
========================================================= */

const GEOAPIFY_API_KEY = "9b27725a26c642fb9693487e1b184b7c";
const GEOAPIFY_PLACES_PROXY_ENDPOINT = "/api/geoapify-places";
const DAMTOUR_SUPABASE_URL = "https://uvadifidwasijjrgljpv.supabase.co";
const DAMTOUR_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_pFinzW6alfE7hu0_T3q-jg_Jq3iGbcn";
const MAPBOX_PROXY_ENDPOINT = "/api/mapbox-suggest";
const MAPBOX_ROUTE_ENDPOINT = "/api/mapbox-route";

let lastMapboxError = "";

function hasGroqKey() { return true; }
function hasGeminiKey() { return hasGroqKey(); }
function hasGeoKey() { return Boolean(GEOAPIFY_API_KEY && GEOAPIFY_API_KEY.trim() && !GEOAPIFY_API_KEY.startsWith("YOUR_")); }
function hasSupabaseConfig() {
  return Boolean(
    DAMTOUR_SUPABASE_URL && DAMTOUR_SUPABASE_PUBLISHABLE_KEY &&
    !DAMTOUR_SUPABASE_URL.startsWith("YOUR_") &&
    !DAMTOUR_SUPABASE_PUBLISHABLE_KEY.startsWith("YOUR_")
  );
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
function normalizeCityKey(city) {
  return String(city || '').trim().toLowerCase().replace(/\s+/g, ' ');
}
function normalizeSpotKey(name, dest = '') {
  let s = String(name || '').toLowerCase().trim();
  const city = String(dest || '').toLowerCase().trim();
  if (city) s = s.replace(new RegExp(`\\b${city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g'), '');
  return s.replace(/[^a-z0-9]+/g, ' ').trim();
}
function isNumberedPlaceholderName(name) {
  const s = String(name || '').trim();
  return !s
    || /^\d/.test(s)
    || /^(stop|spot|place|temple|mall|day|part|option|version|sample)\s*v?\s*\d+$/i.test(s)
    || /\b(dummy|fallback|placeholder)\b/i.test(s);
}
function isStreetOrRoadName(name) {
  const s = String(name || '').trim();
  if (!s) return false;
  const streetRe = /\b(road|rd|street|st|lane|colony|nagar|sector|cross|junction|circle|marg|highway|nh|bypass|avenue|ave)\b/i;
  const landmarkRe = /\b(mall|temple|mandir|masjid|church|fort|palace|beach|park|garden|zoo|museum|lake|falls|waterfall|dam|bridge|stadium|tower|monument|aquarium|planetarium)\b/i;
  return streetRe.test(s) && !landmarkRe.test(s);
}

const CITY_COORDS_CACHE = {};
const spotGeocodeCache = {};

function lookupFallbackCoords(cityName) {
  const key = normalizeCityKey(cityName);
  return key && CITY_COORDS_CACHE[key] ? CITY_COORDS_CACHE[key] : null;
}
function isCoordsReasonableForCity(lat, lon, cityName, maxKm = 120) {
  if (!isValidLatLon(lat, lon)) return false;
  const base = lookupFallbackCoords(cityName);
  if (!base) return true;
  return haversineRawKm(base[0], base[1], Number(lat), Number(lon)) <= maxKm;
}
function orderStopsGeographically(stops = []) {
  const slots = ['Morning', 'Afternoon', 'Evening'];
  return (Array.isArray(stops) ? stops : []).map((st, idx) => ({
    ...st,
    time: st?.time || slots[idx] || 'Evening'
  }));
}
function isWrongCitySpot() { return false; }
function lookupSpotExactCoords(spotName, cityName) {
  const cacheKey = `${String(spotName || '').trim().toLowerCase()}|${normalizeCityKey(cityName)}`;
  return spotGeocodeCache[cacheKey] || null;
}

async function resolveExactSpotCoordsAsync(spotName, cityName) {
  const cacheKey = `${String(spotName || '').trim().toLowerCase()}|${normalizeCityKey(cityName)}`;
  if (spotGeocodeCache[cacheKey]) return spotGeocodeCache[cacheKey];
  const cityCoords = await resolveAnyIndiaCityCoords(cityName);
  const queryText = indiaSearchText(spotName, cityName);

  if (hasGeoKey()) {
    try {
      const bias = cityCoords ? `&bias=proximity:${cityCoords[1]},${cityCoords[0]}` : '';
      const url = `https://api.geoapify.com/v1/geocode/search?text=${encodeURIComponent(queryText)}&filter=countrycode:in${bias}&limit=1&apiKey=${encodeURIComponent(GEOAPIFY_API_KEY)}`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        const feat = data?.features?.[0];
        const lon = Number(feat?.geometry?.coordinates?.[0]);
        const lat = Number(feat?.geometry?.coordinates?.[1]);
        if (isValidLatLon(lat, lon)) {
          spotGeocodeCache[cacheKey] = [lat, lon];
          return [lat, lon];
        }
      }
    } catch (e) {}
  }

  const hits = await fetchMapboxSuggestions(queryText, cityCoords ? `${cityCoords[1]},${cityCoords[0]}` : '');
  const first = hits.find(h => isValidLatLon(h.lat, h.lon));
  if (first) {
    const pair = [Number(first.lat), Number(first.lon)];
    spotGeocodeCache[cacheKey] = pair;
    return pair;
  }
  return cityCoords;
}

async function fetchGroqExplorePlaces(city, categoryLabel = '') {
  const cleanCity = String(city || '').trim();
  if (!cleanCity) return null;
  const cleanCat = String(categoryLabel || '').trim();
  const queryPhrase = cleanCat && cleanCat !== 'Popular Places'
    ? `${cleanCat} ${cleanCity}`
    : `${cleanCity}`;

  const prompt = `Search query: "${queryPhrase}, India".
List real, famous, well-known places belonging strictly to ${cleanCity}, India for "${cleanCat || 'Popular Places'}".
Do NOT include places from other cities or towns.
No default/dummy/placeholder names, no duplicates.
Return only famous tourist attractions, never streets, roads or localities.
Return ONLY valid JSON array:
[
  { "name": "Exact Place Name", "address": "Area/locality in ${cleanCity}", "category": "${cleanCat || 'Popular Places'}" }
]`;
  try {
    const res = await fetch('/api/generate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt })
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error('Groq Explore /api/generate failed:', res.status, errText);
      return null;
    }
    const data = await res.json();
    const rawText = String(
      data?.text || data?.choices?.[0]?.message?.content || data?.raw?.choices?.[0]?.message?.content || ''
    ).trim();
    const cleaned = rawText.replace(/^```(?:json)?\s*|\s*```$/gi, '');
    const match = cleaned.match(/\[[\s\S]*\]/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]);
    if (!Array.isArray(parsed) || !parsed.length) return null;

    const cityCoords = await resolveAnyIndiaCityCoords(cleanCity);
    const seen = new Set();
    const uniqueItems = parsed.filter(item => {
      const name = String(item?.name || '').trim();
      if (!name || isNumberedPlaceholderName(name) || isStreetOrRoadName(name)) return false;
      const key = normalizeSpotKey(name, cleanCity);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 20);

    const resolvedPlaces = await Promise.all(uniqueItems.map(async item => {
      const name = String(item.name).trim();
      const resolved = await resolveExactSpotCoordsAsync(name, cleanCity).catch(() => null);
      const lat = resolved ? resolved[0] : cityCoords?.[0];
      const lon = resolved ? resolved[1] : cityCoords?.[1];
      if (!isValidLatLon(lat, lon)) return null;
      return {
        name,
        lat: Number(Number(lat).toFixed(5)),
        lon: Number(Number(lon).toFixed(5)),
        address: String(item?.address || cleanCity).trim(),
        category: String(item?.category || cleanCat || 'Popular Places').trim()
      };
    }));
    const places = resolvedPlaces.filter(Boolean);
    return places.length ? { center: cityCoords || [places[0].lat, places[0].lon], places } : null;
  } catch (e) {
    console.warn('Groq Explore fallback to Geoapify:', e);
    return null;
  }
}

async function fetchGeminiExplorePlaces(city, categoryLabel = '') {
  return fetchGroqExplorePlaces(city, categoryLabel);
}

async function fetchGeoapifyPopularSpots(dest, limit = 40) {
  const cityCoords = await resolveAnyIndiaCityCoords(dest);
  if (!cityCoords) return [];
  const [lat, lon] = cityCoords;
  const categories = [
    'tourism.attraction',
    'tourism.sights',
    'heritage',
    'religion',
    'commercial.shopping_mall',
    'leisure.park',
    'entertainment.amusement_park',
    'entertainment.theme_park',
    'natural',
    'beach'
  ].join(',');
  const safeLimit = Math.min(Math.max(limit, 25), 50);

  try {
    let features = [];
    if (hasGeoKey()) {
      const url = `https://api.geoapify.com/v2/places?categories=${encodeURIComponent(categories)}&filter=circle:${lon},${lat},20000&bias=proximity:${lon},${lat}&limit=${safeLimit}&apiKey=${encodeURIComponent(GEOAPIFY_API_KEY)}`;
      const res = await fetch(url);
      if (res.ok) { const data = await res.json(); features = Array.isArray(data?.features) ? data.features : []; }
    } else {
      const res = await fetch(`${GEOAPIFY_PLACES_PROXY_ENDPOINT}?city=${encodeURIComponent(dest)}&lat=${lat}&lon=${lon}&categories=${encodeURIComponent(categories)}&limit=${safeLimit}`);
      if (res.ok) { const data = await res.json(); features = Array.isArray(data?.features) ? data.features : []; }
    }
    const seen = new Set(), spots = [];
    for (const f of features) {
      const p = f?.properties || {};
      const name = String(p.name || '').trim();
      const sLat = Number(p.lat ?? f?.geometry?.coordinates?.[1]);
      const sLon = Number(p.lon ?? f?.geometry?.coordinates?.[0]);
      if (!name || isNumberedPlaceholderName(name) || isStreetOrRoadName(name) || !isValidLatLon(sLat, sLon)) continue;
      const key = normalizeSpotKey(name, dest);
      if (!key || seen.has(key)) continue;
      seen.add(key);

      const catList = Array.isArray(p.categories) ? p.categories.join(',') : '';
      let category = 'Historical Places';
      if (/shopping_mall/i.test(catList) || /\bmall\b/i.test(name)) category = 'Malls';
      else if (/amusement_park|theme_park/i.test(catList)) category = 'Amusement & Water Parks';
      else if (/park/i.test(catList)) category = 'Parks';
      else if (/religion/i.test(catList)) category = 'Temples';
      else if (/beach/i.test(catList)) category = 'Beaches';
      else if (/natural/i.test(catList)) category = 'Nature & Waterfalls';

      const meta = categoryData[category] || { cost: 150 };
      const spotObj = {
        name,
        category,
        lat: Number(sLat.toFixed(5)),
        lon: Number(sLon.toFixed(5)),
        hasExactCoords: true,
        entryPerPerson: meta.cost,
        foodPerPerson: 150,
        localTravelTotal: 100
      };
      spotGeocodeCache[`${name.toLowerCase()}|${normalizeCityKey(dest)}`] = [spotObj.lat, spotObj.lon];
      spots.push(spotObj);
      if (spots.length >= safeLimit) break;
    }
    return spots;
  } catch (e) { return []; }
}

function getRequiredMallCount(days) {
  const d = Math.max(1, Number(days) || 1);
  return d >= 4 ? 2 : 1;
}

function ensureMallRuleOnDayPlans(dayPlans, dest, geoSpots = []) {
  if (!Array.isArray(dayPlans) || !dayPlans.length) return dayPlans;
  const requiredMalls = getRequiredMallCount(dayPlans.length);
  const mallCandidates = (Array.isArray(geoSpots) ? geoSpots : []).filter(s =>
    (/mall/i.test(String(s?.category || '')) || /\bmall\b/i.test(String(s?.name || ''))) &&
    isValidLatLon(s?.lat, s?.lon)
  );
  if (!mallCandidates.length) {
    return dayPlans.map(dp => ({ ...dp, stops: orderStopsGeographically(dp.stops || []) }));
  }

  const usedKeys = new Set();
  dayPlans.forEach(dp => {
    (dp.stops || []).forEach(st => {
      const k = normalizeSpotKey(st?.name, dest);
      if (k) usedKeys.add(k);
    });
  });

  const seenMallDays = new Set();
  dayPlans.forEach((dp, dIdx) => {
    if (!Array.isArray(dp.stops)) dp.stops = [];
    const hasMallHere = dp.stops.some(st => /mall/i.test(String(st?.category || '')) || /\bmall\b/i.test(String(st?.name || '')));
    if (hasMallHere) {
      if (seenMallDays.has(dIdx)) {
        dp.stops = dp.stops.filter(st => !(/mall/i.test(String(st?.category || '')) || /\bmall\b/i.test(String(st?.name || ''))));
      } else {
        seenMallDays.add(dIdx);
      }
    }
  });

  let mallCount = seenMallDays.size;
  let candIdx = 0;

  const targetDays = requiredMalls === 1
    ? [Math.floor(dayPlans.length / 2)]
    : [Math.max(0, Math.min(dayPlans.length - 2, 1)), dayPlans.length - 1];

  for (const targetIdx of targetDays) {
    if (mallCount >= requiredMalls) break;
    const dp = dayPlans[targetIdx];
    if (!dp || seenMallDays.has(targetIdx)) continue;

    while (candIdx < mallCandidates.length) {
      const c = mallCandidates[candIdx++];
      const k = normalizeSpotKey(c.name, dest);
      if (k && !usedKeys.has(k)) {
        usedKeys.add(k);
        const mallStop = {
          name: c.name,
          category: 'Malls',
          time: 'Afternoon',
          lat: Number(Number(c.lat).toFixed(5)),
          lon: Number(Number(c.lon).toFixed(5)),
          hasExactCoords: true,
          entryPerPerson: categoryData.Malls.cost,
          foodPerPerson: 220,
          localTravelTotal: 120
        };
        if (!Array.isArray(dp.stops)) dp.stops = [];
        if (dp.stops.length >= 3) dp.stops[1] = mallStop;
        else dp.stops.push(mallStop);
        seenMallDays.add(targetIdx);
        mallCount = seenMallDays.size;
        break;
      }
    }
  }

  return dayPlans.map(dp => ({ ...dp, stops: orderStopsGeographically(dp.stops || []) }));
}

function sanitizeDayPlans(rawPlans, dest, startDateStr, geoSpots = []) {
  const baseCoords = lookupFallbackCoords(dest) || [20.5937, 78.9629];
  const usedNames = new Set();
  const slots = ['Morning', 'Afternoon', 'Evening'];
  let poolIdx = 0;

  const plans = rawPlans.map((dp, dIdx) => {
    const dayNum = dp.day || (dIdx + 1);
    const stops = [];
    const rawStops = Array.isArray(dp.stops) ? dp.stops.slice(0, 3) : [];
    const targetCount = Math.max(rawStops.length, geoSpots.length ? 3 : rawStops.length);

    for (let sIdx = 0; sIdx < targetCount; sIdx++) {
      const st = rawStops[sIdx] || {};
      let rawName = String(st?.name || '').trim();
      let normKey = normalizeSpotKey(rawName, dest);
      let cat = String(st?.category || 'Historical Places').trim();
      let stLat = Number(st?.lat), stLon = Number(st?.lon);
      let hasExactCoords = isCoordsReasonableForCity(stLat, stLon, dest);

      const matchedGeo = normKey
        ? geoSpots.find(g => normalizeSpotKey(g.name, dest) === normKey)
        : null;
      if (matchedGeo && isValidLatLon(matchedGeo.lat, matchedGeo.lon)) {
        stLat = matchedGeo.lat;
        stLon = matchedGeo.lon;
        hasExactCoords = true;
        cat = matchedGeo.category || cat;
      }

      const invalidOrDup = !rawName || isNumberedPlaceholderName(rawName) || isStreetOrRoadName(rawName) || !normKey || usedNames.has(normKey);
      if (invalidOrDup) {
        let picked = null;
        while (poolIdx < geoSpots.length) {
          const candidate = geoSpots[poolIdx++];
          const cKey = normalizeSpotKey(candidate.name, dest);
          if (cKey && !usedNames.has(cKey)) {
            picked = candidate;
            break;
          }
        }
        if (picked) {
          rawName = picked.name;
          normKey = normalizeSpotKey(picked.name, dest);
          cat = picked.category || cat;
          stLat = picked.lat;
          stLon = picked.lon;
          hasExactCoords = true;
        }
      }

      if (!rawName || isNumberedPlaceholderName(rawName) || !normKey || usedNames.has(normKey)) continue;
      usedNames.add(normKey);
      const meta = categoryData[cat] || { cost: 150 };
      stops.push({
        name: rawName,
        category: cat,
        time: st?.time || slots[sIdx] || 'Morning',
        lat: Number((hasExactCoords ? stLat : baseCoords[0]).toFixed(5)),
        lon: Number((hasExactCoords ? stLon : baseCoords[1]).toFixed(5)),
        hasExactCoords,
        entryPerPerson: Number(st?.entryPerPerson) || meta.cost,
        foodPerPerson: Number(st?.foodPerPerson) || (sIdx === 1 ? 180 : 120),
        localTravelTotal: Number(st?.localTravelTotal) || (sIdx === 0 ? 0 : 100)
      });
    }
    return { day: dayNum, dateLabel: formatDayDate(startDateStr, dayNum), stops: orderStopsGeographically(stops) };
  });

  return ensureMallRuleOnDayPlans(plans, dest, geoSpots);
}

async function fetchGroqItinerary(source, dest, days, pax, cats, startDateStr) {
  const destCoords = await resolveAnyIndiaCityCoords(dest);
  if (destCoords) CITY_COORDS_CACHE[normalizeCityKey(dest)] = destCoords;
  const metroAllowed = hasMetroCity(dest), beachAllowed = isCoastal(dest);
  const railAllowed = hasRailwayStationCity(source) && hasRailwayStationCity(dest);
  const minMalls = getRequiredMallCount(days);

  // Step 1: Fetch verified popular spots from Geoapify first
  const geoSpots = await fetchGeoapifyPopularSpots(dest, Math.max(30, days * 8));
  const spotsContext = geoSpots.length
    ? geoSpots.map(s => `- ${s.name} (${s.category})`).join('\n')
    : `Pre-fetched list is empty. You MUST use only the most famous, real tourist attractions in ${dest}, India (iconic beaches, temples, hills, parks, museums, and real shopping malls).`;

  const selectedCats = Array.isArray(cats) && cats.length ? cats.join(', ') : 'mixed';

  // Step 2: Pipe Geoapify spots to Groq to assemble balanced daily itinerary
  const prompt = `Plan a ${days}-day tourist itinerary inside ${dest}, India for ${pax} travellers going from ${source} to ${dest}.

VERIFIED POPULAR PLACES FROM GEOAPIFY:
${spotsContext}

STRICT RULES:
1. Use ONLY popular tourist attractions from the verified list above whenever available (never invent streets, roads, colonies, or localities).
2. Include AT LEAST 3 popular stops per day (Morning, Afternoon, Evening).
3. Preferred categories: ${selectedCats} (also mix categories naturally across days: historical places, temples, parks, ${beachAllowed ? 'beaches, ' : ''}amusement parks, and shopping malls).
4. MALL RULE: Include at least ${minMalls} shopping mall(s)${days >= 4 ? ' on DIFFERENT days' : ''}, preferably in the Afternoon/Evening slot.
5. No duplicate places across the trip, no dummy/placeholder/numbered names.
Beach stops allowed: ${beachAllowed ? 'yes' : 'NO'}.
Metro local transit allowed: ${metroAllowed ? 'yes' : 'NO'}.
Direct rail transit assumed available: ${railAllowed ? 'yes' : 'NO'}.
Return ONLY valid JSON array (no markdown):
[
  {
    "day": 1,
    "stops": [
      { "name": "Exact Place Name", "category": "Category", "time": "Morning", "entryPerPerson": 100, "foodPerPerson": 150, "localTravelTotal": 120 }
    ]
  }
]`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 20000);

  let parsed = null;
  try {
    const res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt }),
      signal: controller.signal
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error('Groq Itinerary /api/generate failed:', res.status, errText);
      return null;
    }
    const data = await res.json();
    const rawText = String(
      data?.text || data?.choices?.[0]?.message?.content || data?.raw?.choices?.[0]?.message?.content || ''
    ).trim();
    const cleaned = rawText.replace(/^```(?:json)?\s*|\s*```$/gi, '');
    const match = cleaned.match(/\[[\s\S]*\]/);
    if (!match) {
      console.error('Groq Itinerary JSON array not found:', rawText);
      return null;
    }
    parsed = JSON.parse(match[0]);
  } catch (e) {
    console.error('Groq Itinerary parse/fetch failed:', e);
    return null;
  } finally {
    clearTimeout(timeoutId);
  }

  if (!Array.isArray(parsed) || !parsed.length) return null;

  const sanitized = sanitizeDayPlans(parsed, dest, startDateStr, geoSpots);
  const seenKeys = new Set();
  for (const dp of sanitized) {
    const uniqueStops = [];
    for (const st of dp.stops) {
      const k = normalizeSpotKey(st.name, dest);
      if (!k || seenKeys.has(k)) continue;
      seenKeys.add(k);
      uniqueStops.push(st);
    }
    await Promise.all(uniqueStops.map(async st => {
      if (!st.hasExactCoords) {
        const matched = geoSpots.find(g => normalizeSpotKey(g.name, dest) === normalizeSpotKey(st.name, dest));
        if (matched && isValidLatLon(matched.lat, matched.lon)) {
          st.lat = matched.lat; st.lon = matched.lon; st.hasExactCoords = true;
        } else {
          const resolved = await resolveExactSpotCoordsAsync(st.name, dest).catch(() => null);
          if (resolved) {
            st.lat = Number(resolved[0].toFixed(5));
            st.lon = Number(resolved[1].toFixed(5));
            st.hasExactCoords = true;
          }
        }
      }
    }));
    dp.stops = orderStopsGeographically(uniqueStops);
  }
  return ensureMallRuleOnDayPlans(sanitized, dest, geoSpots);
}

async function fetchGeminiItinerary(source, dest, days, pax, cats, startDateStr) {
  return fetchGroqItinerary(source, dest, days, pax, cats, startDateStr);
}

async function buildGeoapifyItinerary(dest, days, startDateStr) {
  const geoSpots = await fetchGeoapifyPopularSpots(dest, Math.max(12, days * 4));
  const dayPlans = [], used = new Set();
  let idx = 0;
  for (let d = 1; d <= days; d++) {
    const stops = [], slots = ['Morning', 'Afternoon', 'Evening'];
    for (let s = 0; s < 3 && idx < geoSpots.length; s++) {
      while (idx < geoSpots.length) {
        const spot = geoSpots[idx++];
        const key = normalizeSpotKey(spot.name, dest);
        if (!key || used.has(key)) continue;
        used.add(key);
        stops.push({ ...spot, time: slots[s] || 'Morning' });
        break;
      }
    }
    dayPlans.push({ day: d, dateLabel: formatDayDate(startDateStr, d), stops: orderStopsGeographically(stops) });
  }
  return ensureMallRuleOnDayPlans(dayPlans, dest, geoSpots);
}

async function fetchCitySuggestions(query) {
  const q = String(query || '').trim();
  if (q.length < 2) return [];
  lastMapboxError = "";
  const params = new URLSearchParams({ q, types: 'place,locality', country: 'IN' });
  try {
    const res = await fetch(`${MAPBOX_PROXY_ENDPOINT}?${params.toString()}`);
    if (!res.ok) return [];
    const data = await res.json();
    const rawItems = Array.isArray(data) ? data : (data?.suggestions || data?.features || data?.results || data?.data || []);
    return rawItems.map(item => {
      const center = item.center || item.geometry?.coordinates;
      return { name: item.text || item.name || item.place_name?.split(',')[0] || q, formatted: item.place_name || item.formatted || q, lat: Number(center?.[1] ?? item.lat), lon: Number(center?.[0] ?? item.lon) };
    }).filter(x => x && x.name && isValidLatLon(x.lat, x.lon));
  } catch (e) { return []; }
}

async function fetchMapboxSuggestions(query, cityContext = '', options = {}) {
  const q = String(query || '').trim();
  if (q.length < 2) return [];
  if (options?.allowCityOnly) return fetchCitySuggestions(q);
  const params = new URLSearchParams({ q, country: 'IN' });
  if (cityContext) params.set('proximity', cityContext);
  try {
    const res = await fetch(`${MAPBOX_PROXY_ENDPOINT}?${params.toString()}`);
    if (!res.ok) return [];
    const data = await res.json();
    const rawItems = Array.isArray(data) ? data : (data?.suggestions || data?.features || data?.results || data?.data || []);
    return rawItems.map(item => {
      const center = item.center || item.geometry?.coordinates;
      return { name: item.text || item.name || item.place_name?.split(',')[0] || q, formatted: item.place_name || item.formatted || q, lat: Number(center?.[1] ?? item.lat), lon: Number(center?.[0] ?? item.lon) };
    }).filter(x => x && x.name && isValidLatLon(x.lat, x.lon));
  } catch (e) { return []; }
}

async function fetchMapboxRouteCoords(pointsLatLon) {
  if (!Array.isArray(pointsLatLon) || pointsLatLon.length < 2) return null;
  try {
    const coordsParam = pointsLatLon.map(([lat, lon]) => `${lon},${lat}`).join(';');
    const res = await fetch(`${MAPBOX_ROUTE_ENDPOINT}?coords=${encodeURIComponent(coordsParam)}`);
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data?.coordsLatLon) && data.coordsLatLon.length >= 2 ? data.coordsLatLon : null;
  } catch (e) { return null; }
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

async function resolveAnyIndiaCityCoords(cityName) {
  const clean = String(cityName || '').trim();
  if (!clean) return null;
  const key = normalizeCityKey(clean);
  if (CITY_COORDS_CACHE[key]) return CITY_COORDS_CACHE[key];
  if (hasGeoKey()) {
    try {
      const q = encodeURIComponent(`${clean}, India`);
      const res = await fetch(`https://api.geoapify.com/v1/geocode/search?text=${q}&filter=countrycode:in&limit=1&apiKey=${encodeURIComponent(GEOAPIFY_API_KEY)}`);
      if (res.ok) {
        const data = await res.json();
        const feat = data?.features?.[0];
        const lon = Number(feat?.geometry?.coordinates?.[0]), lat = Number(feat?.geometry?.coordinates?.[1]);
        if (isValidLatLon(lat, lon)) { CITY_COORDS_CACHE[key] = [lat, lon]; return [lat, lon]; }
      }
    } catch (e) {}
  }
  const hits = await fetchCitySuggestions(clean);
  if (hits[0] && isValidLatLon(hits[0].lat, hits[0].lon)) {
    const pair = [Number(hits[0].lat), Number(hits[0].lon)];
    CITY_COORDS_CACHE[key] = pair;
    return pair;
  }
  return null;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  return Math.round(haversineRawKm(lat1, lon1, lat2, lon2) * 1.22);
}

const $ = id => document.getElementById(id);
const MIN_SELECTED_CATEGORIES = 0;

let otherExpenses = 0, otherExpenseRows = [], currentSummary = null;
let estimatedDistanceKm = 0, lastResolvedRouteKey = '';
let lastAutoOutboundFare = null, lastAutoReturnFare = null;
let userEditedOutboundFare = false, userEditedReturnFare = false;
let clearedOutboundFare = false, clearedReturnFare = false;
let aiPlanState = null, activeAIDay = 1, itineraryGenerated = false;
let damtourSession = null, damtourRestoringTrip = false;

const geoState = { maps: {}, markers: {}, places: { stay: [], trip: [], general: [], arrival: [] }, selectedDayPlaces: {} };
const categoryData = {
  "Temples": { terms: "famous temples", slot: "Morning", cost: 100 },
  "Parks": { terms: "public parks and gardens", slot: "Evening", cost: 60 },
  "Malls": { terms: "shopping malls", slot: "Evening", cost: 500 },
  "Historical Places": { terms: "famous historical places forts monuments", slot: "Morning", cost: 150 },
  "Nature & Waterfalls": { terms: "nature places waterfalls viewpoints", slot: "Afternoon", cost: 200 },
  "Beaches": { terms: "famous beaches", slot: "Evening", cost: 50 },
  "Amusement & Water Parks": { terms: "amusement parks water parks theme parks", slot: "Afternoon", cost: 900 }
};

function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function money(n) { return '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN'); }
function indiaSearchText(place, city = '') {
  const p = String(place || '').trim(), c = String(city || '').trim();
  let q = p || c;
  if (c && q && !q.toLowerCase().includes(c.toLowerCase())) q = `${q}, ${c}`;
  if (q && !/\bindia\b/i.test(q)) q = `${q}, India`;
  return q || 'India';
}
function safeValue(id, fallback = '') { return $(id)?.value ?? fallback; }
function safeText(id, value) { const el = $(id); if (el) el.textContent = value; }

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
  if (!box.classList.contains('hidden')) setTimeout(() => window.resizeMap?.('trip'), 150);
}
function toggleSpotFinderForDay(dayNum) {
  if (!itineraryGenerated) return;
  const box = $('spotFinderBox');
  if (!box) return;
  box.classList.remove('hidden');
  document.querySelectorAll('#spotFinderBox .choose-day').forEach(sel => { sel.value = String(dayNum); });
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  setTimeout(() => window.resizeMap?.('trip'), 150);
}
function damtourFormatName(rawName) {
  return String(rawName || '').trim().split(/\s+/).filter(Boolean).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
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

const PAGE_TO_SCREEN = {
  'index.html': 'homeScreen',
  'trip-planner.html': 'tripScreen',
  'explore.html': 'exploreScreen',
  'saved-trips.html': 'historyScreen',
  'profile.html': 'profileScreen'
};
const ROUTE_MAP = {
  home: 'homeScreen', trip: 'tripScreen', ai: 'tripScreen',
  explore: 'exploreScreen', history: 'historyScreen', saved: 'historyScreen', profile: 'profileScreen'
};
const SCREEN_TO_ROUTE = {
  homeScreen: 'home', tripScreen: 'trip', exploreScreen: 'explore', historyScreen: 'saved', profileScreen: 'profile'
};

function getCurrentPageFile() {
  const path = window.location.pathname || '';
  const file = path.split('/').pop() || 'index.html';
  return PAGE_TO_SCREEN[file] ? file : 'trip-planner.html';
}

function updateDynamicSEO(canonicalRoute, skipPush = false) {
  const file = getCurrentPageFile();
  const params = new URLSearchParams(window.location.search);
  const fromVal = safeValue('from').trim();
  const toVal = safeValue('to').trim();
  const daysVal = safeValue('days').trim();
  if (file === 'trip-planner.html') {
    if (toVal) params.set('dest', toVal);
    if (fromVal) params.set('from', fromVal);
    if (daysVal) params.set('days', daysVal.replace(/\s+/g, '-').toLowerCase());
    document.title = (fromVal && toVal) ? `${fromVal} to ${toVal} Tour Plan | DAM Tour` : 'AI Trip Planner | Day-Wise Route & Budget Estimator';
    if (!skipPush) {
      const nextSearch = params.toString() ? `?${params.toString()}` : '';
      if ((window.location.search || '') !== nextSearch) {
        window.history.replaceState({ route: canonicalRoute }, document.title, file + nextSearch);
      }
    }
  }
}

function navigateTo(route, skipPush = false) {
  const targetMap = {
    home: 'index.html', trip: 'trip-planner.html', ai: 'trip-planner.html',
    explore: 'explore.html', history: 'saved-trips.html', saved: 'saved-trips.html', profile: 'profile.html'
  };
  const targetFile = targetMap[String(route || 'home').toLowerCase()] || 'index.html';
  if (getCurrentPageFile() !== targetFile) {
    window.location.href = targetFile;
    return;
  }
  showScreen(PAGE_TO_SCREEN[targetFile]);
  updateDynamicSEO(route, skipPush);
}

function handleRouteFromURL() {
  const params = new URLSearchParams(window.location.search);
  const from = params.get('from'), to = params.get('to') || params.get('dest');
  if (from && $('from')) $('from').value = from;
  if (to && $('to')) $('to').value = to;
  const currentScreen = PAGE_TO_SCREEN[getCurrentPageFile()] || 'homeScreen';
  showScreen(currentScreen);
  if (from && to && currentScreen === 'tripScreen') autoCalculateRouteDistance();
}

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  $(id)?.classList.add('active');
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.screen === id));
  if (id === 'tripScreen' && !damtourRestoringTrip) {
    window.syncGeneratedSectionsVisibility?.();
    if (itineraryGenerated) {
      window.renderDayExplore?.();
      renderAIDayTabsAndMap();
      window.updateLiveSummary?.();
    }
  }
  if (id === 'exploreScreen') renderExploreCategories();
  if (id === 'profileScreen') window.loadProfile?.();
  if (id === 'historyScreen' && damtourSession?.user) window.damtourLoadHistory?.();
}

function startFromHome() {
  const v = safeValue('homeDestination').trim();
  if (!v) { alert('Please enter a destination.'); return; }
  window.location.href = 'trip-planner.html?dest=' + encodeURIComponent(v);
}
function chooseCity(c) {
  window.location.href = 'trip-planner.html?dest=' + encodeURIComponent(c);
}
function toggleAICategory(btn) {
  if (!btn) return;
  const activeChips = document.querySelectorAll('#aiCategoryChips .ai-chip.active');
  if (!btn.classList.contains('active') && activeChips.length >= 5) { alert('You can pick up to 5 categories at a time.'); return; }
  btn.classList.toggle('active');
}
function getSelectedAICategories() {
  return Array.from(document.querySelectorAll('#aiCategoryChips .ai-chip.active')).map(b => b.dataset.cat).filter(Boolean).slice(0, 5);
}
function hasMinimumCategoriesSelected() { return true; }
function formatDayDate(startDateStr, dayOffset) {
  if (!startDateStr) return '';
  const d = new Date(startDateStr + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return '';
  d.setDate(d.getDate() + (dayOffset - 1));
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}
function getStayDaysCount() { return Math.max(1, tripDaysCount()); }
function pickAvailableMode(preferredMode, source, dest, distKm) {
  const m = String(preferredMode || '').toLowerCase();
  if (m.includes('flight') && !(hasAirportCity(source) && hasAirportCity(dest) && distKm >= 350)) {
    return hasRailwayStationCity(source) && hasRailwayStationCity(dest) ? 'Train' : 'Bus';
  }
  if (m.includes('train') && !(hasRailwayStationCity(source) && hasRailwayStationCity(dest))) return 'Bus';
  return preferredMode || 'Train';
}

async function generateAITripPlan(silent = false) {
  const source = safeValue('from').trim() || 'Kakinada';
  const dest = safeValue('to').trim();
  const startDate = safeValue('aiStartDate').trim();
  const pax = peopleCount(), days = tripDaysCount();
  if (!dest) { if (!silent) alert('Please enter a destination city.'); return; }

  const demoCats = getSelectedAICategories();
  const genBtn = $('generateTripBtn');
  const prevBtnText = genBtn ? genBtn.innerHTML : '';
  if (genBtn && !silent) { genBtn.disabled = true; genBtn.textContent = 'Generating itinerary...'; }

  clearedOutboundFare = clearedReturnFare = userEditedOutboundFare = userEditedReturnFare = false;
  itineraryGenerated = true;
  triggerGenerationBlur();
  window.syncGeneratedSectionsVisibility?.();

  let dayPlans = null;
  if (hasGroqKey()) {
    try { dayPlans = await fetchGroqItinerary(source, dest, days, pax, demoCats, startDate); }
    catch (err) { console.warn('Groq fallback to Geoapify:', err); }
  }
  if (!dayPlans || !dayPlans.some(dp => dp.stops.length)) {
    dayPlans = await buildGeoapifyItinerary(dest, days, startDate);
  }

  const [c1, c2] = await Promise.all([resolveAnyIndiaCityCoords(source), resolveAnyIndiaCityCoords(dest)]);
  const roadKm = await fetchRoadDistanceKm(c1, c2);
  const distKm = roadKm || estimatedDistanceKm || 220;
  estimatedDistanceKm = distKm;

  const effectiveOutboundMode = pickAvailableMode(safeValue('mode'), source, dest, distKm);
  const effectiveReturnMode = pickAvailableMode(safeValue('returnMode'), dest, source, distKm);
  const outboundPerPerson = calculateSlabFarePerPerson(effectiveOutboundMode, distKm);
  const returnPerPerson = calculateSlabFarePerPerson(effectiveReturnMode, distKm);
  const stayDays = getStayDaysCount();
  const rooms = Math.max(1, Math.ceil(pax / 2));
  const hotelName = `${dest} Stay (${stayDays} Day${stayDays > 1 ? 's' : ''})`;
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
    window.renderDayExplore?.();
    dayPlans.forEach(dp => {
      const list = $('day-list-' + dp.day);
      if (!list) return;
      list.innerHTML = '';
      dp.stops.forEach(st => {
        if (isValidLatLon(st.lat, st.lon)) {
          spotGeocodeCache[`${String(st.name || '').trim().toLowerCase()}|${normalizeCityKey(dest)}`] = [Number(st.lat), Number(st.lon)];
        }
        window.appendSavedPlace?.(dp.day, {
          name: st.name, lat: st.lat, lon: st.lon, formatted: dest,
          foodPerPerson: st.foodPerPerson, localTravelTotal: st.localTravelTotal || 100,
          showTransitByDefault: false, travelAdded: false
        }, st.time);
      });
    });
  }

  activeAIDay = 1;
  renderAIDayTabsAndMap();
  window.updateAmountPreviews?.();
  updateDynamicSEO('trip', false);

  if (genBtn && !silent) { genBtn.disabled = false; genBtn.innerHTML = prevBtnText; }
  if (!silent) setTimeout(() => scrollToSection('itinerarySection'), 120);
}

function renderAIDayTabsAndMap() {
  const tabsEl = $('aiDayTabs'), mapEl = $('aiRouteMap');
  if (!tabsEl || !aiPlanState || !itineraryGenerated) return;
  tabsEl.innerHTML = aiPlanState.dayPlans.map(dp =>
    `<button type="button" class="ai-day-tab ${dp.day === activeAIDay ? 'active' : ''}" onclick="selectAIDay(${dp.day})">Day ${dp.day}${dp.dateLabel ? ' · ' + esc(dp.dateLabel) : ''}</button>`
  ).join('');
  if (mapEl) { mapEl.classList.remove('hidden'); setTimeout(() => renderAIRouteMap(activeAIDay), 120); }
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
      return cards.map(card => {
        const name = card.dataset.name || dest || 'Stop', time = card.dataset.time || 'Morning';
        const exact = lookupSpotExactCoords(name, dest);
        let lat = exact ? exact[0] : Number(card.dataset.lat), lon = exact ? exact[1] : Number(card.dataset.lon);
        if (!isValidLatLon(lat, lon)) { const fallback = lookupFallbackCoords(dest); lat = fallback?.[0]; lon = fallback?.[1]; }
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
  await Promise.all(stops.map(async st => {
    if (!isValidLatLon(st.lat, st.lon)) {
      const resolved = await resolveExactSpotCoordsAsync(st.name, dest).catch(() => null);
      if (resolved) {
        st.lat = resolved[0]; st.lon = resolved[1];
        if (st.card) { st.card.dataset.lat = String(resolved[0]); st.card.dataset.lon = String(resolved[1]); }
      }
    }
  }));
  const coords = stops.filter(s => isValidLatLon(s.lat, s.lon)).map(s => [s.lat, s.lon]);
  const center = coords[0] || (await resolveAnyIndiaCityCoords(dest)) || [20.5937, 78.9629];
  const map = window.ensureMap?.('aiRoute', 'aiRouteMap', center, 13);
  const layer = geoState.markers?.aiRoute;
  if (!map || !layer) return;
  layer.clearLayers?.();
  coords.forEach((pt, idx) => { const stop = stops[idx]; L.marker(pt).addTo(layer).bindPopup(`<b>${idx + 1}. ${esc(stop.name)}</b><br>${esc(stop.time)}`); });
  if (coords.length > 1) {
    const routed = await fetchMapboxRouteCoords(coords);
    const lineCoords = routed || coords;
    L.polyline(lineCoords, { color: '#1e3a34', weight: 4, dashArray: routed ? undefined : '6,6' }).addTo(layer);
    map.fitBounds(lineCoords, { padding: [28, 28] });
  } else if (coords.length === 1) { map.setView(coords[0], 14); }
  setTimeout(() => window.resizeMap?.('aiRoute'), 100);
}

async function autoCalculateRouteDistance() {
  const from = safeValue('from').trim(), to = safeValue('to').trim();
  if (!from || !to) return;
  const routeKey = `${from.toLowerCase()}|${to.toLowerCase()}`;
  if (routeKey === lastResolvedRouteKey && estimatedDistanceKm > 0) { window.updateAmountPreviews?.(); return; }
  try {
    const [c1, c2] = await Promise.all([resolveAnyIndiaCityCoords(from), resolveAnyIndiaCityCoords(to)]);
    if (c1 && c2) {
      const km = await fetchRoadDistanceKm(c1, c2);
      estimatedDistanceKm = km; lastResolvedRouteKey = routeKey;
      if ($('routeDistance')) $('routeDistance').value = km;
      safeText('distanceBadge', `~${km} km`);
      window.updateAmountPreviews?.();
    }
  } catch (e) {}
}
function getActiveDistanceKm() { return Number(safeValue('routeDistance')) || Number(safeValue('distance')) || estimatedDistanceKm || 0; }
function calculateSlabFarePerPerson(mode, distanceKm) {
  const km = Number(distanceKm) || 0;
  if (km <= 0) return 0;
  const m = String(mode || '').toLowerCase();
  if (m.includes('train')) return Math.max(120, Math.round((120 + Math.min(km, 250) * 0.9 + Math.max(0, km - 250) * 0.55) / 10) * 10);
  if (m.includes('bus')) return Math.max(150, Math.round((100 + Math.min(km, 200) * 1.35 + Math.max(0, km - 200) * 0.95) / 50) * 50);
  if (m.includes('flight')) return Math.round((1600 + Math.min(km, 600) * 4.2 + Math.max(0, km - 600) * 2.4) / 100) * 100;
  return calculateSlabFarePerPerson('train', km);
}
function peopleCount() { const v = safeValue('people', '2'); return v.includes('6+') ? 6 : (parseInt(v) || 2); }
function tripDaysCount() { return Math.max(1, parseInt(safeValue('days')) || 3); }

function showTransportOptions() {
  const mode = safeValue('mode'), box = $('transportOptions');
  if (!box) return;
  if (mode !== 'Own vehicle') { box.classList.add('hidden'); box.innerHTML = ''; window.updateAmountPreviews?.(); return; }
  box.classList.remove('hidden');
  const currentKm = getActiveDistanceKm();
  box.innerHTML = `<h4 style="margin:0 0 10px">Road trip fuel &amp; toll details</h4><div class="grid"><div class="field"><label for="distance">ONE-WAY DISTANCE (KM)</label><input id="distance" type="number" min="1" value="${currentKm || ''}"></div><div class="field"><label for="fuelType">FUEL TYPE</label><select id="fuelType"><option>Petrol</option><option>Diesel</option><option>CNG</option><option>Electric</option></select></div><div class="field"><label for="mileage">MILEAGE (KM / UNIT)</label><input id="mileage" type="number" value="15" min="1"></div><div class="field"><label for="fuelPrice">FUEL PRICE (₹ / UNIT)</label><input id="fuelPrice" type="number" min="1" value="105"></div><div class="field full"><label for="toll">ROUND-TRIP TOLL (₹)</label><input id="toll" type="number" min="0" value="0"><small class="amount-preview" id="roadPreview"></small></div></div>`;
  window.updateAmountPreviews?.();
}

async function searchArrival(kind = 'map') {
  let p = safeValue('arrivalPoint').trim();
  const dest = safeValue('to').trim(), status = $('arrivalMapStatus');
  if (!status) return;
  if (!p) {
    if (kind === 'hotels' || kind === 'restaurants') { p = dest; if ($('arrivalPoint')) $('arrivalPoint').value = dest; }
    else { status.textContent = 'Type a station, terminal, airport or arrival location first.'; return; }
  }
  if (itineraryGenerated && $('arrivalMap')) $('arrivalMap').classList.remove('hidden');
  const resolvedQuery = indiaSearchText(p, dest);
  if (kind === 'map') {
    try {
      const loc = await window.geocode?.(resolvedQuery), center = [Number(loc.lat), Number(loc.lon)];
      const map = window.ensureMap?.('arrival', 'arrivalMap', center, 15);
      if (!map) return;
      L.marker(center).addTo(geoState.markers.arrival).bindPopup(`<b>${esc(loc.name || p)}</b>`).openPopup();
      status.textContent = `Showing ${loc.name || p}.`;
    } catch (e) { status.textContent = 'Unable to locate this point right now.'; }
    return;
  }
  const category = kind === 'hotels' ? 'accommodation.hotel' : 'catering.restaurant';
  try {
    const r = await window.searchPlacesAround?.(resolvedQuery, category, 20);
    if (!r) return;
    geoState.places.arrival = r.places;
    window.ensureMap?.('arrival', 'arrivalMap', r.center, 14);
    window.addMapMarkers?.('arrival', r.places);
    window.renderPlaceCards?.('arrivalResults', r.places, kind === 'hotels' ? 'stay' : 'arrival');
    status.textContent = `Showing ${r.places.length} nearby ${kind === 'hotels' ? 'hotels' : 'places'}.`;
  } catch (e) { status.textContent = 'No nearby results available.'; }
}

function renderPopularFallbackInExplore() { const resultsEl = $('generalExploreResults'); if (resultsEl) resultsEl.innerHTML = ''; }
function renderExploreCategories() {
  const el = $('exploreCity'), target = $('exploreCategories');
  if (!el || !target) return;
  const city = el.value.trim();
  const catsHtml = categoriesFor(city || '').map(c =>
    `<button type="button" class="explore-category-card" onclick="openExploreCategory('${esc(c)}',this)"><span class="explore-category-name">${esc(c)}</span></button>`
  ).join('');
  const genBtnHtml = `<button type="button" class="explore-category-card generate-cta" onclick="generateFromExplore()"><span class="explore-category-name">Generate Itinerary</span></button>`;
  target.innerHTML = catsHtml + genBtnHtml;
}
function generateFromExplore() {
  const city = safeValue('exploreCity').trim();
  if (!city) { alert('First enter a city, town or village name.'); $('exploreCity')?.focus(); return; }
  window.location.href = 'trip-planner.html?dest=' + encodeURIComponent(city);
}
function searchExploreCity() {
  const city = safeValue('exploreCity').trim();
  if (!city) { alert('First enter a city, town or village name.'); $('exploreCity')?.focus(); return; }
  document.querySelectorAll('.explore-category-card').forEach(x => x.classList.remove('active'));
  window.searchGeneralPlaces?.(city, 'tourism.attraction,tourism.sights,religion,commercial.shopping_mall,leisure.park,natural', 'Popular Places');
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
  window.searchGeneralPlaces?.(city, lookup, cat);
}
function triggerGenerationBlur() {
  document.querySelectorAll('.preview-blur-target, #heroPreviewImg').forEach(img => {
    img.classList.remove('is-blurred');
    img.style.filter = 'none';
    img.onerror = function() { this.style.display = 'none'; };
  });
}

Object.assign(window, {
  hasGroqKey, hasGeminiKey, hasGeoKey, hasSupabaseConfig,
  isCoastal, hasAmusement, hasMetroCity, hasAirportCity, hasRailwayStationCity,
  categoriesFor, filterAllowedCategories, haversineRawKm, isValidLatLon,
  normalizeCityKey, normalizeSpotKey, isNumberedPlaceholderName, isStreetOrRoadName,
  lookupFallbackCoords, isCoordsReasonableForCity, orderStopsGeographically,
  isWrongCitySpot, lookupSpotExactCoords, resolveExactSpotCoordsAsync,
  fetchGroqExplorePlaces, fetchGeminiExplorePlaces, fetchGeoapifyPopularSpots,
  getRequiredMallCount, ensureMallRuleOnDayPlans, sanitizeDayPlans,
  fetchGroqItinerary, fetchGeminiItinerary, buildGeoapifyItinerary, fetchCitySuggestions,
  fetchMapboxSuggestions, fetchMapboxRouteCoords, fetchRoadDistanceKm,
  resolveAnyIndiaCityCoords, haversineKm, esc, money, indiaSearchText,
  safeValue, safeText, scrollToSection, toggleSpotFinder, toggleSpotFinderForDay,
  damtourFormatName, damtourInitials, damtourSyncAvatar, getCurrentPageFile,
  updateDynamicSEO, navigateTo, handleRouteFromURL, showScreen,
  startFromHome, chooseCity, toggleAICategory, getSelectedAICategories,
  hasMinimumCategoriesSelected, formatDayDate, getStayDaysCount,
  pickAvailableMode, generateAITripPlan, renderAIDayTabsAndMap,
  selectAIDay, getLiveDayStopsForMap, renderAIRouteMap,
  autoCalculateRouteDistance, getActiveDistanceKm, calculateSlabFarePerPerson,
  peopleCount, tripDaysCount, showTransportOptions, searchArrival,
  renderPopularFallbackInExplore, renderExploreCategories,
  generateFromExplore, searchExploreCity, openExploreCategory,
  triggerGenerationBlur
});

document.addEventListener('DOMContentLoaded', () => {
  handleRouteFromURL();
  renderExploreCategories();
  $('from')?.addEventListener('change', autoCalculateRouteDistance);
  $('to')?.addEventListener('change', autoCalculateRouteDistance);
  $('mode')?.addEventListener('change', showTransportOptions);
  $('exploreCity')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); searchExploreCity(); }
  });
});
/* =========================================================
   EDITABLE CARDS, LIVE BUDGET SUMMARY & SUPABASE (PART 2)
   No Dummy DB Fallbacks, Geoapify + Groq Explore Sync,
   Normalized Duplicate Guard, Live Map Sync, Menu Auth & Toast
   (Fully Updated — Synced with Part 1 Spot Coords & Clean Map Layers)
========================================================= */

const dayPickerState = {};
let activeHotelManagerTab = 'hotels';

function ensureDamCleanCardStyles() {
  if (document.getElementById('damCleanCardStyles')) return;
  const style = document.createElement('style');
  style.id = 'damCleanCardStyles';
  style.textContent = `
    .dam-clean-shell { display:flex; flex-direction:column; gap:10px; margin-top:10px; }
    .dam-clean-item { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:12px 14px; background:#fff; border:1px solid #e5e7eb; border-radius:12px; }
    .dam-clean-item.is-active { border-color:#1e3a34; background:#f3f7f6; }
    .dam-clean-meta { display:flex; flex-direction:column; gap:2px; min-width:0; }
    .dam-clean-title { font-size:14px; font-weight:600; color:#111827; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .dam-clean-sub { font-size:12px; color:#6b7280; }
    .dam-clean-action { flex-shrink:0; padding:6px 12px; font-size:12px; font-weight:600; border-radius:8px; }
  `;
  document.head.appendChild(style);
}

function showToast(message, type = 'info') {
  const text = String(message || '').trim();
  if (!text) return;
  let host = document.getElementById('damtourToastHost');
  if (!host) {
    host = document.createElement('div');
    host.id = 'damtourToastHost';
    host.style.cssText = 'position:fixed;right:16px;bottom:84px;z-index:9999;display:flex;flex-direction:column;gap:8px;max-width:340px;pointer-events:none;';
    document.body.appendChild(host);
  }
  const el = document.createElement('div');
  el.className = `damtour-toast damtour-toast-${type}`;
  el.textContent = text;
  el.style.cssText = 'background:#1e3a34;color:#fff;padding:10px 14px;border-radius:10px;font-size:14px;box-shadow:0 8px 24px rgba(0,0,0,.18);opacity:0;transform:translateY(8px);transition:all .2s ease;pointer-events:auto;';
  if (type === 'error') el.style.background = '#7f1d1d';
  host.appendChild(el);
  requestAnimationFrame(() => { el.style.opacity = '1'; el.style.transform = 'translateY(0)'; });
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    setTimeout(() => el.remove(), 220);
  }, 2800);
}

function ensureParentDropdownVisible(el) {
  let node = el?.parentElement, depth = 0;
  while (node && node !== document.body && depth < 5) {
    const cs = getComputedStyle(node);
    if (cs.overflow === 'hidden' || cs.overflowY === 'hidden') node.style.overflow = 'visible';
    node = node.parentElement; depth++;
  }
}

function attachMapboxAutocomplete(input, { onSelect, cityGetter, allowCityOnly = false } = {}) {
  if (!input || input.dataset.mapboxBound === 'true') return;
  input.dataset.mapboxBound = 'true';
  if (!allowCityOnly) return;

  let timer = null, menu = null;
  const closeMenu = () => { if (menu) { menu.remove(); menu = null; } };
  const renderSuggestions = (items) => {
    closeMenu();
    if (!items.length) return;
    menu = document.createElement('div');
    menu.className = 'mapbox-suggest-menu';
    menu.style.width = Math.max(input.offsetWidth, 240) + 'px';
    items.slice(0, 6).forEach(item => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.innerHTML = `<strong>${esc(item.name)}</strong><br><small>${esc(item.formatted)}</small>`;
      btn.onclick = () => { input.value = item.name; closeMenu(); if (typeof onSelect === 'function') onSelect(item); };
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
      renderSuggestions(await fetchMapboxSuggestions(q, cityCtx, { allowCityOnly: true }));
    }, 220);
  });
  document.addEventListener('click', (e) => { if (menu && !menu.contains(e.target) && e.target !== input) closeMenu(); });
}

function initializeMapboxInputs() {
  [
    { id: 'from', city: () => '', onSelect: () => { lastResolvedRouteKey = ''; autoCalculateRouteDistance(); } },
    { id: 'to', city: () => '', onSelect: () => { lastResolvedRouteKey = ''; autoCalculateRouteDistance(); } }
  ].forEach(({ id, city, onSelect }) => {
    const el = $(id);
    if (el) attachMapboxAutocomplete(el, { cityGetter: city, onSelect, allowCityOnly: true });
  });
}

function syncGeneratedSectionsVisibility() {
  const show = Boolean(itineraryGenerated);
  ['generatedOutputsContainer', 'liveBudgetPill', 'jumpToCardsBtn', 'dayExplore', 'aiDayTabs', 'aiRouteMap', 'arrivalMap', 'stayMap', 'tripExploreMap', 'aiBudgetBanner', 'hotelManagerSection'].forEach(id => {
    const el = $(id);
    if (!el) return;
    if (id === 'generatedOutputsContainer' || id === 'liveBudgetPill' || id === 'jumpToCardsBtn') { el.classList.toggle('hidden', !show); el.style.display = show ? '' : 'none'; }
    else if (id === 'aiDayTabs') { el.classList.toggle('hidden', !show); if (!show) el.innerHTML = ''; }
    else if (id === 'aiBudgetBanner') { if (!show) { el.classList.add('hidden'); el.style.display = 'none'; } else { el.style.display = ''; } }
    else { el.classList.toggle('hidden', !show); }
  });
  if (!show && $('spotFinderBox')) $('spotFinderBox').classList.add('hidden');
  if (show) ensureHotelManagerUI();
}

function shortPlaceLabel(rawName, fallback = 'Place') {
  const firstPart = String(rawName || '').split(',')[0].trim();
  return firstPart || fallback;
}

function ensureHotelManagerUI() {
  if (!itineraryGenerated || getCurrentPageFile() !== 'trip-planner.html') return;
  ensureDamCleanCardStyles();
  let host = $('hotelManagerSection');
  if (!host) {
    const anchor = $('summaryRows')?.closest('.card') || $('arrivalMap')?.closest('.card') || $('generatedOutputsContainer');
    if (!anchor || !anchor.parentElement) return;
    host = document.createElement('section');
    host.id = 'hotelManagerSection';
    host.className = 'day-card-shell hotel-manager-card';
    host.innerHTML = `
      <div class="day-heading">
        <h3>Stays</h3>
        <span class="badge" id="hotelManagerCurrentBadge">${esc(shortPlaceLabel(safeValue('selectedHotelName') || aiPlanState?.hotelName || 'Stay', 'Stay'))}</span>
      </div>
      <div class="hotel-search-bar">
        <input id="hotelSearchCityInput" type="text" placeholder="City or arrival point">
        <button type="button" id="findHotelsBtn" onclick="findHotelsForTrip()">Find Hotels</button>
      </div>
      <div class="hotel-tabs" role="tablist">
        <button type="button" class="secondary hotel-tab-btn active" data-hotel-tab="hotels" onclick="switchHotelManagerTab('hotels')">Hotels</button>
        <button type="button" class="secondary hotel-tab-btn" data-hotel-tab="food" onclick="switchHotelManagerTab('food')">Food</button>
        <button type="button" class="secondary hotel-tab-btn" data-hotel-tab="arrival" onclick="switchHotelManagerTab('arrival')">Arrival</button>
      </div>
      <div id="hotelManagerStatus" class="hint">Tap Find Hotels to load stays.</div>
      <div id="hotelManagerMap" class="hotel-manager-map"></div>
      <div id="hotelManagerTableWrap" class="table-responsive"></div>
    `;
    anchor.parentElement.insertBefore(host, anchor);
  }
  const dest = safeValue('to').trim() || aiPlanState?.dest || '';
  if ($('hotelSearchCityInput') && !safeValue('hotelSearchCityInput').trim() && dest) {
    $('hotelSearchCityInput').value = dest;
  }
  safeText('hotelManagerCurrentBadge', shortPlaceLabel(safeValue('selectedHotelName') || aiPlanState?.hotelName || 'Stay', 'Stay'));
  renderHotelManagerTabContent();
}

function switchHotelManagerTab(tab) {
  activeHotelManagerTab = tab || 'hotels';
  document.querySelectorAll('#hotelManagerSection .hotel-tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.hotelTab === activeHotelManagerTab);
  });
  renderHotelManagerTabContent();
}

function estimateHotelStayPrice(index = 0) {
  const nights = getStayDaysCount();
  const rooms = Math.max(1, Math.ceil(peopleCount() / 2));
  const basePerNight = 1500 + (index % 5) * 450;
  return basePerNight * nights * rooms;
}

function renderHotelManagerTabContent() {
  ensureDamCleanCardStyles();
  const wrap = $('hotelManagerTableWrap');
  const status = $('hotelManagerStatus');
  if (!wrap) return;
  const city = safeValue('hotelSearchCityInput').trim() || safeValue('to').trim() || 'Destination';
  const arrivalPoint = safeValue('arrivalPoint').trim() || `${city} Station`;

  if (activeHotelManagerTab === 'arrival') {
    if (status) status.textContent = shortPlaceLabel(arrivalPoint, city);
    wrap.innerHTML = `<div class="dam-clean-shell"><div class="dam-clean-item"><div class="dam-clean-meta"><strong class="dam-clean-title">${esc(shortPlaceLabel(arrivalPoint, city))}</strong><span class="dam-clean-sub">Arrival Point</span></div><button type="button" class="secondary dam-clean-action" onclick="focusArrivalOnHotelMap()">Locate</button></div></div>`;
    focusArrivalOnHotelMap();
    return;
  }

  const bucket = activeHotelManagerTab === 'food' ? 'arrival' : 'stay';
  const list = (geoState.places[bucket]?.length ? geoState.places[bucket] : []).slice(0, 10);
  if (!list.length) {
    wrap.innerHTML = `<p class="hint">Tap Find Hotels to load options in ${esc(city)}.</p>`;
    return;
  }

  if (activeHotelManagerTab === 'food') {
    if (status) status.textContent = `${list.length} nearby places`;
    wrap.innerHTML = `<div class="dam-clean-shell">${list.map((p, i) => `<div class="dam-clean-item"><div class="dam-clean-meta"><strong class="dam-clean-title">${esc(shortPlaceLabel(p.name, city))}</strong><span class="dam-clean-sub">${esc(shortPlaceLabel(p.address, city))}</span></div><span class="badge">${money(180 + (i % 4) * 70)}</span></div>`).join('')}</div>`;
    const map = ensureMap('hotelMgr', 'hotelManagerMap', [list[0].lat, list[0].lon], 14);
    if (map) addMapMarkers('hotelMgr', list);
    return;
  }

  const currentHotel = safeValue('selectedHotelName') || aiPlanState?.hotelName || '';
  if (status) status.textContent = `${list.length} stays in ${city}`;
  wrap.innerHTML = `<div class="dam-clean-shell">${list.map((h, i) => {
    const price = estimateHotelStayPrice(i);
    const label = shortPlaceLabel(h.name, city);
    const isCurrent = currentHotel === h.name || currentHotel === label;
    return `<div class="dam-clean-item ${isCurrent ? 'is-active' : ''}"><div class="dam-clean-meta"><strong class="dam-clean-title">${esc(label)}</strong><span class="dam-clean-sub">${money(price)}</span></div><button type="button" class="dam-clean-action" ${isCurrent ? 'disabled' : ''} onclick="replaceSelectedHotelWithPrice(${i}, '${bucket}')">${isCurrent ? 'Selected' : '+ Replace'}</button></div>`;
  }).join('')}</div>`;

  const center = isValidLatLon(list[0].lat, list[0].lon) ? [list[0].lat, list[0].lon] : [20.5937, 78.9629];
  const map = ensureMap('hotelMgr', 'hotelManagerMap', center, 14);
  if (map) addMapMarkers('hotelMgr', list);
}

async function focusArrivalOnHotelMap() {
  const city = safeValue('hotelSearchCityInput').trim() || safeValue('to').trim();
  const point = safeValue('arrivalPoint').trim() || city;
  if (!point) return;
  try {
    const loc = await geocode(indiaSearchText(point, city));
    const center = [Number(loc.lat), Number(loc.lon)];
    const map = ensureMap('hotelMgr', 'hotelManagerMap', center, 14);
    if (map && geoState.markers.hotelMgr) {
      L.marker(center).addTo(geoState.markers.hotelMgr).bindPopup(`<b>${esc(loc.name || point)}</b>`).openPopup();
    }
  } catch (e) {}
}

async function findHotelsForTrip() {
  if (!itineraryGenerated) return;
  ensureHotelManagerUI();
  const city = safeValue('hotelSearchCityInput').trim() || safeValue('to').trim();
  if (!city) { showToast('Enter a city to search hotels.', 'error'); return; }
  const status = $('hotelManagerStatus');
  if (status) status.textContent = `Searching ${city}...`;
  try {
    const [hotelsRes, foodRes] = await Promise.all([
      searchPlacesAround(city, 'accommodation.hotel', 12),
      searchPlacesAround(city, 'catering.restaurant', 10).catch(() => ({ places: [] }))
    ]);
    geoState.places.stay = hotelsRes.places || [];
    geoState.places.arrival = foodRes.places || [];
    if ($('stayArea')) $('stayArea').value = city;
    renderPlaceCards('stayResults', geoState.places.stay, 'stay');
    renderHotelManagerTabContent();
    showToast(`Loaded ${geoState.places.stay.length} hotels.`);
  } catch (e) {
    if (status) status.textContent = e.message || 'Could not load hotels right now.';
  }
}

function replaceSelectedHotelWithPrice(index, bucket = 'stay') {
  const pool = geoState.places[bucket] || geoState.places.stay || [];
  const hotel = pool[index];
  if (!hotel) return;
  const price = estimateHotelStayPrice(index);
  const label = shortPlaceLabel(hotel.name, 'Hotel');
  if ($('hotelAmount')) $('hotelAmount').value = String(price);
  if (aiPlanState) aiPlanState.stayTotal = price;
  replaceSelectedHotel(label);
  renderHotelManagerTabContent();
  showToast(`Replaced stay with ${label} (${money(price)}).`);
}

function getUsedItineraryNames() {
  const city = safeValue('to').trim(), set = new Set();
  document.querySelectorAll('#dayExplore .saved-place').forEach(card => {
    const raw = String(card.dataset.name || '').trim().toLowerCase();
    const norm = normalizeSpotKey(raw, city);
    if (raw) set.add(raw);
    if (norm) set.add(norm);
  });
  return set;
}
function isDuplicateItinerarySpot(name, city = '') {
  const raw = String(name || '').trim().toLowerCase();
  if (!raw) return false;
  const norm = normalizeSpotKey(raw, city), used = getUsedItineraryNames();
  return used.has(raw) || (norm && used.has(norm));
}

function renderDayExplore() {
  const days = tripDaysCount(), city = safeValue('to').trim(), container = $('dayExplore');
  if (!container) return;
  if (!itineraryGenerated) { container.classList.add('hidden'); container.innerHTML = ''; delete container.dataset.renderedDays; syncGeneratedSectionsVisibility(); return; }
  container.classList.remove('hidden');
  if (container.dataset.renderedDays === String(days) && $('day-list-1')) { updateAmountPreviews(); return; }
  const cats = categoriesFor(city || '');
  let out = '';
  for (let d = 1; d <= days; d++) {
    out += `<div class="day-card-shell" id="day-card-${d}"><div class="day-heading"><h4>Day ${d}${city ? ' &ndash; ' + esc(city) : ''}</h4><span class="badge">Day ${d}</span></div><div id="day-list-${d}"></div><div class="place-form no-print"><button type="button" class="secondary" onclick="toggleSpotFinderForDay(${d})">+ Add</button><select id="time-${d}"><option>Morning</option><option>Afternoon</option><option>Evening</option><option>Night</option></select></div></div>`;
  }
  container.innerHTML = out;
  container.dataset.renderedDays = String(days);
  for (let d = 1; d <= days; d++) dayPickerState[d] = { category: cats[0] || 'Temples', places: [] };
  updateAmountPreviews();
}

function toggleCardTransitPanel(btn) {
  if (!itineraryGenerated) return;
  const card = btn?.closest('.saved-place'), panel = card?.querySelector('.journey-panel');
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
  const name = shortPlaceLabel(place.name, '');
  if (!name || isNumberedPlaceholderName(name)) return;
  const prev = list.querySelectorAll('.saved-place'), card = document.createElement('div');
  const city = safeValue('to').trim(), metroAllowed = hasMetroCity(city);
  const exactCoords = lookupSpotExactCoords(name, city), fallbackCoords = lookupFallbackCoords(city);
  const candidateLat = Number(place.lat), candidateLon = Number(place.lon), coordsOk = isValidLatLon(candidateLat, candidateLon);
  if (coordsOk && typeof spotGeocodeCache === 'object') {
    spotGeocodeCache[`${name.toLowerCase()}|${normalizeCityKey(city)}`] = [candidateLat, candidateLon];
  }
  const resolvedLat = exactCoords ? exactCoords[0] : (coordsOk ? candidateLat : (fallbackCoords?.[0] ?? ''));
  const resolvedLon = exactCoords ? exactCoords[1] : (coordsOk ? candidateLon : (fallbackCoords?.[1] ?? ''));
  const defaultFood = place.foodPerPerson ?? '', defaultLocalAmt = place.localTravelTotal ?? 100;
  const isAdded = Boolean(place.travelAdded ?? place.showTransitByDefault);

  card.className = 'saved-place';
  card.dataset.name = name; card.dataset.category = place.category || 'Historical Places'; card.dataset.time = time || 'Morning';
  card.dataset.lat = resolvedLat; card.dataset.lon = resolvedLon; card.dataset.travelAdded = isAdded ? 'true' : 'false';

  card.innerHTML = `<div class="saved-place-header"><strong>${esc(name)}</strong><span class="badge">${esc(time || 'Morning')}</span></div><div class="place-links no-print"><button type="button" class="secondary" onclick="showFoodNearPlace(this)">Food</button>${prev.length ? `<button type="button" class="secondary" onclick="toggleCardTransitPanel(this)">${isAdded ? 'Hide Travel' : '+ Travel'}</button>` : ''}<button type="button" class="secondary" onclick="this.closest('.saved-place').remove();updateAmountPreviews();renderAIRouteMap(${day})">Remove</button></div><div class="meal-panel"><b>Food &amp; entry / person (₹)</b><div class="meal-grid"><div><input class="food-input" type="number" min="0" value="${defaultFood}" placeholder="0" oninput="updateAmountPreviews()"><small class="amount-preview food-preview"></small></div></div></div>`;

  if (prev.length) {
    const previous = prev[prev.length - 1], journey = document.createElement('div');
    journey.className = `journey-panel${isAdded ? '' : ' hidden'}`;
    journey.innerHTML = `<b>${esc(previous.dataset.name)} &rarr; ${esc(name)}</b><div class="journey-grid" style="margin-top:8px"><div><select class="local-mode" onchange="applyLocalModeEstimate(this)"><option value="Auto / Cab">Auto / Cab</option>${metroAllowed ? '<option value="Metro">Metro</option>' : ''}<option value="Local Bus">Local Bus</option><option value="Walking">Walking</option></select></div><div><input class="local-amount" type="number" min="0" value="${defaultLocalAmt}" oninput="updateAmountPreviews()"><small class="amount-preview local-preview"></small></div><div><select class="local-type" onchange="updateAmountPreviews()"><option value="ride">Ride</option><option value="person">Person</option></select></div></div>`;
    card.appendChild(journey);
  }
  list.appendChild(card);
  updateAmountPreviews();
}

function applyLocalModeEstimate(sel) {
  const panel = sel.closest('.journey-panel');
  if (!panel) return;
  const amountInput = panel.querySelector('.local-amount'), typeSelect = panel.querySelector('.local-type');
  if (!amountInput || !typeSelect) return;
  if (sel.value === 'Walking') { amountInput.value = 0; typeSelect.value = 'ride'; }
  else if (sel.value === 'Local Bus') { amountInput.value = 25; typeSelect.value = 'person'; }
  else if (sel.value === 'Metro') { amountInput.value = 40; typeSelect.value = 'person'; }
  else { amountInput.value = 100; typeSelect.value = 'ride'; }
  updateAmountPreviews();
}

function addExpense() {
  const name = safeValue('expense-name').trim(), amount = Number(safeValue('expense-amount')), cat = safeValue('expense-category');
  if (!name || !Number.isFinite(amount) || amount <= 0) { showToast('Enter an expense name and valid amount.', 'error'); return; }
  otherExpenses += amount; otherExpenseRows.push({ name, amount, cat });
  const row = document.createElement('div');
  row.className = 'summary-row';
  row.innerHTML = `<span>${esc(cat)} &middot; ${esc(name)}</span><b>${money(amount)}</b>`;
  $('expense-list')?.appendChild(row);
  $('expense-name').value = ''; $('expense-amount').value = '';
  updateAmountPreviews();
}

function calculateEstimate() {
  const people = peopleCount();
  let food = 0, local = 0;
  document.querySelectorAll('.saved-place').forEach(c => {
    const foodVal = Number(c.querySelector('.food-input')?.value) || 0, cardFoodTotal = foodVal * people;
    food += cardFoodTotal;
    const foodPrev = c.querySelector('.food-preview');
    if (foodPrev) foodPrev.textContent = `${money(foodVal)} × ${people} = ${money(cardFoodTotal)}`;
    const panel = c.querySelector('.journey-panel:not(.hidden)');
    if (c.dataset.travelAdded === 'true' && panel) {
      const amount = Number(panel.querySelector('.local-amount')?.value) || 0, type = panel.querySelector('.local-type')?.value;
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
    const dist = Number(safeValue('distance')) || km, mileage = Number(safeValue('mileage')) || 15, price = Number(safeValue('fuelPrice')) || 105, toll = Number(safeValue('toll')) || 0;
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
  if ($('outboundPreview')) $('outboundPreview').textContent = outCalc.isRoad ? `Round-trip fuel + toll: ${money(outCalc.total)}` : (outCalc.total > 0 ? `${money(outCalc.perPerson)} × ${people} = ${money(outCalc.total)}` : 'Cleared / ₹0');
  const retCalc = getEffectiveReturnCost();
  const n = safeValue('returnPeople') === 'same' ? people : Number(safeValue('returnPeople'));
  if ($('returnPreview')) $('returnPreview').textContent = retCalc.includedInRoad ? 'Included in round-trip road fuel.' : (retCalc.total > 0 ? `${money(retCalc.perPerson)} × ${n} = ${money(retCalc.total)}` : 'Cleared / ₹0');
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
  const rows = [['Going travel', going], ['Return travel', returnCost], ['Hotel & Stay', hotel], ['Food & entry at stops', extra.food], ['Local stop-to-stop rides (added)', extra.local], ['Additional expenses', otherExpenses]];
  let html = rows.map(r => `<div class="summary-row"><span>${esc(r[0])}</span><b>${money(r[1])}</b></div>`).join('');
  html += `<div class="summary-row total"><span>Estimated total cost</span><b>${money(total)}</b></div>`;
  if ($('summaryRows')) $('summaryRows').innerHTML = html;
  ensureHotelManagerUI();
}

function downloadTripPDF() { window.print(); }
function saveProfile() {
  const raw = safeValue('profileName').trim();
  if (!raw) { showToast('Please enter your name.', 'error'); return; }
  const name = damtourFormatName(raw);
  try { localStorage.setItem('damtour_profile_name', name); } catch (e) {}
  safeText('profileGreeting', 'Hello, ' + name + '!');
  damtourSyncAvatar();
  showToast('Profile saved.');
}
function loadProfile() {
  let n = '';
  try { n = damtourFormatName(localStorage.getItem('damtour_profile_name') || ''); } catch (e) {}
  if ($('profileName')) $('profileName').value = n;
  safeText('profileGreeting', n ? 'Hello, ' + n + '!' : 'Welcome to DAM Tour');
  damtourSyncAvatar();
}
function editProfile() { $('profileName')?.focus(); }

async function geoRequest(url) { const r = await fetch(url); if (!r.ok) throw new Error('Map search failed.'); return r.json(); }
async function geocode(text) {
  const queryText = indiaSearchText(text), dest = safeValue('to').trim();
  const exact = lookupSpotExactCoords(queryText.split(',')[0], dest);
  if (exact) return { lat: exact[0], lon: exact[1], name: queryText.split(',')[0] };
  if (!hasGeoKey()) {
    const cityCoords = await resolveAnyIndiaCityCoords(text);
    if (cityCoords) return { lat: cityCoords[0], lon: cityCoords[1], name: queryText.split(',')[0] };
    throw new Error('Geoapify API key missing.');
  }
  const u = 'https://api.geoapify.com/v1/geocode/search?text=' + encodeURIComponent(queryText) + '&format=json&limit=1&filter=countrycode:in&apiKey=' + encodeURIComponent(GEOAPIFY_API_KEY);
  const d = await geoRequest(u);
  if (!d.results?.length) throw new Error('Location not found in India.');
  return d.results[0];
}

function ensureMap(key, id, center = [20.5937, 78.9629], zoom = 12) {
  if (!window.L || !$(id)) return null;
  if (!geoState.maps[key]) {
    const map = L.map(id).setView(center, zoom);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map);
    geoState.maps[key] = map; geoState.markers[key] = L.layerGroup().addTo(map);
  } else { geoState.maps[key].setView(center, zoom); geoState.markers[key].clearLayers(); }
  return geoState.maps[key];
}
function resizeMap(key) { if (geoState.maps[key]) geoState.maps[key].invalidateSize(); }
function addMapMarkers(key, places) {
  const layer = geoState.markers[key], map = geoState.maps[key];
  if (!layer) return;
  layer.clearLayers();
  const bounds = [];
  places.forEach(p => {
    if (!isValidLatLon(p.lat, p.lon)) return;
    bounds.push([p.lat, p.lon]);
    L.marker([p.lat, p.lon]).addTo(layer).bindPopup(`<b>${esc(shortPlaceLabel(p.name, 'Place'))}</b>`);
  });
  if (map && bounds.length > 1) map.fitBounds(bounds, { padding: [24, 24], maxZoom: 15 });
}
function cleanGeoapifyPlaceName(props, fallbackCity = '') {
  const rawName = String(props?.name || '').trim();
  if (rawName && !isNumberedPlaceholderName(rawName)) return rawName;
  return '';
}

async function searchPlacesAround(query, categories, limit = 20) {
  const cityLabel = String(safeValue('to') || query || '').trim();
  const loc = await geocode(indiaSearchText(query, cityLabel));
  const lat = Number(loc.lat), lon = Number(loc.lon);
  const seen = new Set();
  const mapFeatures = (features = []) => features
    .map(f => ({
      name: cleanGeoapifyPlaceName(f.properties, cityLabel),
      lat: Number(f.properties?.lat ?? f?.geometry?.coordinates?.[1]),
      lon: Number(f.properties?.lon ?? f?.geometry?.coordinates?.[0]),
      address: f.properties?.formatted || ''
    }))
    .filter(p => {
      if (!p.name || isNumberedPlaceholderName(p.name) || !isValidLatLon(p.lat, p.lon)) return false;
      const k = normalizeSpotKey(p.name, cityLabel);
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    });

  if (!hasGeoKey()) {
    const res = await fetch(`${GEOAPIFY_PLACES_PROXY_ENDPOINT}?city=${encodeURIComponent(cityLabel)}&lat=${lat}&lon=${lon}&categories=${encodeURIComponent(categories)}&limit=${Math.min(limit, 20)}`);
    if (!res.ok) return { center: [lat, lon], places: [], location: loc };
    const data = await res.json();
    return { center: [lat, lon], places: mapFeatures(data.features || []), location: loc };
  }
  const url = 'https://api.geoapify.com/v2/places?categories=' + encodeURIComponent(categories) + '&filter=circle:' + lon + ',' + lat + ',10000&bias=proximity:' + lon + ',' + lat + '&limit=' + Math.min(limit, 20) + '&apiKey=' + encodeURIComponent(GEOAPIFY_API_KEY);
  const data = await geoRequest(url);
  return { center: [lat, lon], places: mapFeatures(data.features || []), location: loc };
}

function replaceSelectedHotel(hotelName) {
  const cleanName = shortPlaceLabel(hotelName, '');
  if (!cleanName) return;
  if ($('selectedHotelName')) $('selectedHotelName').value = cleanName;
  if (aiPlanState) aiPlanState.hotelName = cleanName;
  const labelEl = $('selectedHotelLabel') || $('hotelNameDisplay');
  if (labelEl) labelEl.textContent = cleanName;
  safeText('hotelManagerCurrentBadge', cleanName);
  updateAmountPreviews();
}
function selectHotelFromPool(index, button, bucket = 'stay') {
  const pool = geoState.places[bucket]?.length ? geoState.places[bucket] : (geoState.places.stay || geoState.places.arrival || []);
  const hotel = pool[index];
  if (!hotel) return;
  if ($('hotelAmount')) $('hotelAmount').value = String(estimateHotelStayPrice(index));
  replaceSelectedHotel(hotel.name);
  document.querySelectorAll('.select-hotel-btn').forEach(btn => { btn.textContent = '+ Replace'; btn.disabled = false; });
  if (button) { button.textContent = 'Selected'; button.disabled = true; }
  renderHotelManagerTabContent();
}
function renderPlaceCards(targetId, places, kind) {
  ensureDamCleanCardStyles();
  const target = $(targetId);
  if (!target) return;
  if (!places.length) { target.innerHTML = '<p class="hint">No matching places found.</p>'; return; }
  const bucket = targetId === 'arrivalResults' ? 'arrival' : (kind === 'stay' ? 'stay' : 'trip');
  target.innerHTML = `<div class="dam-clean-shell">${places.slice(0, 12).map((p, i) => `<div class="dam-clean-item"><div class="dam-clean-meta"><strong class="dam-clean-title">${esc(shortPlaceLabel(p.name, 'Place'))}</strong>${kind === 'stay' ? `<span class="dam-clean-sub">${money(estimateHotelStayPrice(i))}</span>` : ''}</div>${kind === 'trip' ? `<div class="day-choice"><select class="choose-day">${Array.from({ length: tripDaysCount() }, (_, d) => `<option value="${d + 1}">Day ${d + 1}</option>`).join('')}</select><button type="button" class="dam-clean-action" onclick="addGeoPlace(${i},this,'trip')">+ Add</button></div>` : (kind === 'stay' ? `<button type="button" class="dam-clean-action select-hotel-btn" onclick="selectHotelFromPool(${i},this,'${bucket}')">+ Replace</button>` : '')}</div>`).join('')}</div>`;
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
    renderHotelManagerTabContent();
  } catch (e) { if ($('stayResults')) $('stayResults').innerHTML = `<p class="hint">${esc(e.message)}</p>`; }
}
async function searchTripAttractions() {
  if (!itineraryGenerated) return;
  const city = safeValue('to').trim();
  if (!city) return;
  try {
    const cat = safeValue('tripExploreCategory');
    let r = null;
    if (hasGroqKey()) r = await fetchGroqExplorePlaces(city, cat).catch(() => null);
    if (!r || !r.places?.length) r = await searchPlacesAround(city, cat, 20);
    geoState.places.trip = r.places || [];
    if ($('tripExploreMap')) $('tripExploreMap').classList.remove('hidden');
    const map = ensureMap('trip', 'tripExploreMap', r.center, 14);
    addMapMarkers('trip', geoState.places.trip);
    if (map && geoState.places.trip.length) map.setView(r.center, 14);
    renderPlaceCards('tripExploreResults', geoState.places.trip, 'trip');
  } catch (e) { if ($('tripExploreResults')) $('tripExploreResults').innerHTML = `<p class="hint">${esc(e.message)}</p>`; }
}
function addGeoPlace(index, button, bucket = 'trip') {
  const pool = geoState.places[bucket]?.length ? geoState.places[bucket] : (geoState.places.trip || []);
  const p = pool[index];
  if (!p) return;
  const city = safeValue('to').trim(), day = Number(button?.closest('.dam-clean-item, .map-place')?.querySelector('.choose-day')?.value) || activeAIDay || 1;
  if (isDuplicateItinerarySpot(p.name, city)) { showToast('This place is already added to your itinerary.', 'error'); return; }
  appendSavedPlace(day, p, safeValue('time-' + day) || 'Morning');
  if (button) { button.textContent = 'Added'; button.disabled = true; }
  showToast(`Added ${shortPlaceLabel(p.name, 'Place')} to Day ${day}.`);
  if (activeAIDay === day) setTimeout(() => renderAIRouteMap(day), 100);
}
function showFoodNearPlace(button) {
  const place = button.closest('.saved-place');
  if (!place) return;
  const old = place.querySelector('.food-near-panel');
  if (old) { old.remove(); return; }
  const panel = document.createElement('div');
  panel.className = 'food-near-panel';
  panel.innerHTML = '<div class="hint">Searching...</div>';
  place.appendChild(panel);
  searchPlacesAround(indiaSearchText(place.dataset.name, safeValue('to').trim()), 'catering.restaurant', 6)
    .then(r => { panel.innerHTML = r.places.map(p => `<div class="dam-clean-item"><div class="dam-clean-meta"><strong class="dam-clean-title">${esc(shortPlaceLabel(p.name, 'Restaurant'))}</strong></div></div>`).join(''); })
    .catch(err => { panel.innerHTML = `<div class="hint">${esc(err.message)}</div>`; });
}

async function searchGeneralPlaces(city, category, label) {
  ensureDamCleanCardStyles();
  const status = $('exploreCategoryPanel');
  const resultsEl = $('generalExploreResults');
  if (status) status.innerHTML = `<p class="hint">${esc(label)} · ${esc(city)}</p>`;
  try {
    let r = null;
    if (hasGroqKey()) r = await fetchGroqExplorePlaces(city, label).catch(() => null);
    if (!r || !r.places?.length) r = await searchPlacesAround(city, category, 20);
    geoState.places.general = r.places || [];
    ensureMap('general', 'generalExploreMap', r.center, 14);
    addMapMarkers('general', geoState.places.general);
    if (resultsEl) {
      resultsEl.innerHTML = `<div class="day-card-shell"><div class="day-heading"><h4>${esc(label || 'Places')} &ndash; ${esc(city)}</h4><span class="badge">${geoState.places.general.length}</span></div><div class="dam-clean-shell">${geoState.places.general.slice(0, 20).map((p, i) => `<div class="dam-clean-item"><div class="dam-clean-meta"><strong class="dam-clean-title">${esc(shortPlaceLabel(p.name, city))}</strong><span class="dam-clean-sub">${esc(p.address || city)}</span></div><button type="button" class="dam-clean-action" onclick="addGeneralExplorePlace(${i},this)">+ Add</button></div>`).join('')}</div></div>`;
    }
    if (status) status.innerHTML = `<p class="hint">${geoState.places.general.length} places</p>`;
  } catch (e) { if (status) status.innerHTML = `<p class="hint">${esc(e.message)}</p>`; }
}
function addGeneralExplorePlace(index, button) {
  const place = geoState.places.general[index];
  if (!place) return;
  try {
    const raw = sessionStorage.getItem('damtour_pending_spots');
    const list = raw ? JSON.parse(raw) : [];
    const city = safeValue('to').trim() || safeValue('exploreCity').trim();
    const key = normalizeSpotKey(place.name, city);
    if (!list.some(item => normalizeSpotKey(item?.name, city) === key)) {
      list.push(place);
      sessionStorage.setItem('damtour_pending_spots', JSON.stringify(list));
    }
  } catch (e) {}
  if (button) { button.textContent = 'Added'; button.disabled = true; }
  showToast(`Queued ${shortPlaceLabel(place.name, 'Place')} for Trip Planner.`);
}

function initializePlannerListeners() {
  ['routeDistance', 'actualFare', 'returnFare', 'returnPeople', 'hotelAmount', 'people', 'mode', 'returnMode', 'from', 'to'].forEach(id => {
    const el = $(id);
    if (!el) return;
    el.addEventListener('input', e => {
      if (e.target.id === 'actualFare') { const val = String(e.target.value || '').trim(); clearedOutboundFare = val === ''; userEditedOutboundFare = val !== ''; }
      if (e.target.id === 'returnFare') { const val = String(e.target.value || '').trim(); clearedReturnFare = val === ''; userEditedReturnFare = val !== ''; }
      if (e.target.id === 'from' || e.target.id === 'to') lastResolvedRouteKey = '';
      updateAmountPreviews();
    });
    el.addEventListener('change', e => {
      if (e.target.id === 'mode' || e.target.id === 'routeDistance') { userEditedOutboundFare = false; clearedOutboundFare = false; }
      if (e.target.id === 'returnMode' || e.target.id === 'routeDistance') { userEditedReturnFare = false; clearedReturnFare = false; }
      updateAmountPreviews();
      if (e.target.id === 'from' || e.target.id === 'to') { lastResolvedRouteKey = ''; autoCalculateRouteDistance(); }
    });
  });
  $('exploreCity')?.addEventListener('input', () => renderExploreCategories());
  $('exploreCity')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); searchExploreCity(); } });
  $('days')?.addEventListener('change', () => {
    if (!itineraryGenerated) return;
    delete $('dayExplore').dataset.renderedDays;
    renderDayExplore();
    updateAmountPreviews();
  });
}

let damtourSupabase = null, damtourHistory = [], damtourEditingTripId = null;

function damtourGetClient() {
  if (damtourSupabase) return damtourSupabase;
  if (!window.supabase?.createClient) throw new Error('Supabase library did not load.');
  if (!hasSupabaseConfig()) throw new Error('Add your Supabase URL and Publishable key at the top of Part 1.');
  damtourSupabase = window.supabase.createClient(DAMTOUR_SUPABASE_URL, DAMTOUR_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  return damtourSupabase;
}

function damtourCollectTrip() {
  const fields = {};
  document.querySelectorAll('#tripScreen input[id], #tripScreen select[id]').forEach(el => { fields[el.id] = el.value; });
  const days = [];
  document.querySelectorAll('#dayExplore [id^="day-list-"]').forEach(list => {
    const day = Number(list.id.replace('day-list-', ''));
    const places = Array.from(list.querySelectorAll('.saved-place')).map(card => ({
      name: card.dataset.name || '', category: card.dataset.category || '', time: card.dataset.time || 'Morning',
      lat: card.dataset.lat || '', lon: card.dataset.lon || '',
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
  try { sessionStorage.setItem('damtour_pending_restore', JSON.stringify(data)); } catch (e) {}
  if (getCurrentPageFile() !== 'trip-planner.html') {
    window.location.href = 'trip-planner.html?restore=1';
    return;
  }
  Object.entries(data.fields || {}).forEach(([id, value]) => { const el = $(id); if (el) el.value = value == null ? '' : String(value); });
  if ($('selectedHotelLabel') && $('selectedHotelName')?.value) $('selectedHotelLabel').textContent = $('selectedHotelName').value;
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
      appendSavedPlace(day, { name: saved.name, category: saved.category || 'Historical Places', lat: saved.lat || null, lon: saved.lon || null, foodPerPerson: saved.foodAmount ?? '', localTravelTotal: saved.localAmount ?? 100, showTransitByDefault: opened, travelAdded: opened }, saved.time || 'Morning');
      const cards = $('day-list-' + day)?.querySelectorAll('.saved-place'), card = cards?.[cards.length - 1];
      if (!card) return;
      if (saved.localMode && card.querySelector('.local-mode')) card.querySelector('.local-mode').value = saved.localMode;
      if (saved.localType && card.querySelector('.local-type')) card.querySelector('.local-type').value = saved.localType;
    });
  });
  otherExpenses = 0; otherExpenseRows = [];
  if ($('expense-list')) $('expense-list').innerHTML = '';
  (data.expenses || []).forEach(item => {
    const amt = Number(item.amount) || 0;
    otherExpenses += amt; otherExpenseRows.push({ name: item.name, amount: amt, cat: item.cat });
    const row = document.createElement('div');
    row.className = 'summary-row';
    row.innerHTML = `<span>${esc(item.cat)} &middot; ${esc(item.name)}</span><b>${money(amt)}</b>`;
    $('expense-list')?.appendChild(row);
  });
  updateAmountPreviews();
  damtourRestoringTrip = true;
  showScreen('tripScreen');
  damtourRestoringTrip = false;
  activeAIDay = 1;
  setTimeout(() => renderAIRouteMap(1), 150);
  if ($('saveTripBtn')) $('saveTripBtn').textContent = 'Update Saved Trip';
}

async function signInWithGoogle() {
  try {
    const sb = damtourGetClient();
    const { error } = await sb.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin + '/profile.html' }
    });
    if (error) throw error;
  } catch (e) { showToast(e.message || 'Google sign-in failed.', 'error'); }
}
async function signUpUser() {
  const email = safeValue('authEmail').trim(), password = safeValue('authPassword');
  if (!email || password.length < 6) { showToast('Enter a valid email and a password with at least 6 characters.', 'error'); return; }
  try {
    const sb = damtourGetClient();
    const { data, error } = await sb.auth.signUp({ email, password });
    if (error) throw error;
    showToast(data.session ? 'Account created and signed in.' : 'Check your email for the confirmation link.');
  } catch (e) { showToast(e.message || 'Could not create account.', 'error'); }
}
async function signInUser() {
  const email = safeValue('authEmail').trim(), password = safeValue('authPassword');
  if (!email || !password) { showToast('Enter email and password.', 'error'); return; }
  try { const sb = damtourGetClient(); const { error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw error; }
  catch (e) { showToast(e.message || 'Sign in failed.', 'error'); }
}
async function signOutUser() {
  try { const sb = damtourGetClient(); await sb.auth.signOut(); damtourEditingTripId = null; showToast('Signed out.'); }
  catch (e) { showToast(e.message || 'Sign out failed.', 'error'); }
}

function bindMenuAuthActions() {
  const signInTargets = document.querySelectorAll('[data-auth-action="signin"], #menuSignInBtn, .menu-signin-btn');
  const signOutTargets = document.querySelectorAll('[data-auth-action="signout"], #menuSignOutBtn, .menu-signout-btn');
  signInTargets.forEach(btn => {
    if (btn.dataset.authBound === '1') return;
    btn.dataset.authBound = '1';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      navigateTo('profile');
      $('authEmail')?.focus();
    });
  });
  signOutTargets.forEach(btn => {
    if (btn.dataset.authBound === '1') return;
    btn.dataset.authBound = '1';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      signOutUser();
    });
  });
}

function damtourUpdateAuthUI() {
  const signedIn = !!damtourSession?.user;
  window.damtourSession = damtourSession;
  $('authForms')?.classList.toggle('hidden', signedIn);
  $('signedInPanel')?.classList.toggle('hidden', !signedIn);
  $('historyGuestNotice')?.classList.toggle('hidden', signedIn);
  $('historyAccountNotice')?.classList.toggle('hidden', !signedIn);
  document.querySelectorAll('[data-auth-action="signin"], #menuSignInBtn, .menu-signin-btn').forEach(el => el.classList.toggle('hidden', signedIn));
  document.querySelectorAll('[data-auth-action="signout"], #menuSignOutBtn, .menu-signout-btn').forEach(el => el.classList.toggle('hidden', !signedIn));
  safeText('authStatusText', signedIn ? 'Signed in. Saved trips sync across devices.' : 'Plan freely as a guest or sign in to save your trips.');
  safeText('signedInEmail', damtourSession?.user?.email || '');
  safeText('savedTripCount', signedIn ? `${damtourHistory.length}` : 'Sign in required');
  damtourSyncAvatar();
  const saveBtn = $('saveTripBtn');
  if (saveBtn) saveBtn.textContent = signedIn ? (damtourEditingTripId ? 'Update Saved Trip' : 'Save Trip') : 'Sign in to Save';
  bindMenuAuthActions();
  if (typeof window.updateMenuAuthState === 'function') window.updateMenuAuthState();
}

async function damtourLoadHistory() {
  if (!damtourSession?.user) { damtourHistory = []; damtourRenderHistory(); damtourUpdateAuthUI(); return; }
  try {
    const sb = damtourGetClient();
    const { data, error } = await sb.from('damtour_trips').select('id,user_id,title,trip_data,created_at,updated_at').eq('user_id', damtourSession.user.id).order('updated_at', { ascending: false });
    if (error) throw error;
    damtourHistory = data || [];
    damtourRenderHistory();
    damtourUpdateAuthUI();
  } catch (e) { if ($('tripHistoryList')) $('tripHistoryList').innerHTML = `<div class="card airvago-card"><p class="hint">${esc(e.message)}</p></div>`; }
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
  if (!damtourSession?.user?.id) { navigateTo('profile'); showToast('Please sign in to save your trip.', 'error'); return; }
  try {
    const sb = damtourGetClient();
    const { data: authData, error: authErr } = await sb.auth.getUser();
    const activeUserId = authData?.user?.id;
    if (authErr || !activeUserId) { navigateTo('profile'); showToast('Session expired. Please sign in again to save.', 'error'); return; }
    const payload = damtourCollectTrip(), title = `${safeValue('days') || 'Trip'} to ${safeValue('to').trim() || 'Destination'}`, nowIso = new Date().toISOString();
    const matchedTrip = damtourEditingTripId ? damtourHistory.find(t => String(t.id) === String(damtourEditingTripId) && String(t.user_id || activeUserId) === String(activeUserId)) : null;
    let savedId = null;
    if (matchedTrip) {
      const { data, error } = await sb.from('damtour_trips').update({ title, trip_data: payload, updated_at: nowIso }).eq('id', matchedTrip.id).eq('user_id', activeUserId).select('id').single();
      if (error) throw error;
      savedId = data?.id || matchedTrip.id;
    } else {
      const { data, error } = await sb.from('damtour_trips').insert({ user_id: activeUserId, title, trip_data: payload, updated_at: nowIso }).select('id').single();
      if (error) throw error;
      savedId = data?.id;
    }
    damtourEditingTripId = savedId;
    await damtourLoadHistory();
    showToast('Trip saved!');
  } catch (e) {
    const msg = String(e?.message || ''), code = String(e?.code || ''), details = String(e?.details || '');
    if (/row-level security|permission denied|42501/i.test(msg) || code === '42501') showToast(`RLS 42501: ${msg}`, 'error');
    else showToast(`${msg || 'Could not save trip.'} ${details ? '(' + details + ')' : ''}`, 'error');
  }
}

function loadSavedTrip(id) {
  const trip = damtourHistory.find(x => String(x.id) === String(id));
  if (!trip) return;
  damtourEditingTripId = trip.id;
  try { sessionStorage.setItem('damtour_editing_trip_id', String(trip.id)); } catch (e) {}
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
    showToast('Trip deleted.');
  } catch (e) { showToast(e.message || 'Could not delete trip.', 'error'); }
}

async function damtourInitAuth() {
  if (!hasSupabaseConfig()) { damtourSession = null; damtourUpdateAuthUI(); return; }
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

function consumePendingPlannerTransfers() {
  if (getCurrentPageFile() !== 'trip-planner.html') return;
  const params = new URLSearchParams(window.location.search);
  if (params.get('restore') === '1') {
    try {
      const raw = sessionStorage.getItem('damtour_pending_restore');
      const editId = sessionStorage.getItem('damtour_editing_trip_id');
      if (editId) damtourEditingTripId = editId;
      if (raw) { sessionStorage.removeItem('damtour_pending_restore'); damtourRestoreTrip(JSON.parse(raw)); return; }
    } catch (e) {}
  }
  try {
    const rawSpots = sessionStorage.getItem('damtour_pending_spots');
    if (rawSpots) {
      const spots = JSON.parse(rawSpots);
      sessionStorage.removeItem('damtour_pending_spots');
      if (Array.isArray(spots) && spots.length) {
        itineraryGenerated = true; syncGeneratedSectionsVisibility(); delete $('dayExplore')?.dataset.renderedDays; renderDayExplore();
        const city = safeValue('to').trim();
        let addedCount = 0;
        spots.forEach(sp => {
          if (isDuplicateItinerarySpot(sp?.name, city)) return;
          appendSavedPlace(1, sp, 'Morning');
          addedCount++;
        });
        if (addedCount > 0) {
          renderAIDayTabsAndMap();
          updateLiveSummary();
        }
      }
    }
  } catch (e) {}
}

Object.assign(window, {
  showToast, attachMapboxAutocomplete, initializeMapboxInputs,
  syncGeneratedSectionsVisibility, shortPlaceLabel, ensureHotelManagerUI,
  switchHotelManagerTab, estimateHotelStayPrice, renderHotelManagerTabContent,
  focusArrivalOnHotelMap, findHotelsForTrip, replaceSelectedHotelWithPrice,
  getUsedItineraryNames, isDuplicateItinerarySpot, renderDayExplore,
  toggleCardTransitPanel, appendSavedPlace, applyLocalModeEstimate,
  addExpense, calculateEstimate, getEffectiveOutboundCost, getEffectiveReturnCost,
  updateAmountPreviews, updateLiveSummary, downloadTripPDF, saveProfile, loadProfile,
  editProfile, geocode, ensureMap, resizeMap, addMapMarkers, searchPlacesAround,
  replaceSelectedHotel, selectHotelFromPool, renderPlaceCards, searchStayPlaces,
  searchTripAttractions, addGeoPlace, showFoodNearPlace, searchGeneralPlaces,
  addGeneralExplorePlace, damtourGetClient, damtourCollectTrip, damtourRestoreTrip,
  signInWithGoogle, signUpUser, signInUser, signOutUser, damtourUpdateAuthUI,
  damtourLoadHistory, damtourRenderHistory, saveCurrentTrip, loadSavedTrip,
  deleteSavedTrip, damtourInitAuth
});

function damtourInitializeApp() {
  itineraryGenerated = false;
  triggerGenerationBlur();
  syncGeneratedSectionsVisibility();
  initializeMapboxInputs();
  initializePlannerListeners();
  bindMenuAuthActions();
  renderExploreCategories();
  renderDayExplore();
  showTransportOptions();
  loadProfile();
  handleRouteFromURL();
  consumePendingPlannerTransfers();
  damtourInitAuth();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', damtourInitializeApp, { once: true });
else damtourInitializeApp();
