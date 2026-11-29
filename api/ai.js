// Vercel serverless function: keeps your Google Gemini API key on the server.
// POST /api/ai  { prompt: string, images?: string[] (base64 JPEG) }  ->  { text: string }

const MODEL = process.env.MODEL || "gemini-2.5-flash";
const MAX_PROMPT_CHARS = 200000;
const MAX_IMAGES = 12;
const LIMIT = Number(process.env.RATE_LIMIT_PER_HOUR || 30); // requests per IP per hour

// Best-effort in-memory limiter (resets when the serverless instance restarts).
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 3600000);
  if (arr.length >= LIMIT) { hits.set(ip, arr); return true; }
  arr.push(now);
  hits.set(ip, arr);
  return false;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: "Server is missing GEMINI_API_KEY." });

  const ip = (req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  if (limited(ip)) return res.status(429).json({ error: "Too many requests. Wait a while and try again." });

  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const prompt = typeof body.prompt === "string" ? body.prompt : "";
  const images = Array.isArray(body.images) ? body.images.slice(0, MAX_IMAGES) : [];
  if (!prompt || prompt.length > MAX_PROMPT_CHARS)
    return res.status(400).json({ error: "Document is empty or too long." });

  // Build content parts for Gemini's API format
  const parts = [];
  
  // Add images first if they exist
  images.forEach((data) => {
    if (typeof data === "string") {
      parts.push({
        inlineData: {
          mimeType: "image/jpeg",
          data: data
        }
      });
    }
  });

  // Add the main prompt text
  parts.push({ text: prompt });

  try {
    const url = https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${key};
    const r = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: {
          maxOutputTokens: 8000,
        }
      }),
    });
    
    const data = await r.json();
    if (!r.ok) {
      console.error("Gemini error", r.status, data);
      return res.status(502).json({ error: "The AI service returned an error. Try again." });
    }
    
    // Extract the generated text from Gemini's response structure
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
    return res.status(200).json({ text });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Could not reach the AI service." });
  }
};
