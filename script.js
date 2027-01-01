/* =========================================================
   DAM TOUR 2.0 – UNIFIED AI + INTERACTIVE CARD STUDIO (PART 1)
   Fixed: City-wide spread, anti-cluster guard, cleaner geocoding
========================================================= */

const GEOAPIFY_API_KEY = "9b27725a26c642fb9693487e1b184b7c";
const GEOAPIFY_PLACES_PROXY_ENDPOINT = "/api/geoapify-places";
const DAMTOUR_SUPABASE_URL = "https://uvadifidwasijjrgljpv.supabase.co";
const DAMTOUR_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_pFinzW6alfE7hu0_T3q-jg_Jq3iGbcn";
const MAPBOX_PROXY_ENDPOINT = "/api/mapbox-suggest";
const MAPBOX_ROUTE_ENDPOINT = "/api/mapbox-route";

let lastMapboxError = "";

function hasGeminiKey() { return true; }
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
    || /^\s*\d+(\.\d+)?(\s|$)/.test(s)
    || /\b(stop|spot|place|temple|mall|day|part|option|version|dummy|sample|fallback)\s*[v]?\s*\d*(\.\d+)?\b/i.test(s);
}

function extractJsonArraySafe(rawText) {
  const cleaned = String(rawText || '')
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();
  const match = cleaned.match(/\[[\s\S]*\]/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]);
    return Array.isArray(parsed) ? parsed : null;
  } catch (e) {
    return null;
  }
}

function normalizeItineraryPayload(data, dest, startDateStr, expectedDays) {
  const schemaDays = data?.itinerary?.days || data?.days;
  if (Array.isArray(schemaDays) && schemaDays.length) {
    return schemaDays.slice(0, expectedDays).map((d, idx) => ({
      day: Number(d?.day) || idx + 1,
      dateLabel: formatDayDate(startDateStr, Number(d?.day) || idx + 1),
      stops: (Array.isArray(d?.spots) ? d.spots : Array.isArray(d?.stops) ? d.stops : []).map((sp, sIdx) => ({
        name: String(sp?.name || '').trim(),
        category: String(sp?.category || 'Historical Places').trim(),
        time: String(sp?.timeSlot || sp?.time || ['Morning', 'Afternoon', 'Evening'][sIdx] || 'Morning'),
        entryPerPerson: Number(sp?.entryPerPerson) || 120,
        foodPerPerson: Number(sp?.foodPerPerson) || 150,
        localTravelTotal: Number(sp?.localTravelTotal) || 100
      }))
    }));
  }

  const rawText = data?.text || data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const parsed = extractJsonArraySafe(rawText);
  if (Array.isArray(parsed) && parsed.length) {
    return parsed.slice(0, expectedDays).map((d, idx) => ({
      day: Number(d?.day) || idx + 1,
      dateLabel: formatDayDate(startDateStr, Number(d?.day) || idx + 1),
      stops: Array.isArray(d?.stops) ? d.stops : (Array.isArray(d?.spots) ? d.spots : [])
    }));
  }
  return null;
}

const CITY_COORDS_CACHE = {
  hyderabad: [17.385, 78.4867],
  goa: [15.2993, 74.124],
  visakhapatnam: [17.6868, 83.2185],
  chennai: [13.0827, 80.2707],
  bengaluru: [12.9716, 77.5946]
};
const spotGeocodeCache = {};

