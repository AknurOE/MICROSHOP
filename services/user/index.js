const express = require("express");
const { Pool } = require("pg");
const client = require("prom-client");

const app = express();
app.use(express.json());

const register = new client.Registry();
client.collectDefaultMetrics({ register });

const httpRequests = new client.Counter({
  name: "user_http_requests_total",
  help: "Total HTTP requests to user service",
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

// In-memory chat store (simple simulation)
const messages = [];

app.get("/users", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT id, username, email, created_at FROM users ORDER BY id",
    );
    httpRequests.inc({ method: "GET", route: "/users", status: 200 });
    res.json(result.rows);
  } catch (err) {
    httpRequests.inc({ method: "GET", route: "/users", status: 500 });
    res.status(500).json({ error: err.message });
  }
});

app.get("/users/:id", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT id, username, email, created_at FROM users WHERE id = $1",
      [req.params.id],
    );
    if (result.rows.length === 0)
      return res.status(404).json({ error: "User not found" });
    httpRequests.inc({ method: "GET", route: "/users/:id", status: 200 });
    res.json(result.rows[0]);
  } catch (err) {
    httpRequests.inc({ method: "GET", route: "/users/:id", status: 500 });
    res.status(500).json({ error: err.message });
  }
});

// Chat between users
app.get("/chat", (req, res) => {
  httpRequests.inc({ method: "GET", route: "/chat", status: 200 });
  res.json(messages.slice(-50));
});

app.post("/chat", (req, res) => {
  const { from_user, to_user, message } = req.body;
  const msg = {
    id: messages.length + 1,
    from_user,
    to_user,
    message,
    timestamp: new Date().toISOString(),
  };
  messages.push(msg);
  httpRequests.inc({ method: "POST", route: "/chat", status: 201 });
  res.status(201).json(msg);
});

app.get("/metrics", async (req, res) => {
  res.set("Content-Type", register.contentType);
  res.end(await register.metrics());
});

app.get("/health", (_, res) => res.json({ status: "ok", service: "user" }));

app.listen(3004, () => console.log("User service running on port 3004"));
