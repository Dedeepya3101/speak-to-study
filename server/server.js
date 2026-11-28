const express = require("express");
const fs = require("fs");
const path = require("path");
const multer = require("multer");
const pdfParse = require("pdf-parse");

const app = express();
const PORT = process.env.PORT || 3000;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "..", "public")));

const sampleNotesPath = path.join(__dirname, "..", "data", "sample-notes.json");
let defaultNotes = [];

try {
  defaultNotes = JSON.parse(fs.readFileSync(sampleNotesPath, "utf8"));
} catch (err) {
  console.error("Failed to load sample notes:", err.message);
}

const STOP_WORDS = new Set([
  "what",
  "is",
  "the",
  "a",
  "an",
  "of",
  "in",
  "to",
  "for",
  "and",
  "or",
  "explain",
  "tell",
  "me",
  "about",
  "please",
  "bhai",
  "yaar",
  "sir",
  "mam",
  "kya",
  "hai",
  "enti",
  "cheppu",
  "sollu",
  "how",
  "does",
  "work",
  "define",
]);

function normalizeText(text) {
  return (text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(text) {
  return normalizeText(text)
    .split(" ")
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word));
}

function cleanForSpeech(text) {
  return (text || "")
    .replace(/[*#_`>-]/g, " ")
    .replace(/\b1NF\b/gi, "First Normal Form")
    .replace(/\b2NF\b/gi, "Second Normal Form")
    .replace(/\b3NF\b/gi, "Third Normal Form")
    .replace(/\bTCP\b/g, "T C P")
    .replace(/\bUDP\b/g, "U D P")
    .replace(/\s+/g, " ")
    .trim();
}

function formatExtractedText(rawText) {
  const cleaned = (rawText || "").replace(/\r\n/g, "\n").trim();
  if (!cleaned) return "";

  if (/\n\s*\n/.test(cleaned)) {
    return cleaned;
  }

  const lines = cleaned
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const chunks = [];
  for (let i = 0; i < lines.length; i += 4) {
    chunks.push(lines.slice(i, i + 4).join("\n"));
  }
  return chunks.join("\n\n");
}

function parseCustomNotes(rawText) {
  const blocks = (rawText || "")
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);

  return blocks.map((block, index) => {
    const lines = block
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    const topic = lines[0].replace(/^#+\s*/, "").slice(0, 80);
    const body = lines.slice(1).join(" ") || lines[0];
    return {
      id: `custom-${index + 1}`,
      subject: "Uploaded Notes",
      topic,
      keywords: tokenize(block),
      summary: body,
      vivaQuestion: `In your own words, what is the key takeaway of ${topic}?`,
    };
  });
}

function retrieveBestMatch(query, notesPool) {
  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) {
    return { match: null, score: 0 };
  }

  let bestItem = null;
  let bestScore = 0;

  for (const item of notesPool) {
    const searchable = normalizeText(
      `${item.topic} ${item.subject} ${(item.keywords || []).join(" ")} ${item.summary}`,
    );
    let score = 0;

    for (const token of queryTokens) {
      if (normalizeText(item.topic).includes(token)) {
        score += 3;
      } else if (
        (item.keywords || []).some((k) => normalizeText(k).includes(token))
      ) {
        score += 2;
      } else if (searchable.includes(token)) {
        score += 1;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestItem = item;
    }
  }

  return { match: bestItem, score: bestScore };
}

function extractDriveId(url) {
  const docMatch = (url || "").match(/\/document\/d\/([a-zA-Z0-9_-]+)/);
  if (docMatch) return { id: docMatch[1], kind: "doc" };

  const fileMatch = (url || "").match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (fileMatch) return { id: fileMatch[1], kind: "file" };

  const openMatch = (url || "").match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (openMatch) return { id: openMatch[1], kind: "file" };

  return null;
}

app.get("/api/status", (req, res) => {
  const hasOptionalKey = Boolean(process.env.OPTIONAL_LLM_API_KEY);
  res.json({
    status: "ok",
    mode: hasOptionalKey ? "enhanced" : "zero-key-local",
    message: hasOptionalKey
      ? "Optional external API key detected."
      : "Key not set — running in built-in zero-key local study mode.",
    topics: defaultNotes.map((n) => ({
      id: n.id,
      subject: n.subject,
      topic: n.topic,
    })),
  });
});

app.get("/api/notes", (req, res) => {
  res.json({ notes: defaultNotes });
});

app.post("/api/import-pdf", upload.single("pdfFile"), async (req, res) => {
  try {
    if (!req.file) {
      return res
        .status(400)
        .json({ ok: false, error: "Please select a PDF file first." });
    }
    const parsed = await pdfParse(req.file.buffer);
    const text = formatExtractedText(parsed.text);
    if (!text) {
      return res.status(400).json({
        ok: false,
        error:
          "No readable text found in this PDF (scanned image PDFs need selectable text).",
      });
    }
    return res.json({ ok: true, text, source: req.file.originalname });
  } catch (err) {
    return res
      .status(500)
      .json({ ok: false, error: "Failed to read PDF file." });
  }
});

app.post("/api/import-drive", async (req, res) => {
  try {
    const { url } = req.body || {};
    const info = extractDriveId(url);
    if (!info) {
      return res.status(400).json({
        ok: false,
        error: "Paste a valid public Google Docs or Google Drive file link.",
      });
    }

    const fetchUrl =
      info.kind === "doc"
        ? `https://docs.google.com/document/d/${info.id}/export?format=txt`
        : `https://drive.google.com/uc?export=download&id=${info.id}`;

    const response = await fetch(fetchUrl);
    if (!response.ok) {
      return res.status(400).json({
        ok: false,
        error:
          "Could not access link. Make sure sharing is set to 'Anyone with the link'.",
      });
    }

    const contentType = response.headers.get("content-type") || "";
    let extracted = "";

    if (contentType.includes("application/pdf")) {
      const arrayBuffer = await response.arrayBuffer();
      const parsed = await pdfParse(Buffer.from(arrayBuffer));
      extracted = formatExtractedText(parsed.text);
    } else {
      const raw = await response.text();
      if (
        raw.trim().startsWith("<!DOCTYPE html") ||
        raw.includes("ServiceLogin")
      ) {
        return res.status(400).json({
          ok: false,
          error:
            "File is private or requires sign-in. Set sharing to 'Anyone with the link'.",
        });
      }
      extracted = formatExtractedText(raw);
    }

    if (!extracted) {
      return res
        .status(400)
        .json({ ok: false, error: "The linked file had no readable text." });
    }

    return res.json({ ok: true, text: extracted, source: "Google Drive Link" });
  } catch (err) {
    return res
      .status(500)
      .json({ ok: false, error: "Error fetching Google Drive link." });
  }
});

app.post("/api/ask", (req, res) => {
  const { query, customNotes, mode } = req.body || {};

  if (!query || query.trim().length < 2) {
    return res.json({
      ok: false,
      fallback: true,
      spokenText:
        "I could not catch that clearly. Please speak your topic or question again.",
      displayText:
        "Low audio or unclear input detected. Try asking about Deadlock, Banker's Algorithm, Normalization, TCP vs UDP, or Overfitting.",
      vivaQuestion: null,
    });
  }

  const customPool = parseCustomNotes(customNotes);
  const notesPool =
    customPool.length > 0 ? [...customPool, ...defaultNotes] : defaultNotes;
  const { match, score } = retrieveBestMatch(query, notesPool);

  if (!match || score < 2) {
    const availableTopics = notesPool
      .slice(0, 4)
      .map((n) => n.topic)
      .join(", ");
    return res.json({
      ok: false,
      fallback: true,
      spokenText: `I did not find that topic in your loaded notes. You can ask me about ${cleanForSpeech(availableTopics)}.`,
      displayText: `Topic not matched in loaded notes. Available topics: ${availableTopics}.`,
      vivaQuestion: null,
    });
  }

  const answerText =
    mode === "viva"
      ? `Here is a quick revision check on ${match.topic}. ${match.summary} Now answer this viva question: ${match.vivaQuestion}`
      : `${match.topic}: ${match.summary}`;

  return res.json({
    ok: true,
    fallback: false,
    topic: match.topic,
    subject: match.subject,
    displayText: match.summary,
    spokenText: cleanForSpeech(answerText),
    vivaQuestion: match.vivaQuestion,
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Speak-to-Study server running on http://localhost:${PORT}`);
});