function lookupFallbackCoords(cityName) {
  const key = normalizeCityKey(cityName);
  return key && CITY_COORDS_CACHE[key] ? CITY_COORDS_CACHE[key] : null;
}
function isCoordsReasonableForCity(lat, lon, cityName, maxKm = 65) {
  if (!isValidLatLon(lat, lon)) return false;
  const base = lookupFallbackCoords(cityName);
  if (!base) return true;
  return haversineRawKm(base[0], base[1], Number(lat), Number(lon)) <= maxKm;
}
function orderStopsGeographically(stops = []) {
  if (stops.length <= 2) {
    const slots = ['Morning', 'Afternoon', 'Evening'];
    return stops.slice().map((st, idx) => ({ ...st, time: slots[idx] || st.time || 'Morning' }));
  }
  const remaining = stops.slice();
  const ordered = [remaining.shift()];
  while (remaining.length) {
    const prev = ordered[ordered.length - 1];
    let bestIdx = 0, bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const cur = remaining[i];
      const d = (isValidLatLon(prev.lat, prev.lon) && isValidLatLon(cur.lat, cur.lon))
        ? haversineRawKm(prev.lat, prev.lon, cur.lat, cur.lon) : i;
      if (d < bestDist) { bestDist = d; bestIdx = i; }
    }
    ordered.push(remaining.splice(bestIdx, 1)[0]);
  }
  const slots = ['Morning', 'Afternoon', 'Evening'];
  return ordered.map((st, idx) => ({ ...st, time: slots[idx] || st.time || 'Evening' }));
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
        if (isValidLatLon(lat, lon) && isCoordsReasonableForCity(lat, lon, cityName, 60)) {
          spotGeocodeCache[cacheKey] = [lat, lon];
          return [lat, lon];
        }
      }
    } catch (e) {}
  }

  const hits = await fetchMapboxSuggestions(queryText, cityCoords ? `${cityCoords[1]},${cityCoords[0]}` : '');
  const first = hits.find(h => isValidLatLon(h.lat, h.lon) && isCoordsReasonableForCity(h.lat, h.lon, cityName, 60));
  if (first) {
    const pair = [Number(first.lat), Number(first.lon)];
    spotGeocodeCache[cacheKey] = pair;
    return pair;
  }
  return null;
}

async function fetchGeminiExplorePlaces(city, categoryLabel = '') {
  const cleanCity = String(city || '').trim();
  if (!cleanCity) return null;
  const cleanCat = String(categoryLabel || '').trim();
  const queryPhrase = cleanCat && cleanCat !== 'Popular Places' ? `${cleanCat} ${cleanCity}` : `${cleanCity}`;

  const prompt = `Search query: "${queryPhrase}, India".
List 12 to 18 real, iconic, famous tourist spots belonging strictly to ${cleanCity}, India for "${cleanCat || 'Popular Places'}".
IMPORTANT: Spread them across ALL major zones/localities of ${cleanCity} (do NOT cluster them in only one old/single neighborhood).
Never return wards, polling booths, random street names, or duplicates.
Return ONLY valid JSON array:
[
  { "name": "Exact Place Name", "address": "Area/locality in ${cleanCity}", "category": "${cleanCat || 'Popular Places'}" }
]`;
  try {
    const res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, city: cleanCity, style: cleanCat || 'Balanced' })
    });
    if (!res.ok) return null;
    const data = await res.json();
    const rawText = data?.text || data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const parsed = extractJsonArraySafe(rawText);
    if (!parsed || !parsed.length) return null;

    const cityCoords = await resolveAnyIndiaCityCoords(cleanCity);
    const seen = new Set();
    const uniqueItems = parsed.filter(item => {
      const name = String(item?.name || '').trim();
      if (!name || isNumberedPlaceholderName(name)) return false;
      const key = normalizeSpotKey(name, cleanCity);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 18);

    const resolvedPlaces = await Promise.all(uniqueItems.map(async item => {
      const name = String(item.name).trim();
      const resolved = await resolveExactSpotCoordsAsync(name, cleanCity).catch(() => null);
      if (!resolved || !isValidLatLon(resolved[0], resolved[1])) return null;
      return {
        name,
        lat: Number(Number(resolved[0]).toFixed(5)),
        lon: Number(Number(resolved[1]).toFixed(5)),
        address: String(item?.address || cleanCity).trim(),
        category: String(item?.category || cleanCat || 'Popular Places').trim()
      };
    }));
    const places = resolvedPlaces.filter(Boolean);
    return places.length ? { center: cityCoords || [places[0].lat, places[0].lon], places } : null;
  } catch (e) {
    console.warn('Gemini Explore fallback to Geoapify:', e);
    return null;
  }
}

