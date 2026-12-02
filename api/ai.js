// Vercel serverless function: keeps your Google Gemini API key on the server.
// POST /api/ai { prompt: string, images?: string[] (base64 JPEG/PNG) } -> { text: string }

const MODEL = process.env.MODEL || "gemini-3.5-flash-lite";
const MODEL = process.env.MODEL || "gemini-3.8-flash";
const MAX_PROMPT_CHARS = 200000;
const MAX_IMAGES = 12;
const LIMIT = Number(process.env.RATE_LIMIT_PER_HOUR || 30); // requests per IP per hour

// Best-effort in-memory limiter (resets when the serverless instance restarts).
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 3600000);
  if (arr.length >= LIMIT) {
    hits.set(ip, arr);
    return true;
  }
  arr.push(now);
  hits.set(ip, arr);
  return false;
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

module.exports = async (req, res) => {
  // CORS, so the frontend can call this from anywhere.
  res.setHeader("Access-Control-Allow-Credentials", true);
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS,PATCH,DELETE,POST,PUT");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version"
  );

  if (req.method === "OPTIONS") {
    res.statusCode = 200;
    res.end();
    return;
  }

  if (req.method !== "POST") {
    return send(res, 405, { error: "Method not allowed. Use POST." });
  }

  const ip =
    (req.headers["x-forwarded-for"] || "").split(",")[0].trim() ||
    (req.socket && req.socket.remoteAddress) ||
    "anonymous";
  if (limited(ip)) {
    return send(res, 429, { error: "Rate limit exceeded. Please try again later." });
  }

  try {
    const body = req.body || {};
    const prompt = body.prompt;
    const images = body.images;

    if (!prompt) {
      return send(res, 400, { error: "Missing 'prompt' in request body." });
    }
    if (typeof prompt !== "string") {
      return send(res, 400, { error: "'prompt' must be a string." });
    }
    if (prompt.length > MAX_PROMPT_CHARS) {
      return send(res, 400, {
        error: `Prompt exceeds maximum character limit of ${MAX_PROMPT_CHARS}.`,
      });
    }
    if (images && (!Array.isArray(images) || images.length > MAX_IMAGES)) {
      return send(res, 400, {
        error: `Too many images. Max allowed is ${MAX_IMAGES}.`,
      });
    }

    const key = process.env.GEMINI_API_KEY;
    if (!key) {
      console.error("Environment variable 'GEMINI_API_KEY' is missing.");
      return send(res, 500, {
        error: "API configuration error. Missing GEMINI_API_KEY on the server.",
      });
    }

    const url =
      "https://generativelanguage.googleapis.com/v1beta/models/" +
      encodeURIComponent(MODEL) +
      ":generateContent?key=" +
      encodeURIComponent(key);

    const parts = [{ text: prompt }];
    for (const img of images || []) {
      if (typeof img !== "string" || !img) continue;
      const comma = img.indexOf("base64,");
      const data = comma > -1 ? img.slice(comma + 7) : img;
      const mimeType = comma > -1 ? img.slice(5, comma) || "image/jpeg" : "image/jpeg";
      parts.push({ inlineData: { mimeType, data } });
    }

    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 8192 },
      }),
    });

    let data = {};
    try {
      data = await response.json();
    } catch (e) {
      data = {};
    }

    if (!response.ok) {
      console.error("Gemini API error:", data);
      return send(res, response.status, {
        error: (data.error && data.error.message) || "Error from the Gemini API.",
      });
    }

    const candidate = (data.candidates || [])[0] || {};
    const outParts = (candidate.content && candidate.content.parts) || [];
    const text =
      outParts
        .map((p) => p.text || "")
        .join("")
        .trim() || "No response text generated.";

    return send(res, 200, { text });
  } catch (err) {
    console.error("Internal server error:", err);
    return send(res, 500, {
      error: "Internal Server Error",
      details: err && err.message,
    });
  }
};
