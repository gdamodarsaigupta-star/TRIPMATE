export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "Missing GEMINI_API_KEY on Vercel" });
  }

  try {
    const {
      prompt,
      systemPrompt,
      temperature = 0.6,
      maxTokens = 2048,
    } = req.body || {};

    if (!prompt || typeof prompt !== "string") {
      return res.status(400).json({ error: "Prompt is required" });
    }

    const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const defaultQualityRules = [
      "Return concise, high-quality travel itineraries using only real, well-known tourist spots (no dummy or placeholder names).",
      "Plan exactly 3 spots per day.",
      "Mix categories across each day (e.g., temples, nature, cultural/heritage, viewpoints) instead of putting only beaches in a single day.",
      "If a spot is blocked, closed, or impractical, swap it with an appropriate real alternative.",
    ].join(" ");

    const finalSystemInstruction = systemPrompt
      ? `${systemPrompt}\n\n${defaultQualityRules}`
      : defaultQualityRules;

    const payload = {
      systemInstruction: {
        parts: [{ text: finalSystemInstruction }],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: prompt }],
        },
      ],
      generationConfig: {
        temperature,
        maxOutputTokens: maxTokens,
      },
    };

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json();
    if (!response.ok) {
      return res.status(response.status).json({ error: data });
    }

    const parts = data?.candidates?.[0]?.content?.parts || [];
    const text = parts.map((p) => p?.text || "").join("");

    return res.status(200).json({ text, raw: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Server error" });
  }
}
