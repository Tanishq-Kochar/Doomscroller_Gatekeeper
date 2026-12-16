// Brainrot Tax — MongoDB Atlas Persistence API for Multi-File Study Decks

require("dotenv").config();
const express = require("express");
const cors = require("cors");
const { MongoClient, ObjectId } = require("mongodb");

const PORT = Number(process.env.PORT) || 3456;
const MONGODB_URI = process.env.MONGODB_URI;
const DB_NAME = process.env.DB_NAME || "brainrot_tax";
const COLLECTION_NAME = "study_decks";

if (!MONGODB_URI) {
  console.error("ERROR: MONGODB_URI is missing in server/.env");
  process.exit(1);
}

const app = express();
app.use(cors());
app.use(express.json({ limit: "15mb" }));

const client = new MongoClient(MONGODB_URI, {
  serverSelectionTimeoutMS: 8000
});

let decksCollection = null;
let connectPromise = null;

/**
 * Lazily connects to MongoDB Atlas with a shared in-flight promise guard
 * to prevent duplicate connection races during cold starts.
 */
async function connectDB() {
  if (decksCollection) return decksCollection;
  if (!connectPromise) {
    connectPromise = (async () => {
      await client.connect();
      const db = client.db(DB_NAME);
      await db.command({ ping: 1 });
      const col = db.collection(COLLECTION_NAME);
      await col.createIndex({ createdAt: -1 });
      decksCollection = col;
      return col;
    })().catch((err) => {
      connectPromise = null;
      throw err;
    });
  }
  return connectPromise;
}

/** Converts a MongoDB study_decks document into the API response shape. */
function serializeDeck(doc) {
  return {
    id: doc._id.toString(),
    name: doc.name,
    fileType: doc.fileType || "notes",
    enabled: doc.enabled !== false,
    model: doc.model || "",
    questionCount: Array.isArray(doc.questions) ? doc.questions.length : 0,
    questions: Array.isArray(doc.questions) ? doc.questions : [],
    createdAt: doc.createdAt || Date.now()
  };
}

function validateQuestionsPayload(questions) {
  if (!Array.isArray(questions) || questions.length === 0) {
    return null;
  }
  const clean = [];
  for (const item of questions) {
    if (!item || typeof item !== "object") continue;
    const question = typeof item.question === "string" ? item.question.trim() : "";
    const options = Array.isArray(item.options)
      ? item.options.map((o) => (typeof o === "string" ? o.trim() : ""))
      : [];
    const correctIndex = item.correctIndex;
    const roastExplanation =
      typeof item.roastExplanation === "string" ? item.roastExplanation.trim() : "";

    if (
      question &&
      options.length === 4 &&
      options.every((o) => o.length > 0) &&
      Number.isInteger(correctIndex) &&
      correctIndex >= 0 &&
      correctIndex <= 3 &&
      roastExplanation
    ) {
      clean.push({ question, options, correctIndex, roastExplanation });
    }
  }
  return clean.length > 0 ? clean : null;
}

// Health check
app.get("/api/health", async (_req, res) => {
  try {
    await connectDB();
    res.json({ ok: true, db: DB_NAME, collection: COLLECTION_NAME });
  } catch (err) {
    res.status(503).json({ ok: false, error: err.message });
  }
});

// List all persistent decks + merged active questions
app.get("/api/decks", async (_req, res) => {
  try {
    const col = await connectDB();
    const docs = await col.find({}).sort({ createdAt: -1 }).toArray();
    const decks = docs.map(serializeDeck);
    const activeQuestions = [];
    for (const deck of decks) {
      if (!deck.enabled) continue;
      for (const q of deck.questions) {
        activeQuestions.push({
          ...q,
          category: deck.name
        });
      }
    }
    res.json({
      ok: true,
      decks,
      activeQuestions,
      totalDecks: decks.length,
      totalActiveQuestions: activeQuestions.length
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Create & persist a new uploaded file's Study Deck
app.post("/api/decks", async (req, res) => {
  try {
    const col = await connectDB();
    const name = String(req.body?.name || "").trim().slice(0, 140) || "Custom Notes";
    const fileType = String(req.body?.fileType || "notes").trim().toLowerCase();
    const model = String(req.body?.model || "").trim();
    const questions = validateQuestionsPayload(req.body?.questions);

    if (!questions) {
      return res.status(400).json({
        ok: false,
        error: "Invalid or empty questions array."
      });
    }

    const doc = {
      name,
      fileType,
      enabled: true,
      model,
      questions,
      createdAt: Date.now()
    };

    const result = await col.insertOne(doc);
    doc._id = result.insertedId;
    res.status(201).json({ ok: true, deck: serializeDeck(doc) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Toggle enabled state or rename a saved deck
app.patch("/api/decks/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ ok: false, error: "Invalid deck ID." });
    }
    const col = await connectDB();
    const update = {};
    if (typeof req.body?.enabled === "boolean") {
      update.enabled = req.body.enabled;
    }
    if (typeof req.body?.name === "string" && req.body.name.trim()) {
      update.name = req.body.name.trim().slice(0, 140);
    }
    if (Object.keys(update).length === 0) {
      return res.status(400).json({ ok: false, error: "No valid fields to update." });
    }

    const updated = await col.findOneAndUpdate(
      { _id: new ObjectId(id) },
      { $set: update },
      { returnDocument: "after" }
    );

    if (!updated) {
      return res.status(404).json({ ok: false, error: "Deck not found." });
    }
    res.json({ ok: true, deck: serializeDeck(updated) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Delete a single deck
app.delete("/api/decks/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ ok: false, error: "Invalid deck ID." });
    }
    const col = await connectDB();
    const result = await col.deleteOne({ _id: new ObjectId(id) });
    if (result.deletedCount === 0) {
      return res.status(404).json({ ok: false, error: "Deck not found." });
    }
    res.json({ ok: true, deletedId: id });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Clear all decks
app.delete("/api/decks", async (_req, res) => {
  try {
    const col = await connectDB();
    const result = await col.deleteMany({});
    res.json({ ok: true, deletedCount: result.deletedCount });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

connectDB()
  .then(() => {
    console.log(`[Brainrot Tax] Connected to MongoDB Atlas (${DB_NAME}.${COLLECTION_NAME})`);
    app.listen(PORT, "127.0.0.1", () => {
      console.log(`[Brainrot Tax] API listening on http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error("[Brainrot Tax] Failed to connect to MongoDB Atlas:", err.message);
    process.exit(1);
  });