async function fetchGeoapifyPopularSpots(dest, limit = 24) {
  const cityCoords = await resolveAnyIndiaCityCoords(dest);
  if (!cityCoords) return [];
  const [lat, lon] = cityCoords;
  const categories = 'tourism.attraction,tourism.sights,commercial.shopping_mall,leisure.park,natural,heritage';
  try {
    let features = [];
    if (hasGeoKey()) {
      const url = `https://api.geoapify.com/v2/places?categories=${encodeURIComponent(categories)}&filter=circle:${lon},${lat},25000&bias=proximity:${lon},${lat}&limit=${Math.min(limit, 30)}&apiKey=${encodeURIComponent(GEOAPIFY_API_KEY)}`;
      const res = await fetch(url);
      if (res.ok) { const data = await res.json(); features = Array.isArray(data?.features) ? data.features : []; }
    } else {
      const res = await fetch(`${GEOAPIFY_PLACES_PROXY_ENDPOINT}?city=${encodeURIComponent(dest)}&lat=${lat}&lon=${lon}&limit=${Math.min(limit, 30)}`);
      if (res.ok) { const data = await res.json(); features = Array.isArray(data?.features) ? data.features : []; }
    }
    const seen = new Set(), spots = [];
    for (const f of features) {
      const p = f?.properties || {};
      const name = String(p.name || p.address_line1 || '').trim();
      const sLat = Number(p.lat ?? f?.geometry?.coordinates?.[1]);
      const sLon = Number(p.lon ?? f?.geometry?.coordinates?.[0]);
      if (!name || isNumberedPlaceholderName(name) || !isValidLatLon(sLat, sLon)) continue;
      const key = normalizeSpotKey(name, dest);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const catList = Array.isArray(p.categories) ? p.categories.join(',') : '';
      let category = 'Historical Places';
      if (/shopping_mall/i.test(catList)) category = 'Malls';
      else if (/park/i.test(catList)) category = 'Parks';
      else if (/religion/i.test(catList)) category = 'Temples';
      else if (/natural|beach/i.test(catList)) category = /beach/i.test(catList) ? 'Beaches' : 'Nature & Waterfalls';
      const meta = categoryData[category] || { cost: 150 };
      spots.push({ name, category, lat: Number(sLat.toFixed(5)), lon: Number(sLon.toFixed(5)), hasExactCoords: true, entryPerPerson: meta.cost, foodPerPerson: 150, localTravelTotal: 100 });
      if (spots.length >= limit) break;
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
    /mall/i.test(String(s?.category || '')) || /\bmall\b/i.test(String(s?.name || ''))
  );
  const baseCoords = lookupFallbackCoords(dest) || [20.5937, 78.9629];
  const usedKeys = new Set();
  dayPlans.forEach(dp => (dp.stops || []).forEach(st => { const k = normalizeSpotKey(st?.name, dest); if (k) usedKeys.add(k); }));
  const seenMallDays = new Set();
  dayPlans.forEach((dp, dIdx) => {
    if (!Array.isArray(dp.stops)) dp.stops = [];
    const hasMallHere = dp.stops.some(st => /mall/i.test(String(st?.category || '')) || /\bmall\b/i.test(String(st?.name || '')));
    if (hasMallHere) {
      if (seenMallDays.has(dIdx)) dp.stops = dp.stops.filter(st => !(/mall/i.test(String(st?.category || '')) || /\bmall\b/i.test(String(st?.name || ''))));
      else seenMallDays.add(dIdx);
    }
  });
  let mallCount = seenMallDays.size, candIdx = 0;
  const pickNextMall = () => {
    while (candIdx < mallCandidates.length) {
      const c = mallCandidates[candIdx++];
      const k = normalizeSpotKey(c.name, dest);
      if (k && !usedKeys.has(k)) {
        usedKeys.add(k);
        return {
          name: c.name, category: 'Malls', time: 'Evening',
          lat: Number((isValidLatLon(c.lat, c.lon) ? c.lat : baseCoords[0]).toFixed(5)),
          lon: Number((isValidLatLon(c.lat, c.lon) ? c.lon : baseCoords[1]).toFixed(5)),
          hasExactCoords: isValidLatLon(c.lat, c.lon),
          entryPerPerson: categoryData.Malls.cost, foodPerPerson: 220, localTravelTotal: 120
        };
      }
    }
    return null;
  };
  const targetDays = requiredMalls === 1 ? [dayPlans.length - 1] : [Math.max(0, Math.min(dayPlans.length - 2, 1)), dayPlans.length - 1];
  for (const targetIdx of targetDays) {
    if (mallCount >= requiredMalls) break;
    const dp = dayPlans[targetIdx];
    if (!dp) continue;
    if ((dp.stops || []).some(st => /mall/i.test(String(st?.category || '')) || /\bmall\b/i.test(String(st?.name || '')))) continue;
    const mallStop = pickNextMall();
    if (!mallStop) break;
    if (!Array.isArray(dp.stops)) dp.stops = [];
    if (dp.stops.length >= 3) dp.stops[dp.stops.length - 1] = mallStop;
    else dp.stops.push(mallStop);
    seenMallDays.add(targetIdx);
    mallCount = seenMallDays.size;
  }
  return dayPlans.map(dp => ({ ...dp, stops: orderStopsGeographically((dp.stops || []).slice(0, 3)) }));
}

function sanitizeDayPlans(rawPlans, dest, startDateStr, geoSpots = [], expectedDays = 3) {
  const targetDays = Math.max(1, Number(expectedDays) || rawPlans.length || 1);
  const baseCoords = lookupFallbackCoords(dest) || [20.5937, 78.9629];
  const usedNames = new Set();
  const slots = ['Morning', 'Afternoon', 'Evening'];
  let poolIdx = 0;

  const normalizedInput = Array.from({ length: targetDays }, (_, idx) => {
    const match = (rawPlans || []).find(p => Number(p?.day) === idx + 1) || (rawPlans || [])[idx] || {};
    return { day: idx + 1, stops: Array.isArray(match?.stops) ? match.stops : [] };
  });

  const plans = normalizedInput.map((dp, dIdx) => {
    const dayNum = dIdx + 1;
    const stops = [];
    dp.stops.slice(0, 3).forEach((st, sIdx) => {
      let rawName = String(st?.name || '').trim();
      let normKey = normalizeSpotKey(rawName, dest);
      let cat = String(st?.category || 'Historical Places').trim();
      let stLat = Number(st?.lat), stLon = Number(st?.lon);
      let hasExactCoords = isCoordsReasonableForCity(stLat, stLon, dest);
      const invalidOrDup = !rawName || isNumberedPlaceholderName(rawName) || !normKey || usedNames.has(normKey);
      if (invalidOrDup) {
        while (poolIdx < geoSpots.length) {
          const candidate = geoSpots[poolIdx++];
          const cKey = normalizeSpotKey(candidate.name, dest);
          if (cKey && !usedNames.has(cKey)) {
            rawName = candidate.name; normKey = cKey; cat = candidate.category || cat;
            stLat = candidate.lat; stLon = candidate.lon; hasExactCoords = true; break;
          }
        }
      }
      if (!rawName || isNumberedPlaceholderName(rawName) || !normKey || usedNames.has(normKey)) return;
      usedNames.add(normKey);
      const meta = categoryData[cat] || { cost: 150 };
      stops.push({
        name: rawName, category: cat, time: st?.time || slots[sIdx] || 'Morning',
        lat: Number((hasExactCoords ? stLat : baseCoords[0]).toFixed(5)),
        lon: Number((hasExactCoords ? stLon : baseCoords[1]).toFixed(5)),
        hasExactCoords, entryPerPerson: Number(st?.entryPerPerson) || meta.cost,
        foodPerPerson: Number(st?.foodPerPerson) || (sIdx === 1 ? 180 : 120),
        localTravelTotal: Number(st?.localTravelTotal) || (sIdx === 0 ? 0 : 100)
      });
    });
    while (stops.length < 3 && poolIdx < geoSpots.length) {
      const candidate = geoSpots[poolIdx++];
      const cKey = normalizeSpotKey(candidate.name, dest);
      if (!cKey || usedNames.has(cKey)) continue;
      usedNames.add(cKey);
      const sIdx = stops.length;
      stops.push({ ...candidate, time: slots[sIdx] || 'Evening', foodPerPerson: candidate.foodPerPerson || (sIdx === 1 ? 180 : 120), localTravelTotal: sIdx === 0 ? 0 : (candidate.localTravelTotal || 100) });
    }
    return { day: dayNum, dateLabel: formatDayDate(startDateStr, dayNum), stops: orderStopsGeographically(stops.slice(0, 3)) };
  });
  return ensureMallRuleOnDayPlans(plans, dest, geoSpots);
}

async function fetchGeminiItinerary(source, dest, days, pax, cats, startDateStr) {
  const destCoords = await resolveAnyIndiaCityCoords(dest);
  if (destCoords) CITY_COORDS_CACHE[normalizeCityKey(dest)] = destCoords;
  const metroAllowed = hasMetroCity(dest), beachAllowed = isCoastal(dest);
  const railAllowed = hasRailwayStationCity(source) && hasRailwayStationCity(dest);
  const mallRule = days >= 4 ? 'Include at least 2 famous shopping malls on DIFFERENT days.' : 'Include at least 1 famous shopping mall.';
  const catHint = Array.isArray(cats) && cats.length ? `Preferred categories: ${cats.join(', ')}.` : '';
  const prompt = `Act as an Indian traveller planning a realistic ${days}-day trip inside ${dest}, India for ${pax} travellers going from ${source} to ${dest}.
Return ALL ${days} days (day 1 through day ${days}), each with EXACTLY 3 famous, distinct popular spots spread across DIFFERENT parts of ${dest}.
${catHint}
No duplicates. ${mallRule}
Beach stops allowed: ${beachAllowed ? 'yes' : 'NO'}.
Metro local transit allowed: ${metroAllowed ? 'yes' : 'NO'}.
Direct rail transit assumed available: ${railAllowed ? 'yes' : 'NO'}.`;

  const res = await fetch('/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, city: dest, days, style: (cats && cats.join(', ')) || 'Balanced' })
  });
  if (!res.ok) return null;
  const data = await res.json();
  const normalizedDays = normalizeItineraryPayload(data, dest, startDateStr, days);
  if (!normalizedDays || !normalizedDays.length) return null;

  const geoSpots = await fetchGeoapifyPopularSpots(dest, Math.max(24, days * 5));
  const sanitized = sanitizeDayPlans(normalizedDays, dest, startDateStr, geoSpots, days);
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
        const resolved = await resolveExactSpotCoordsAsync(st.name, dest).catch(() => null);
        if (resolved) { st.lat = Number(resolved[0].toFixed(5)); st.lon = Number(resolved[1].toFixed(5)); st.hasExactCoords = true; }
      }
    }));
    dp.stops = orderStopsGeographically(uniqueStops.slice(0, 3));
  }
  return sanitizeDayPlans(sanitized, dest, startDateStr, geoSpots, days);
}

