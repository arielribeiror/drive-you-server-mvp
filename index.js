const express = require("express");
const cors = require("cors");
const axios = require("axios");
const { createClient } = require("@libsql/client");
const { PrismaLibSql } = require("@prisma/adapter-libsql");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
require("dotenv").config();

const app = express();

const path = require("path");

// Fix DB URL construction for Linux and LibSQL
// Use simple file: path for LibSQL
const dbPath = path.resolve(__dirname, "data", "dev.db");
const dbUrl = `file:${dbPath}`;

// Ensure env var is set BEFORE any other usage
process.env.DATABASE_URL = dbUrl;
console.log("DEBUG: DATABASE_URL set to:", process.env.DATABASE_URL);

// Move Prisma imports AFTER formatting env vars
const { PrismaClient } = require("@prisma/client");

console.log("DEBUG: Initializing LibSQL client with URL:", dbUrl);
const libsql = createClient({
  url: dbUrl, // Use local variable directly
  authToken: process.env.TURSO_AUTH_TOKEN
    ? process.env.TURSO_AUTH_TOKEN
    : undefined,
});

// Workaround: Prisma Adapter (v7) seems to require .url property which is undefined on this client
Object.defineProperty(libsql, "url", {
  value: dbUrl,
  writable: true,
});

const adapter = new PrismaLibSql(libsql);
console.log("DEBUG: Adapter created.");

const prisma = new PrismaClient({ adapter });
console.log("DEBUG: Prisma Client initialized (LibSQL Adapter)");

app.use(cors());
app.use(express.json());

const authHeader = () => {
  const token = process.env.CONSULTARPLACA_TOKEN;
  const email = process.env.CONSULTARPLACA_EMAIL;
  if (!token) return null;
  const basic = Buffer.from(
    `${email ? email : token}:${email ? token : ""}`
  ).toString("base64");
  return `Basic ${basic}`;
};

// --- VEHICLE ROUTES (Unchanged) ---

app.get("/api/veiculos/placa/:placa", async (req, res) => {
  const placa = req.params.placa;
  const header = authHeader();
  if (!header) {
    res.status(500).json({ error: "CONSULTARPLACA_TOKEN ausente" });
    return;
  }
  try {
    const url = "https://api.consultarplaca.com.br/v2/consultarPrecoFipe";
    const r = await axios.get(url, {
      params: { placa },
      headers: { Authorization: header },
      timeout: 20000,
    });
    res.json(r.data);
  } catch (e) {
    const status = e?.response?.status || 502;
    res.status(status).json({
      error: "Falha na consulta de preço FIPE por placa",
      details: e?.response?.data || e?.message,
    });
  }
});

app.get("/api/veiculos/proprietario/:placa", async (req, res) => {
  const placa = req.params.placa;
  const header = authHeader();
  if (!header) {
    res.status(500).json({ error: "CONSULTARPLACA_TOKEN ausente" });
    return;
  }
  const url = "https://api.consultarplaca.com.br/v2/consultarProprietarioAtual";
  try {
    const r = await axios.get(url, {
      params: { placa },
      headers: { Authorization: header },
      timeout: 20000,
    });
    res.json(r.data);
  } catch (e) {
    const status = e?.response?.status || 502;
    res.status(status).json({
      error: "Falha na consulta de proprietário atual",
      details: e?.response?.data || e?.message,
    });
  }
});

app.get("/api/health", (_req, res) => {
  res.json({
    consultarplacaToken: !!process.env.CONSULTARPLACA_TOKEN,
    consultarplacaEmail: !!process.env.CONSULTARPLACA_EMAIL,
    database: "sqlite (prisma)",
  });
});

app.get("/api/veiculos/placa-basica/:placa", async (req, res) => {
  const placa = req.params.placa;
  const header = authHeader();
  if (!header) {
    res.status(500).json({ error: "CONSULTARPLACA_TOKEN ausente" });
    return;
  }
  try {
    const url = "https://api.consultarplaca.com.br/v2/consultarPlaca";
    const r = await axios.get(url, {
      params: { placa },
      headers: { Authorization: header },
      timeout: 20000,
    });
    res.json(r.data);
  } catch (e) {
    const status = e?.response?.status || 502;
    res.status(status).json({
      error: "Falha na consulta de placa básica",
      details: e?.response?.data || e?.message,
    });
  }
});

// --- AUTH ROUTES (Prisma) ---

