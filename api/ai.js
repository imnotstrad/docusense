// Vercel serverless function: keeps your Anthropic API key on the server.
// POST /api/ai  { prompt: string, images?: string[] (base64 JPEG) }  ->  { text: string }

const MODEL = process.env.MODEL || "claude-sonnet-5-5";
const MAX_PROMPT_CHARS = 200000;
const MAX_IMAGES = 12;
const LIMIT = Number(process.env.RATE_LIMIT_PER_HOUR || 30); // requests per IP per hour

// Best-effort in-memory limiter (resets when the serverless instance restarts).
// For stronger protection use Vercel Firewall rate limiting or Upstash Redis.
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

  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(500).json({ error: "Server is missing ANTHROPIC_API_KEY." });

  const ip = (req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  if (limited(ip)) return res.status(429).json({ error: "Too many requests. Wait a while and try again." });

  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const prompt = typeof body.prompt === "string" ? body.prompt : "";
  const images = Array.isArray(body.images) ? body.images.slice(0, MAX_IMAGES) : [];
  if (!prompt || prompt.length > MAX_PROMPT_CHARS)
    return res.status(400).json({ error: "Document is empty or too long." });

  const content = [];
  images.forEach((data) => {
    if (typeof data === "string")
      content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } });
  });
  content.push({ type: "text", text: prompt });

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 8000,
        messages: [{ role: "user", content }],
      }),
    });
    const data = await r.json();
    if (!r.ok) {
      console.error("Anthropic error", r.status, data);
      return res.status(502).json({ error: "The AI service returned an error. Try again." });
    }
    const text = (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("\n");
    return res.status(200).json({ text });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Could not reach the AI service." });
  }
};
