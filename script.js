/* CITY BOUNDARY FILTER — replaces the old 35 km radius filter */

const cityBoundaryCache = {};

function normalizeCityName(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/greater|municipal|corporation|city|district/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function pointOnSegment(x, y, x1, y1, x2, y2) {
  const cross = (x - x1) * (y2 - y1) -
                (y - y1) * (x2 - x1);

  if (Math.abs(cross) > 1e-10) return false;

  return x >= Math.min(x1, x2) - 1e-10 &&
         x <= Math.max(x1, x2) + 1e-10 &&
         y >= Math.min(y1, y2) - 1e-10 &&
         y <= Math.max(y1, y2) + 1e-10;
}

function pointInRing(lon, lat, ring) {
  let inside = false;

  for (let i = 0, j = ring.length - 1;
       i < ring.length; j = i++) {

    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];

    if (pointOnSegment(lon, lat, xi, yi, xj, yj)) {
      return true;
    }

    const intersects =
      ((yi > lat) !== (yj > lat)) &&
      (lon < (xj - xi) * (lat - yi) /
      (yj - yi) + xi);

    if (intersects) inside = !inside;
  }

  return inside;
}

function pointInPolygon(lon, lat, geometry) {
  if (!geometry) return false;

  const polygons =
    geometry.type === "Polygon"
      ? [geometry.coordinates]
      : geometry.type === "MultiPolygon"
        ? geometry.coordinates
        : [];

  return polygons.some(polygon => {
    const outerRing = polygon[0];

    if (!pointInRing(lon, lat, outerRing)) return false;

    // Exclude holes inside the boundary.
    return !polygon.slice(1).some(hole =>
      pointInRing(lon, lat, hole)
    );
  });
}

function getGeometryBounds(geometry) {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;

  function scan(coords) {
    if (
      Array.isArray(coords) &&
      typeof coords[0] === "number"
    ) {
      const [lon, lat] = coords;
      minLon = Math.min(minLon, lon);
      minLat = Math.min(minLat, lat);
      maxLon = Math.max(maxLon, lon);
      maxLat = Math.max(maxLat, lat);
      return;
    }

    if (Array.isArray(coords)) coords.forEach(scan);
  }

  scan(geometry.coordinates);

  if (!Number.isFinite(minLon)) {
    throw new Error("City boundary coordinates are unavailable.");
  }

  return { minLon, minLat, maxLon, maxLat };
}

async function getCityBoundary(cityName) {
  const cacheKey = normalizeCityName(cityName);

  if (cityBoundaryCache[cacheKey]) {
    return cityBoundaryCache[cacheKey];
  }

  const city = await geocode(cityName);

  if (!city.place_id) {
    throw new Error("City boundary could not be identified. Try the full city name.");
  }

  const url =
    "https://api.geoapify.com/v1/boundaries/part-of" +
    "?id=" + encodeURIComponent(city.place_id) +
    "&boundaries=administrative" +
    "&geometry=geometry_5000" +
    "&apiKey=" + encodeURIComponent(GEOAPIFY_API_KEY);

  const data = await geoRequest(url);
  const features = data.features || [];

  const exactMatches = features.filter(feature => {
    const p = feature.properties || {};
    const name = normalizeCityName(p.name);
    const cityField = normalizeCityName(p.city);
    return name === cacheKey || cityField === cacheKey;
  });

  if (!exactMatches.length) {
    throw new Error(
      "A matching city boundary was not found for " +
      cityName +
      ". Results were stopped to avoid showing places outside the city."
    );
  }

  // Prefer the matching municipal/city-level boundary where available.
  exactMatches.sort((a, b) => {
    const aLevel = Number(a.properties?.datasource?.raw?.admin_level) || 99;
    const bLevel = Number(b.properties?.datasource?.raw?.admin_level) || 99;
    return aLevel - bLevel;
  });

  const boundary = exactMatches[0];

  if (!boundary.geometry ||
      !["Polygon", "MultiPolygon"].includes(boundary.geometry.type)) {
    throw new Error("The city boundary geometry is unavailable.");
  }

  const result = {
    geometry: boundary.geometry,
    bounds: getGeometryBounds(boundary.geometry),
    name: boundary.properties?.name || cityName
  };

  cityBoundaryCache[cacheKey] = result;
  return result;
}

async function searchPlacesAround(query, categories, limit = 20, opts = {}) {
  if (!hasGeoKey()) {
    throw new Error("Add your Geoapify API key in script.js before using live maps.");
  }

  const destination = $("to").value.trim();

  if (!destination) {
    throw new Error("Enter your destination city first.");
  }

  // Always use the selected destination's boundary.
  const boundary = await getCityBoundary(destination);

  // Search across the city's boundary box, not a fixed-radius circle.
  const area = await geocode(query);

  const b = boundary.bounds;

  const url =
    "https://api.geoapify.com/v2/places" +
    "?categories=" + encodeURIComponent(categories) +
    "&filter=rect:" +
    [b.minLon, b.minLat, b.maxLon, b.maxLat].join(",") +
    "&bias=proximity:" + area.lon + "," + area.lat +
    "&limit=500" +
    "&apiKey=" + encodeURIComponent(GEOAPIFY_API_KEY);

  const data = await geoRequest(url);

  const places = (data.features || [])
    .map(placeProps)
    .filter(p =>
      Number.isFinite(p.lat) &&
      Number.isFinite(p.lon) &&
      pointInPolygon(p.lon, p.lat, boundary.geometry)
    );

  return {
    center: [Number(area.lat), Number(area.lon)],
    places: places.slice(0, Math.min(limit, 20)),
    location: area,
    boundary: boundary.name
  };
}