app.post("/api/auth/register", async (req, res) => {
  const { email, password, name } = req.body || {};
  if (!email || !password || !name) {
    res.status(400).json({ error: "Campos obrigatórios ausentes" });
    return;
  }

  try {
    const existing = await prisma.user.findUnique({
      where: { email },
    });

    if (existing) {
      res.status(409).json({ error: "Email já cadastrado" });
      return;
    }

    const hash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: {
        email,
        name,
        passwordHash: hash,
      },
    });

    const token = jwt.sign(
      { sub: user.id, email: user.email },
      process.env.JWT_SECRET || "dev_secret",
      { expiresIn: "7d" }
    );

    res.json({
      token,
      user: { id: user.id, email: user.email, name: user.name },
    });
  } catch (error) {
    console.error("Register Error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    res.status(400).json({ error: "Campos obrigatórios ausentes" });
    return;
  }

  try {
    const user = await prisma.user.findUnique({
      where: { email },
    });

    if (!user || !user.passwordHash) {
      // !passwordHash means standard login not allowed (social only)
      // or user doesn't exist. Generic error for security.
      res.status(401).json({ error: "Credenciais inválidas" });
      return;
    }

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      res.status(401).json({ error: "Credenciais inválidas" });
      return;
    }

    const token = jwt.sign(
      { sub: user.id, email: user.email },
      process.env.JWT_SECRET || "dev_secret",
      { expiresIn: "7d" }
    );

    res.json({
      token,
      user: { id: user.id, email: user.email, name: user.name },
    });
  } catch (error) {
    console.error("Login Error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

const { OAuth2Client } = require("google-auth-library");
const appleSignin = require("apple-signin-auth");

app.post("/api/auth/google", async (req, res) => {
  const { idToken } = req.body;
  if (!idToken) return res.status(400).json({ error: "Token is required" });

  try {
    const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
    const ticket = await client.verifyIdToken({
      idToken,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    const { sub, email, name, picture } = payload;

    // Find by Google ID or Email
    let user = await prisma.user.findFirst({
      where: {
        OR: [{ googleId: sub }, { email: email }],
      },
    });

    if (!user) {
      user = await prisma.user.create({
        data: {
          email,
          name,
          picture,
          googleId: sub,
        },
      });
    } else {
      // Link account
      user = await prisma.user.update({
        where: { id: user.id },
        data: {
          googleId: sub,
          picture: user.picture || picture, // Update picture if missing
        },
      });
    }

    const token = jwt.sign(
      { sub: user.id, email: user.email },
      process.env.JWT_SECRET || "dev_secret",
      { expiresIn: "7d" }
    );
    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        picture: user.picture,
      },
    });
  } catch (error) {
    console.error("Google Auth Error:", error);
    res.status(401).json({ error: "Invalid token" });
  }
});

app.post("/api/auth/apple", async (req, res) => {
  const { identityToken, user: userInfo } = req.body;
  if (!identityToken)
    return res.status(400).json({ error: "Token is required" });

  try {
    const { sub, email } = await appleSignin.verifyIdToken(identityToken, {
      audience: process.env.APPLE_CLIENT_ID,
      ignoreExpiration: true,
    });

    let user = await prisma.user.findFirst({
      where: {
        OR: [{ appleId: sub }, { email: email || undefined }], // Handle undefined email if not shared
      },
    });

    if (!user) {
      const name = userInfo?.name
        ? `${userInfo.name.givenName} ${userInfo.name.familyName}`
        : "Apple User";

      user = await prisma.user.create({
        data: {
          email: email || `apple_${sub}@privaterelay.appleid.com`,
          name,
          appleId: sub,
        },
      });
    } else {
      user = await prisma.user.update({
        where: { id: user.id },
        data: { appleId: sub },
      });
    }

    const token = jwt.sign(
      { sub: user.id, email: user.email },
      process.env.JWT_SECRET || "dev_secret",
      { expiresIn: "7d" }
    );
    res.json({
      token,
      user: { id: user.id, email: user.email, name: user.name },
    });
  } catch (error) {
    console.error("Apple Auth Error:", error);
    res.status(401).json({ error: "Invalid token" });
  }
});

app.post("/api/auth/forgot-password", async (req, res) => {
  const { email } = req.body || {};
  if (!email) return res.status(400).json({ error: "Email required" });

  try {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return res.json({ message: "If account exists, code sent." });
    }

    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const expires = new Date(Date.now() + 15 * 60 * 1000); // 15 mins

    await prisma.user.update({
      where: { id: user.id },
      data: {
        resetCode: code,
        resetExpires: expires,
      },
    });

    console.log(`[MOCK EMAIL] Password reset code for ${email}: ${code}`);
    res.json({ message: "Code sent" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error sending code" });
  }
});

app.post("/api/auth/reset-password", async (req, res) => {
  const { email, code, newPassword } = req.body || {};
  if (!email || !code || !newPassword)
    return res.status(400).json({ error: "All fields required" });

  try {
    const user = await prisma.user.findUnique({ where: { email } });

    if (
      !user ||
      user.resetCode !== code ||
      !user.resetExpires ||
      user.resetExpires < new Date()
    ) {
      return res.status(400).json({ error: "Invalid or expired code" });
    }

    const hash = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: hash,
        resetCode: null,
        resetExpires: null,
      },
    });

    res.json({ message: "Password updated" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error resetting password" });
  }
});

const port = process.env.PORT || 3001;
app.listen(port, () => {
  console.log(`Server running with Prisma on port ${port}`);
});
