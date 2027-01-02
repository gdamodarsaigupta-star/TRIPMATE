// api/generate.js (Vercel Serverless Function)
const ALLOWED_MODELS = [
  "gemini-3-flash",
  "gemini-2.5-flash",
  "gemini-2.0-flash"
];

function setCorsHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

function extractFirstJsonObject(raw) {
  const cleaned = String(raw || "")
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

function extractFirstJsonArray(raw) {
  const cleaned = String(raw || "")
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function buildExplorePrompt({ city, category, rawPrompt }) {
  const cleanCity = String(city || "India").trim();
  const cleanCategory = String(category || "Popular Places").trim();
  const extraHint = String(rawPrompt || "").trim();

  return [
    `List 12 to 15 of the MOST FAMOUS, ICONIC, widely recognized ${cleanCategory} across the ENTIRE city of ${cleanCity}, India.`,
    `CRITICAL GEOGRAPHY & QUALITY RULES:`,
    `- Spread across DIFFERENT neighborhoods/zones of ${cleanCity}.`,
    `- Prioritize major tourist landmarks, famous temples, renowned beaches, historic forts, museums, and top-rated attractions.`,
    `- EXCLUDE roads, streets, zones, wards, hospitals, clinics, municipal divisions, small shops, malls, jewellers, or PIN codes.`,
    extraHint ? `Additional user preference: ${extraHint}` : "",
    `Return ONLY valid JSON array (no markdown, no explanation) of objects with keys: "name", "category", "address", "area".`
  ].filter(Boolean).join("\n");
}

function buildItineraryPrompt({ prompt, city, days, style }) {
  const cleanCity = String(city || "India").trim();
  const dayCount = Math.max(1, Math.min(14, Number(days) || 3));
  const cleanStyle = String(style || "Balanced").trim();
  const userNotes = String(prompt || "").trim();

  return [
    `Plan a ${dayCount}-day sightseeing trip in ${cleanCity}, India.`,
    `Style/categories: ${cleanStyle}.`,
    userNotes ? `Extra preferences (still obey all rules below): ${userNotes}` : "",
    `Return STRICT JSON only (no markdown, no explanation) in this exact shape:`,
    `{`,
    `  "days": [`,
    `    {`,
    `      "day": 1,`,
    `      "spots": [`,
    `        {`,
    `          "name": "Exact Famous Landmark Name in ${cleanCity}",`,
    `          "category": "Temples | Historical Places | Nature & Waterfalls | Parks | Museums | Beaches",`,
    `          "timeSlot": "Morning",`,
    `          "entryPerPerson": 100,`,
    `          "foodPerPerson": 150,`,
    `          "localTravelTotal": 100,`,
    `          "address": "Distinct Area/Neighborhood in ${cleanCity}"`,
    `        }`,
    `      ]`,
    `    }`,
    `  ]`,
    `}`,
    `STRICT RULES:`,
    `1. Every day from 1 to ${dayCount} MUST have EXACTLY 3 distinct, famous, real tourist landmarks in ${cleanCity}.`,
    `2. Spread spots across DIFFERENT parts of ${cleanCity} across the trip.`,
    `3. NEVER return roads, streets, zones, wards, hospitals, shopping complexes, jewellers, supermarkets, or PIN codes.`,
    `4. No duplicate spots across days. No numbered/dummy names.`
  ].filter(Boolean).join("\n");
}

function isLowSignalPlace(name) {
  const n = String(name || "").toLowerCase().trim();
  if (!n) return true;

  // Block malls, shops, PINs, roads/zones/hospitals/admin divisions
  const blockedPatterns = [
    /\b(jewel|jewellers|jewellery|shopping\s*mall|shopping\s*complex|kirana|supermarket|pincode|pin\s*code|\b\d{6}\b)\b/,
    /\b(road|rd\.?|street|st\.?|lane|zone\s*\d+|ward\s*\d+|hospital|clinic|nagar|colony|layout|division)\b/,
    /^(cannon|george frederick samuel robinson|pitti theagaraya chetty)$/i
  ];

  return blockedPatterns.some((re) => re.test(n));
}

function normalizeDaysArray(rawDays, city, dayCount) {
  const slots = ["Morning", "Afternoon", "Evening"];
  const used = new Set();

  return Array.from({ length: dayCount }, (_, idx) => {
    const dayNum = idx + 1;
    const srcDay = Array.isArray(rawDays)
      ? rawDays.find((d) => Number(d?.day) === dayNum) || rawDays[idx] || {}
      : {};
    const rawSpots = Array.isArray(srcDay?.spots)
      ? srcDay.spots
      : Array.isArray(srcDay?.stops)
      ? srcDay.stops
      : [];

    const spots = [];
    for (const sp of rawSpots) {
      const name = String(sp?.name || "").trim();
      const key = name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      if (!name || !key || used.has(key) || isLowSignalPlace(name)) continue;
      used.add(key);
      const sIdx = spots.length;
      spots.push({
        name,
        category: String(sp?.category || "Historical Places").trim(),
        timeSlot: String(sp?.timeSlot || sp?.time || slots[sIdx] || "Evening").trim(),
        entryPerPerson: Number(sp?.entryPerPerson) || 120,
        foodPerPerson: Number(sp?.foodPerPerson) || (sIdx === 1 ? 180 : 140),
        localTravelTotal: Number(sp?.localTravelTotal) || (sIdx === 0 ? 0 : 100),
        address: String(sp?.address || city).trim()
      });
      if (spots.length === 3) break;
    }

    return { day: dayNum, spots };
  });
}

export default async function handler(req, res) {
  setCorsHeaders(res);

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: "Missing GEMINI_API_KEY in Vercel environment variables."
    });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const city = String(body.city || "").trim();
    const days = Math.max(1, Math.min(14, Number(body.days) || 3));
    const isExploreOnly =
      !body.days &&
      (/Return ONLY valid JSON array/i.test(String(body.prompt || "")) ||
        body.mode === "explore" ||
        Boolean(body.category));

    const finalPrompt = isExploreOnly
      ? buildExplorePrompt({
          city,
          category: body.category || body.style,
          rawPrompt: body.prompt
        })
      : buildItineraryPrompt({
          prompt: body.prompt,
          city,
          days,
          style: body.style
        });

    let rawText = "";
    let lastError = null;
    let usedModel = null;

    for (const model of ALLOWED_MODELS) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const geminiRes = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: finalPrompt }] }],
          generationConfig: {
            temperature: 0.4,
            responseMimeType: "application/json"
          }
        })
      });

      const data = await geminiRes.json().catch(() => ({}));
      if (!geminiRes.ok) {
        lastError = data?.error?.message || `Gemini API HTTP ${geminiRes.status}`;
        continue;
      }

      rawText =
        data?.candidates?.[0]?.content?.parts
          ?.map((p) => p?.text || "")
          .join("")
          .trim() || "";

      if (rawText) {
        usedModel = model;
        break;
      }
    }

    if (!rawText) {
      return res.status(502).json({
        error: lastError || "Empty response from Gemini API."
      });
    }

    if (isExploreOnly) {
      const arr = (extractFirstJsonArray(rawText) || []).filter(
        (item) => item?.name && !isLowSignalPlace(item.name)
      );
      return res.status(200).json({
        model: usedModel,
        places: arr,
        text: JSON.stringify(arr)
      });
    }

    const obj = extractFirstJsonObject(rawText);
    const arrFallback = !obj ? extractFirstJsonArray(rawText) : null;
    const rawDays = Array.isArray(obj?.days)
      ? obj.days
      : Array.isArray(obj?.itinerary?.days)
      ? obj.itinerary.days
      : arrFallback || [];

    const normalizedDays = normalizeDaysArray(rawDays, city, days);

    return res.status(200).json({
      model: usedModel,
      itinerary: { days: normalizedDays },
      text: JSON.stringify(normalizedDays)
    });
  } catch (err) {
    return res.status(500).json({
      error: err?.message || "Unexpected server error in /api/generate."
    });
  }
}
