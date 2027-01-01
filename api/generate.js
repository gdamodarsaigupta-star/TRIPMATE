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

    const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

    const systemInstruction = `
You are an itinerary planner for Indian and global travel apps.
Follow these rules strictly:
1. Never produce a temple-only or single-category itinerary. Balance every day across diverse categories: famous landmarks, shopping malls or markets, beaches/promenades/waterfronts (when coastal), parks/gardens/viewpoints, museums/heritage, and food/cafes.
2. Prioritize well-known, recognizable tourist attractions and real venues over obscure side streets, numbered stops, or dummy/default/placeholder names.
3. Do NOT ban street names outright—if a genuinely famous tourist spot is located on or known by a street/road (for example, a historic bazaar or promenade), include it naturally with its landmark name and context.
4. Keep place names clean, specific, and geocoder-friendly (such as Geoapify) so coordinates can be resolved accurately.
5. When asked for a multi-day itinerary, return ALL requested days with distinct, non-duplicate real places.
`.trim();

    const contextLines = [
      city ? `Target City: ${city}` : null,
      days ? `Duration: ${days} days` : null,
      style ? `Travel Style: ${style}` : null,
      budget ? `Budget: ${budget}` : null,
      prompt.trim(),
    ].filter(Boolean);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25000);

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemInstruction }],
        },
        contents: [
          {
            parts: [{ text: contextLines.join("\n") }],
          },
        ],
        generationConfig: {
          temperature: 0.5,
          responseMimeType: "application/json",
        },
      }),
    });

    clearTimeout(timeoutId);

    const data = await response.json();
    if (!response.ok) {
      return res.status(response.status).json({ error: data });
    }

    const text =
      data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";

    return res.status(200).json({ text, raw: data });
  } catch (err) {
    if (err?.name === "AbortError") {
      return res.status(504).json({ error: "Gemini request timed out" });
    }
    return res.status(500).json({ error: err.message || "Server error" });
  }
}
