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
2. Prioritize well-known, recognizable tourist attractions and real venues over obscure side streets, numbered stops, or dummy/default/placeholder names.
3. Do NOT ban street names outright—if a genuinely famous tourist spot is located on or known by a street/road (for example, a historic bazaar or promenade), include it naturally with its landmark name and context.
4. Keep place names clean, specific, and geocoder-friendly (such as Geoapify) so coordinates can be resolved accurately.
5. When asked for a multi-day itinerary, return ALL ${dayCount} requested days with distinct, non-duplicate real places.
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
          temperature: 0.4,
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
                    spots: {
                      type: "ARRAY",
                      minItems: 3,
                      items: {
                        type: "OBJECT",
                        required: ["name", "category"],
                        properties: {
                          name: { type: "STRING" },
                          category: { type: "STRING" },
                          timeSlot: { type: "STRING" },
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
        .replace(/```$/i, "")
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
