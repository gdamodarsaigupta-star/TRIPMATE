export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "Missing GEMINI_API_KEY on Vercel" });
  }

  try {
    const { prompt, city, days, style, budget } = req.body || {};
    if (!prompt || typeof prompt !== "string") {
      return res.status(400).json({ error: "Prompt is required" });
    }

    const dayCount = Math.min(Math.max(Number(days) || 3, 1), 14);
    const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

    const systemInstruction = `
You are an itinerary planner for Indian and global travel apps.
Follow these rules strictly:
1. Never produce a temple-only or single-category itinerary. Balance every day across diverse categories: famous landmarks, shopping malls or markets, beaches/promenades/waterfronts (when coastal), parks/gardens/viewpoints, museums/heritage, and food/cafes.
2. Geographic spread is mandatory: do NOT cluster all spots in one neighborhood or road. Distribute spots across distinct zones/areas of the target city across different days (for example, in Bengaluru, mix Central/MG Road, South/Lalbagh-JP Nagar, East/Indiranagar-Whitefield, West/Malleshwaram-Rajajinagar, North/Hebbal-Yelahanka).
3. Prioritize well-known, recognizable tourist attractions and real venues over obscure side streets, road-name-only entries, numbered stops, or dummy/placeholder names.
4. Keep place names clean, specific, and geocoder-friendly (such as Geoapify) so coordinates can be resolved accurately.
5. When asked for a multi-day itinerary, return ALL ${dayCount} requested days (day 1 through ${dayCount}) with distinct, non-duplicate real places across the entire trip.
6. Output ONLY valid JSON matching the requested schema.
`.trim();

    const contextLines = [
      city ? `Target City: ${city}` : null,
      `Duration: ${dayCount} days`,
      style ? `Travel Style: ${style}` : null,
      budget ? `Budget: ${budget}` : null,
      prompt.trim(),
    ].filter(Boolean);

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        system_instruction: {
          parts: [{ text: systemInstruction }],
        },
        contents: [
          {
            parts: [{ text: contextLines.join("\n") }],
          },
        ],
        generationConfig: {
          temperature: 0.55,
          maxOutputTokens: 4096,
          responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            required: ["city", "days"],
            properties: {
              city: { type: "STRING" },
              days: {
                type: "ARRAY",
                items: {
                  type: "OBJECT",
                  required: ["day", "spots"],
                  properties: {
                    day: { type: "INTEGER" },
                    title: { type: "STRING" },
                    zone: { type: "STRING" },
                    spots: {
                      type: "ARRAY",
                      items: {
                        type: "OBJECT",
                        required: ["name", "category"],
                        properties: {
                          name: { type: "STRING" },
                          area: { type: "STRING" },
                          category: { type: "STRING" },
                          timeSlot: { type: "STRING" },
                          entryPerPerson: { type: "INTEGER" },
                          foodPerPerson: { type: "INTEGER" },
                          localTravelTotal: { type: "INTEGER" },
                          notes: { type: "STRING" },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      }),
    });

    const data = await response.json();
    if (!response.ok) {
      return res.status(response.status).json({ error: data });
    }

    const rawText =
      data?.candidates?.[0]?.content?.parts
        ?.map((p) => p?.text || "")
        .join("")
        .trim() || "";

    let itinerary = null;
    try {
      const cleaned = rawText
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/```[\s\r\n]*$/i, "")
        .trim();
      itinerary = JSON.parse(cleaned);
    } catch {
      return res.status(502).json({
        error: "Invalid JSON returned by Gemini",
        text: rawText,
      });
    }

    const hasSpots =
      Array.isArray(itinerary?.days) &&
      itinerary.days.some((d) => Array.isArray(d?.spots) && d.spots.length > 0);

    if (!hasSpots) {
      return res.status(502).json({
        error: "Itinerary had no spots",
        itinerary,
        text: rawText,
      });
    }

    return res.status(200).json({
      itinerary,
      text: JSON.stringify(itinerary),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Server error" });
  }
}
