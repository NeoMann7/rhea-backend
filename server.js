const fs = require("fs");
const path = require("path");
const express = require("express");
const cors = require("cors");
const countries = require("world-countries");

const app = express();
const PORT = process.env.PORT || 3000;

const dataPath = process.env.DATA_PATH || path.join(__dirname, "data.json");

app.use(cors());
app.use(express.json({ limit: "1mb" }));

function ensureDataFile() {
  if (fs.existsSync(dataPath)) return;
  const initial = { lastId: 0, submissions: [] };
  fs.writeFileSync(dataPath, JSON.stringify(initial, null, 2), "utf8");
}

function readStore() {
  ensureDataFile();
  const raw = fs.readFileSync(dataPath, "utf8");
  const parsed = JSON.parse(raw || "{}");
  return {
    lastId: Number(parsed.lastId || 0),
    submissions: Array.isArray(parsed.submissions) ? parsed.submissions : [],
  };
}

function writeStore(store) {
  fs.writeFileSync(dataPath, JSON.stringify(store, null, 2), "utf8");
}

function csvCell(value) {
  const safe = String(value ?? "").replace(/"/g, "\"\"");
  return `"${safe}"`;
}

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
    name: limitText(body.name, 100),
    country: limitText(body.country, 100),
    institution: limitText(body.institution, 140),
    challenge: limitText(body.challenge, 350),
    youthRole: limitText(body.youthRole, 350),
    youthSolution: limitText(body.youthSolution, 350),
    supportNeeded: limitText(body.supportNeeded, 350),
    oneWord: limitText(body.oneWord, 40),
  };

  const required = [
    "name",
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
  try {
    const store = readStore();
    const submissions = [...store.submissions].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    return res.json({ submissions });
  } catch (_error) {
    return res.status(500).json({ error: "Failed to load submissions." });
  }
});

app.get("/api/countries", (_req, res) => {
  const countryNames = countries
    .map((country) => country.name?.common)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
  return res.json({ countries: countryNames });
});

app.get("/api/export", (_req, res) => {
  try {
    const store = readStore();
    const submissions = [...store.submissions].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );

    const headers = [
      "id",
      "createdAt",
      "name",
      "country",
      "institution",
      "challenge",
      "youthRole",
      "youthSolution",
      "supportNeeded",
      "oneWord",
      "latitude",
      "longitude",
    ];

    const lines = [headers.map(csvCell).join(",")];
    for (const item of submissions) {
      lines.push(
        [
          item.id,
          item.createdAt,
          item.name,
          item.country,
          item.institution,
          item.challenge,
          item.youthRole,
          item.youthSolution,
          item.supportNeeded,
          item.oneWord,
          item.latitude,
          item.longitude,
        ]
          .map(csvCell)
          .join(",")
      );
    }

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="youth-adaptation-submissions.csv"`
    );
    return res.send(lines.join("\n"));
  } catch (_error) {
    return res.status(500).json({ error: "Failed to export submissions." });
  }
});

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.post("/api/submissions", (req, res) => {
  const { payload, location, error } = validatePayload(req.body);
  if (error) return res.status(400).json({ error });
  try {
    const store = readStore();
    const nextId = store.lastId + 1;
    const submission = {
      id: nextId,
      name: payload.name,
      country: location.normalizedCountry,
      institution: payload.institution,
      challenge: payload.challenge,
      youthRole: payload.youthRole,
      youthSolution: payload.youthSolution,
      supportNeeded: payload.supportNeeded,
      oneWord: payload.oneWord,
      latitude: location.latitude,
      longitude: location.longitude,
      createdAt: new Date().toISOString(),
    };

    store.lastId = nextId;
    store.submissions.push(submission);
    writeStore(store);

    return res.json({
      id: nextId,
      message: "Response saved.",
    });
  } catch (_error) {
    return res.status(500).json({ error: "Failed to save response." });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Global Youth Adaptation Map running at http://localhost:${PORT}`);
});
