const path = require("path");
const express = require("express");
const cors = require("cors");
const sqlite3 = require("sqlite3").verbose();
const countries = require("world-countries");

const app = express();
const PORT = process.env.PORT || 3000;

const dbPath = process.env.DB_PATH || path.join(__dirname, "data.db");
const db = new sqlite3.Database(dbPath);

app.use(cors());
app.use(express.json({ limit: "1mb" }));

db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      country TEXT NOT NULL,
      institution TEXT NOT NULL,
      challenge TEXT NOT NULL,
      youth_role TEXT NOT NULL,
      youth_solution TEXT NOT NULL,
      support_needed TEXT NOT NULL,
      one_word TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);
});

function normalizeText(value) {
  return String(value || "").trim();
}

function limitText(value, maxLength) {
  return normalizeText(value).slice(0, maxLength);
}

function resolveCountryCenter(inputCountry) {
  const query = normalizeText(inputCountry).toLowerCase();
  if (!query) return null;

  const match = countries.find((country) => {
    const names = [
      country.name?.common,
      country.name?.official,
      ...(country.altSpellings || []),
    ]
      .filter(Boolean)
      .map((n) => String(n).toLowerCase());

    return names.includes(query);
  });

  if (!match || !Array.isArray(match.latlng) || match.latlng.length < 2) {
    return null;
  }

  return {
    normalizedCountry: match.name.common,
    latitude: Number(match.latlng[0]),
    longitude: Number(match.latlng[1]),
  };
}

function validatePayload(body) {
  const payload = {
    country: limitText(body.country, 100),
    institution: limitText(body.institution, 140),
    challenge: limitText(body.challenge, 350),
    youthRole: limitText(body.youthRole, 350),
    youthSolution: limitText(body.youthSolution, 350),
    supportNeeded: limitText(body.supportNeeded, 350),
    oneWord: limitText(body.oneWord, 40),
  };

  const required = [
    "country",
    "institution",
    "challenge",
    "youthRole",
    "youthSolution",
    "supportNeeded",
    "oneWord",
  ];

  for (const field of required) {
    if (!payload[field]) {
      return { error: `Please complete the ${field} field.` };
    }
  }

  const location = resolveCountryCenter(payload.country);
  if (!location) {
    return {
      error:
        "Country name was not recognized. Please enter an official country name (example: India, Kenya, Brazil).",
    };
  }

  return { payload, location };
}

app.get("/api/submissions", (_req, res) => {
  db.all(
    `
    SELECT id, country, institution, challenge, youth_role AS youthRole,
           youth_solution AS youthSolution, support_needed AS supportNeeded,
           one_word AS oneWord, latitude, longitude, created_at AS createdAt
    FROM submissions
    ORDER BY created_at DESC
  `,
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: "Failed to load submissions." });
      }
      return res.json({ submissions: rows });
    }
  );
});

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.post("/api/submissions", (req, res) => {
  const { payload, location, error } = validatePayload(req.body);
  if (error) return res.status(400).json({ error });

  const stmt = db.prepare(`
    INSERT INTO submissions
    (country, institution, challenge, youth_role, youth_solution, support_needed, one_word, latitude, longitude)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    location.normalizedCountry,
    payload.institution,
    payload.challenge,
    payload.youthRole,
    payload.youthSolution,
    payload.supportNeeded,
    payload.oneWord,
    location.latitude,
    location.longitude,
    function onInsert(err) {
      if (err) {
        return res.status(500).json({ error: "Failed to save response." });
      }
      return res.json({
        id: this.lastID,
        message: "Response saved.",
      });
    }
  );
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Global Youth Adaptation Map running at http://localhost:${PORT}`);
});
