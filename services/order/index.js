const express = require("express");
const { Pool } = require("pg");
const client = require("prom-client");

const app = express();
app.use(express.json());

const register = new client.Registry();
client.collectDefaultMetrics({ register });

const httpRequests = new client.Counter({
  name: "order_http_requests_total",
  help: "Total HTTP requests to order service",
  labelNames: ["method", "route", "status"],
  registers: [register],
});

const dbErrors = new client.Counter({
  name: "order_db_errors_total",
  help: "Total DB errors in order service",
  registers: [register],
});

// NORMAL CONFIG (working):
// DB_HOST = postgres
// BROKEN CONFIG (for incident simulation):
// DB_HOST = wrong-postgres-host  <-- set this env to simulate incident

const pool = new Pool({
  host: process.env.DB_HOST || "postgres",
  port: 5432,
  database: process.env.DB_NAME || "appdb",
  user: process.env.DB_USER || "admin",
  password: process.env.DB_PASSWORD || "password",
  connectionTimeoutMillis: 3000,
});

app.get("/orders", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT * FROM orders ORDER BY created_at DESC",
    );
    httpRequests.inc({ method: "GET", route: "/orders", status: 200 });
    res.json(result.rows);
  } catch (err) {
    dbErrors.inc();
    httpRequests.inc({ method: "GET", route: "/orders", status: 500 });
    console.error("[ORDER SERVICE ERROR]", err.message);
    res
      .status(500)
      .json({ error: "Order service unavailable", details: err.message });
  }
});

app.post("/orders", async (req, res) => {
  const { user_id, product_id, quantity, total_price } = req.body;
  try {
    const result = await pool.query(
      "INSERT INTO orders (user_id, product_id, quantity, total_price, status) VALUES ($1, $2, $3, $4, $5) RETURNING *",
      [user_id, product_id, quantity, total_price, "pending"],
    );
    httpRequests.inc({ method: "POST", route: "/orders", status: 201 });
    res.status(201).json(result.rows[0]);
  } catch (err) {
    dbErrors.inc();
    httpRequests.inc({ method: "POST", route: "/orders", status: 500 });
    console.error("[ORDER SERVICE ERROR]", err.message);
    res
      .status(500)
      .json({ error: "Order service unavailable", details: err.message });
  }
});

app.get("/orders/user/:userId", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC",
      [req.params.userId],
    );
    httpRequests.inc({
      method: "GET",
      route: "/orders/user/:userId",
      status: 200,
    });
    res.json(result.rows);
  } catch (err) {
    dbErrors.inc();
    httpRequests.inc({
      method: "GET",
      route: "/orders/user/:userId",
      status: 500,
    });
    res
      .status(500)
      .json({ error: "Order service unavailable", details: err.message });
  }
});

app.get("/metrics", async (req, res) => {
  res.set("Content-Type", register.contentType);
  res.end(await register.metrics());
});

app.get("/health", async (_, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", service: "order", db: "connected" });
  } catch (err) {
    res.status(503).json({
      status: "error",
      service: "order",
      db: "disconnected",
      error: err.message,
    });
  }
});

app.listen(3003, () => console.log("Order service running on port 3003"));
