const express = require("express");
const { Pool } = require("pg");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const client = require("prom-client");

const app = express();
app.use(express.json());

const register = new client.Registry();
client.collectDefaultMetrics({ register });

const httpRequests = new client.Counter({
  name: "auth_http_requests_total",
  help: "Total HTTP requests to auth service",
  labelNames: ["method", "route", "status"],
  registers: [register],
});

const pool = new Pool({
  host: process.env.DB_HOST || "postgres",
  port: 5432,
  database: process.env.DB_NAME || "appdb",
  user: process.env.DB_USER || "admin",
  password: process.env.DB_PASSWORD || "password",
});

const JWT_SECRET = process.env.JWT_SECRET || "supersecretkey";

app.post("/auth/register", async (req, res) => {
  const { username, email, password } = req.body;
  try {
    const hashed = await bcrypt.hash(password, 10);
    const result = await pool.query(
      "INSERT INTO users (username, email, password_hash) VALUES ($1, $2, $3) RETURNING id, username, email",
      [username, email, hashed],
    );
    httpRequests.inc({ method: "POST", route: "/auth/register", status: 201 });
    res.status(201).json(result.rows[0]);
  } catch (err) {
    httpRequests.inc({ method: "POST", route: "/auth/register", status: 500 });
    res.status(500).json({ error: err.message });
  }
});

app.post("/auth/login", async (req, res) => {
  const { email, password } = req.body;
  try {
    const result = await pool.query("SELECT * FROM users WHERE email = $1", [
      email,
    ]);
    if (result.rows.length === 0)
      return res.status(401).json({ error: "Invalid credentials" });
    const user = result.rows[0];
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(401).json({ error: "Invalid credentials" });
    const token = jwt.sign(
      { id: user.id, username: user.username },
      JWT_SECRET,
      { expiresIn: "24h" },
    );
    httpRequests.inc({ method: "POST", route: "/auth/login", status: 200 });
    res.json({
      token,
      user: { id: user.id, username: user.username, email: user.email },
    });
  } catch (err) {
    httpRequests.inc({ method: "POST", route: "/auth/login", status: 500 });
    res.status(500).json({ error: err.message });
  }
});

app.get("/auth/verify", (req, res) => {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token) return res.status(401).json({ error: "No token" });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    res.json({ valid: true, user: decoded });
  } catch {
    res.status(401).json({ valid: false });
  }
});

app.get("/metrics", async (req, res) => {
  res.set("Content-Type", register.contentType);
  res.end(await register.metrics());
});

app.get("/health", (_, res) => res.json({ status: "ok", service: "auth" }));

app.listen(3001, () => console.log("Auth service running on port 3001"));
