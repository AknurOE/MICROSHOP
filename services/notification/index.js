const express = require("express");
const { Pool } = require("pg");
const client = require("prom-client");

const app = express();
app.use(express.json());

const register = new client.Registry();
client.collectDefaultMetrics({ register });

const httpRequests = new client.Counter({
  name: "notification_http_requests_total",
  help: "Total HTTP requests to notification service",
  labelNames: ["method", "route", "status"],
  registers: [register],
});

const notificationsSent = new client.Counter({
  name: "notifications_sent_total",
  help: "Total notifications sent",
  labelNames: ["type"],
  registers: [register],
});

const pool = new Pool({
  host: process.env.DB_HOST || "postgres",
  port: 5432,
  database: process.env.DB_NAME || "appdb",
  user: process.env.DB_USER || "admin",
  password: process.env.DB_PASSWORD || "password",
});

// GET all notifications (optionally filter by user_id)
app.get("/notifications", async (req, res) => {
  const { user_id } = req.query;
  try {
    let result;
    if (user_id) {
      result = await pool.query(
        "SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC",
        [user_id]
      );
    } else {
      result = await pool.query(
        "SELECT * FROM notifications ORDER BY created_at DESC LIMIT 100"
      );
    }
    httpRequests.inc({ method: "GET", route: "/notifications", status: 200 });
    res.json(result.rows);
  } catch (err) {
    httpRequests.inc({ method: "GET", route: "/notifications", status: 500 });
    res.status(500).json({ error: err.message });
  }
});

// POST send a notification
app.post("/notifications", async (req, res) => {
  const { user_id, type, message } = req.body;
  if (!user_id || !type || !message) {
    return res.status(400).json({ error: "user_id, type and message are required" });
  }
  try {
    const result = await pool.query(
      "INSERT INTO notifications (user_id, type, message) VALUES ($1, $2, $3) RETURNING *",
      [user_id, type, message]
    );
    notificationsSent.inc({ type });
    httpRequests.inc({ method: "POST", route: "/notifications", status: 201 });
    res.status(201).json(result.rows[0]);
  } catch (err) {
    httpRequests.inc({ method: "POST", route: "/notifications", status: 500 });
    res.status(500).json({ error: err.message });
  }
});

// PATCH mark notification as read
app.patch("/notifications/:id/read", async (req, res) => {
  try {
    const result = await pool.query(
      "UPDATE notifications SET is_read = true WHERE id = $1 RETURNING *",
      [req.params.id]
    );
    if (result.rows.length === 0)
      return res.status(404).json({ error: "Notification not found" });
    httpRequests.inc({ method: "PATCH", route: "/notifications/:id/read", status: 200 });
    res.json(result.rows[0]);
  } catch (err) {
    httpRequests.inc({ method: "PATCH", route: "/notifications/:id/read", status: 500 });
    res.status(500).json({ error: err.message });
  }
});

app.get("/metrics", async (req, res) => {
  res.set("Content-Type", register.contentType);
  res.end(await register.metrics());
});

app.get("/health", async (_, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", service: "notification", db: "connected" });
  } catch (err) {
    res.status(503).json({ status: "error", service: "notification", db: "disconnected", error: err.message });
  }
});

app.listen(3005, () => console.log("Notification service running on port 3005"));
