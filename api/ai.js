/ Vercel serverless function: keeps your Google Gemini API key on the server.
// POST /api/ai { prompt: string, images?: string[] (base64 JPEG) } -> { text: string }

const MODEL = process.env.MODEL || "gemini-2.5-flash";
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

module.exports = async (req, res) => {
  // 1. Enable CORS so your frontend can communicate with this backend API
  res.setHeader("Access-Control-Allow-Credentials", true);
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS,PATCH,DELETE,POST,PUT");
  res.setHeader("Access-Control-Allow-Headers", "X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version");

  // Handle preflight OPTIONS request
  if (req.method === "OPTIONS") {
    res.status(200).end();
    return;
  }

  // 2. Only allow POST requests
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

  // 3. Simple Rate Limiting Check
  const ip = req.headers["x-forwarded-for"] || req.socket.remoteAddress || "anonymous";
  if (limited(ip)) {
    return res.status(429).json({ error: "Rate limit exceeded. Please try again later." });
  }

  try {
    const { prompt, images } = req.body;

    // Validate prompt presence
    if (!prompt) {
      return res.status(400).json({ error: "Missing 'prompt' in request body." });
    }

    // Enforce prompt length boundaries
    if (prompt.length > MAX_PROMPT_CHARS) {
      return res.status(400).json({ error: Prompt exceeds maximum character limit of ${MAX_PROMPT_CHARS}. });
    }

    // 4. Resolve the Gemini API Key from Vercel Environment Variables
    const key = process.env.GEMINI_API_KEY;
    if (!key) {
      console.error("Environment variable 'GEMINI_API_KEY' is missing on Vercel.");
      return res.status(500).json({ error: "API configuration error. Missing API key on server." });
    }

    // 5. Construct the final URL with the valid key and MODEL
    const url = https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${key};

    // 6. Build the payload contents for Gemini (handles text + optional images)
    const parts = [{ text: prompt }];

    if (images && Array.isArray(images)) {
      if (images.length > MAX_IMAGES) {
        return res.status(400).json({ error: Too many images. Max allowed is ${MAX_IMAGES}. });
      }
      for (const imgBase64 of images) {
        // Assume base64 string format: "data:image/jpeg;base64,..." or pure base64 bytes
        const cleanBase64 = imgBase64.includes("base64,") ? imgBase64.split("base64,") <inline-citation-chip>1</inline-citation-chip> : imgBase64;
        parts.push({
          inlineData: {
            mimeType: "image/jpeg",
            data: cleanBase64
          }
        });
      }
    }

    // 7. Make the request to Gemini API
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        contents: [{ parts }]
      })
    });

    const data = await response.json();

    if (!response.ok) {
      console.error("Gemini API Error details:", data);
      return res.status(response.status).json({ error: data.error?.message || "Error from Gemini API." });
    }

    // 8. Extract the markdown text result from Gemini's response structure
    const outputText = data.candidates?.[0]?.content?.parts?.[0]?.text || "No response text generated.";
    return res.status(200).json({ text: outputText });

  } catch (err) {
    console.error("Internal Server Crash:", err);
    return res.status(500).json({ error: "Internal Server Error", details: err.message });
  }
};
