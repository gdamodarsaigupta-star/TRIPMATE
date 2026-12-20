export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const q = String(req.query?.q || '').trim();
  const city = String(req.query?.city || '').trim();
  const country = String(req.query?.country || 'IN').trim();
  const token = process.env.MAPBOX_ACCESS_TOKEN;

  if (q.length < 2) {
    return res.status(200).json({ suggestions: [] });
  }

  if (!token) {
    return res.status(500).json({ error: 'MAPBOX_ACCESS_TOKEN missing in Vercel env' });
  }

  try {
    const queryText = city && !q.toLowerCase().includes(city.toLowerCase())
      ? `${q}, ${city}`
      : q;

    const url =
      `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(queryText)}.json` +
      `?country=${encodeURIComponent(country)}&autocomplete=true&limit=6&access_token=${encodeURIComponent(token)}`;

    const response = await fetch(url);
    if (!response.ok) {
      return res.status(response.status).json({ error: `Mapbox HTTP ${response.status}` });
    }

    const data = await response.json();
    const suggestions = (data.features || []).map(f => ({
      name: f.text || (f.place_name ? f.place_name.split(',')[0] : q),
      formatted: f.place_name || q,
      lat: f.center?.[1],
      lon: f.center?.[0]
    }));

    return res.status(200).json({ suggestions });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Mapbox request failed' });
  }
}