async function buildGeoapifyItinerary(dest, days, startDateStr) {
  let geoSpots = await fetchGeoapifyPopularSpots(dest, Math.max(24, days * 4));
  if (geoSpots.length < days * 3 && hasGeminiKey()) {
    const geminiExplore = await fetchGeminiExplorePlaces(dest, 'Popular Places').catch(() => null);
    if (geminiExplore?.places?.length) {
      const seen = new Set(geoSpots.map(s => normalizeSpotKey(s.name, dest)));
      for (const p of geminiExplore.places) {
        const k = normalizeSpotKey(p.name, dest);
        if (k && !seen.has(k)) { seen.add(k); geoSpots.push({ ...p, hasExactCoords: true, entryPerPerson: 150, foodPerPerson: 150, localTravelTotal: 100 }); }
      }
    }
  }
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
    for (let i = 1; i < routeCoords.length; i++) total += haversineRawKm(routeCoords[i - 1][0], routeCoords[i - 1][1], routeCoords[i][0], routeCoords[i][1]);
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

function haversineKm(lat1, lon1, lat2, lon2) { return Math.round(haversineRawKm(lat1, lon1, lat2, lon2) * 1.22); }
/* =========================================================
   EDITABLE CARDS, LIVE BUDGET SUMMARY & SUPABASE (PART 2)
   No Dummy DB Fallbacks, Gemini-First Explore + Geoapify Fallback,
   Normalized Duplicate Guard, Anti-Cluster Map Sync, Menu Auth & Toast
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
  if (!itineraryGenerated) {
    container.classList.add('hidden');
    container.innerHTML = '';
    delete container.dataset.renderedDays;
    syncGeneratedSectionsVisibility();
    return;
  }
  container.classList.remove('hidden');
  syncGeneratedSectionsVisibility();
  const hasAllLists = Array.from({ length: days }, (_, i) => $('day-list-' + (i + 1))).every(Boolean);
  if (container.dataset.renderedDays === String(days) && hasAllLists) {
    updateAmountPreviews();
    return;
  }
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
  const bounds = [], placed = [];
  places.forEach(p => {
    if (!isValidLatLon(p.lat, p.lon)) return;
    const lat = Number(p.lat), lon = Number(p.lon);
    const tooClose = placed.some(([pLat, pLon]) => Math.abs(pLat - lat) < 0.0008 && Math.abs(pLon - lon) < 0.0008);
    if (tooClose) return;
    placed.push([lat, lon]);
    bounds.push([lat, lon]);
    L.marker([lat, lon]).addTo(layer).bindPopup(`<b>${esc(shortPlaceLabel(p.name, 'Place'))}</b>`);
  });
  if (map && bounds.length > 1) map.fitBounds(bounds, { padding: [24, 24], maxZoom: 14 });
  else if (map && bounds.length === 1) map.setView(bounds[0], 13);
}

function cleanGeoapifyPlaceName(props, fallbackCity = '') {
  const rawName = String(props?.name || '').trim();
  if (rawName && !isNumberedPlaceholderName(rawName)) return rawName;
  const line1 = String(props?.address_line1 || '').trim();
  if (line1 && !isNumberedPlaceholderName(line1)) return line1;
  const formattedFirst = String(props?.formatted || '').split(',')[0].trim();
  if (formattedFirst && !isNumberedPlaceholderName(formattedFirst)) return formattedFirst;
  return fallbackCity ? `${fallbackCity}` : '';
}

async function searchPlacesAround(query, categories, limit = 20) {
  const cityLabel = String(safeValue('to') || query || '').trim();
  const loc = await geocode(indiaSearchText(query, cityLabel));
  const lat = Number(loc.lat), lon = Number(loc.lon);
  if (!hasGeoKey()) {
    const res = await fetch(`${GEOAPIFY_PLACES_PROXY_ENDPOINT}?city=${encodeURIComponent(cityLabel)}&lat=${lat}&lon=${lon}&categories=${encodeURIComponent(categories)}&limit=${Math.min(limit, 20)}`);
    if (!res.ok) return { center: [lat, lon], places: [], location: loc };
    const data = await res.json(), seen = new Set();
    const places = (data.features || []).map(f => ({ name: cleanGeoapifyPlaceName(f.properties, cityLabel), lat: Number(f.properties?.lat), lon: Number(f.properties?.lon), address: f.properties?.formatted || '' }))
      .filter(p => { if (!p.name || isNumberedPlaceholderName(p.name) || !isValidLatLon(p.lat, p.lon)) return false; const k = normalizeSpotKey(p.name, cityLabel); if (!k || seen.has(k)) return false; seen.add(k); return true; });
    return { center: [lat, lon], places, location: loc };
  }
  const url = 'https://api.geoapify.com/v2/places?categories=' + encodeURIComponent(categories) + '&filter=circle:' + lon + ',' + lat + ',15000&bias=proximity:' + lon + ',' + lat + '&limit=' + Math.min(limit, 20) + '&apiKey=' + encodeURIComponent(GEOAPIFY_API_KEY);
  const data = await geoRequest(url), seen = new Set();
  const places = (data.features || []).map(f => ({ name: cleanGeoapifyPlaceName(f.properties, cityLabel), lat: Number(f.properties?.lat), lon: Number(f.properties?.lon), address: f.properties?.formatted || '' }))
    .filter(p => { if (!p.name || isNumberedPlaceholderName(p.name) || !isValidLatLon(p.lat, p.lon)) return false; const k = normalizeSpotKey(p.name, cityLabel); if (!k || seen.has(k)) return false; seen.add(k); return true; });
  return { center: [lat, lon], places, location: loc };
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
    const map = ensureMap('stay', 'stayMap', r.center, 14);
    addMapMarkers('stay', r.places);
    if (map && r.places.length) map.setView(r.center, 14);
    renderPlaceCards('stayResults', r.places, 'stay');
    renderHotelManagerTabContent();
  } catch (e) { if ($('stayResults')) $('stayResults').innerHTML = `<p class="hint">${esc(e.message)}</p>`; }
}
async function searchTripAttractions() {
  if (!itineraryGenerated) return;
  const city = safeValue('to').trim();
  if (!city) return;
  try {
    const r = await searchPlacesAround(city, safeValue('tripExploreCategory'), 20);
    geoState.places.trip = r.places;
    if ($('tripExploreMap')) $('tripExploreMap').classList.remove('hidden');
    const map = ensureMap('trip', 'tripExploreMap', r.center, 13);
    addMapMarkers('trip', r.places);
    if (map && r.places.length) map.setView(r.center, 13);
    renderPlaceCards('tripExploreResults', r.places, 'trip');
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
    if (hasGeminiKey()) r = await fetchGeminiExplorePlaces(city, label);
    if (!r || !r.places?.length) r = await searchPlacesAround(city, category, 20);
    geoState.places.general = r.places || [];
    const fallbackCenter = (await resolveAnyIndiaCityCoords(city)) || [20.5937, 78.9629];
    ensureMap('general', 'generalExploreMap', r.center || fallbackCenter, 13);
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
    list.push(place);
    sessionStorage.setItem('damtour_pending_spots', JSON.stringify(list));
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
        spots.forEach(sp => appendSavedPlace(1, sp, 'Morning'));
        renderAIDayTabsAndMap();
        updateAmountPreviews();
        updateLiveSummary();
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
