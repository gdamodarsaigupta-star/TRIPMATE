// api/generate.js (Vercel Serverless Function)
// Connects Vercel env GEMINI_API_KEY to Gemini API and returns
// both { itinerary: { days: [...] }, text: JSON_STRING } for compatibility.

const ALLOWED_MODELS = [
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

function buildItineraryPrompt({ prompt, city, days, style }) {
  const cleanCity = String(city || "India").trim();
  const dayCount = Math.max(1, Math.min(14, Number(days) || 3));
  const cleanStyle = String(style || "Balanced").trim();

  return [
    prompt ? String(prompt).trim() : `Plan a ${dayCount}-day trip in ${cleanCity}, India.`,
    `Style/categories: ${cleanStyle}.`,
    `Return STRICT JSON only (no markdown, no explanation) in this exact shape:`,
    `{`,
    `  "days": [`,
    `    {`,
    `      "day": 1,`,
    `      "spots": [`,
    `        {`,
    `          "name": "Exact Famous Place Name in ${cleanCity}",`,
    `          "category": "Temples | Historical Places | Nature & Waterfalls | Parks | Malls | Beaches",`,
    `          "timeSlot": "Morning",`,
    `          "entryPerPerson": 100,`,
    `          "foodPerPerson": 150,`,
    `          "localTravelTotal": 100`,
    `          "address": "Area in ${cleanCity}"`,
    `        }`,
    `      ]`,
    `    }`,
    `  ]`,
    `}`,
    `Rules: Every day from 1 to ${dayCount} MUST have EXACTLY 3 distinct, famous, real tourist spots in ${cleanCity}. No duplicate spots across days. No numbered/dummy names.`
  ].join("\n");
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
      if (!name || !key || used.has(key)) continue;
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
    const isExploreOnly = !body.days && /Return ONLY valid JSON array/i.test(String(body.prompt || ""));

    const finalPrompt = isExploreOnly
      ? String(body.prompt).trim()
      : buildItineraryPrompt({
          prompt: body.prompt,
          city,
          days,
          style: body.style
        });

    let rawText = "";
    let lastError = null;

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

      if (rawText) break;
    }

    if (!rawText) {
      return res.status(502).json({
        error: lastError || "Empty response from Gemini API."
      });
    }

    if (isExploreOnly) {
      const arr = extractFirstJsonArray(rawText) || [];
      return res.status(200).json({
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
      itinerary: { days: normalizedDays },
      text: JSON.stringify(normalizedDays)
    });
  } catch (err) {
    return res.status(500).json({
      error: err?.message || "Unexpected server error in /api/generate."
    });
  }
}
