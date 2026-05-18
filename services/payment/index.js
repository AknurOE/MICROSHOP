const express = require("express");
const { Pool } = require("pg");
const client = require("prom-client");

const app = express();
app.use(express.json());

const register = new client.Registry();
client.collectDefaultMetrics({ register });

const httpRequests = new client.Counter({
  name: "payment_http_requests_total",
  help: "Total HTTP requests to payment service",
  labelNames: ["method", "route", "status"],
  registers: [register],
});

const paymentsProcessed = new client.Counter({
  name: "payments_processed_total",
  help: "Total payments processed",
  labelNames: ["result"],
  registers: [register],
});

const paymentAmountTotal = new client.Counter({
  name: "payment_amount_total",
  help: "Total amount of money processed",
  registers: [register],
});

const pool = new Pool({
  host: process.env.DB_HOST || "postgres",
  port: 5432,
  database: process.env.DB_NAME || "appdb",
  user: process.env.DB_USER || "admin",
  password: process.env.DB_PASSWORD || "password",
});

// Simulate payment processing (90% success rate)
function simulatePayment(amount) {
  const success = Math.random() > 0.1;
  return {
    success,
    transaction_id: success ? `TXN-${Date.now()}-${Math.floor(Math.random() * 9999)}` : null,
    reason: success ? null : "Insufficient funds or card declined",
  };
}

// POST process a payment
app.post("/payments", async (req, res) => {
  const { order_id, user_id, amount, method } = req.body;
  if (!order_id || !user_id || !amount) {
    return res.status(400).json({ error: "order_id, user_id and amount are required" });
  }
  try {
    const simulation = simulatePayment(amount);
    const status = simulation.success ? "completed" : "failed";

    const result = await pool.query(
      `INSERT INTO payments (order_id, user_id, amount, method, status, transaction_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [order_id, user_id, amount, method || "card", status, simulation.transaction_id]
    );

    paymentsProcessed.inc({ result: status });
    if (simulation.success) paymentAmountTotal.inc(parseFloat(amount));

    httpRequests.inc({ method: "POST", route: "/payments", status: simulation.success ? 201 : 402 });

    res.status(simulation.success ? 201 : 402).json({
      ...result.rows[0],
      message: simulation.success ? "Payment successful" : simulation.reason,
    });
  } catch (err) {
    httpRequests.inc({ method: "POST", route: "/payments", status: 500 });
    res.status(500).json({ error: err.message });
  }
});

// GET payment by order_id
app.get("/payments/order/:orderId", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT * FROM payments WHERE order_id = $1 ORDER BY created_at DESC",
      [req.params.orderId]
    );
    httpRequests.inc({ method: "GET", route: "/payments/order/:orderId", status: 200 });
    res.json(result.rows);
  } catch (err) {
    httpRequests.inc({ method: "GET", route: "/payments/order/:orderId", status: 500 });
    res.status(500).json({ error: err.message });
  }
});

// GET all payments
app.get("/payments", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT * FROM payments ORDER BY created_at DESC LIMIT 100"
    );
    httpRequests.inc({ method: "GET", route: "/payments", status: 200 });
    res.json(result.rows);
  } catch (err) {
    httpRequests.inc({ method: "GET", route: "/payments", status: 500 });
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
    res.json({ status: "ok", service: "payment", db: "connected" });
  } catch (err) {
    res.status(503).json({ status: "error", service: "payment", db: "disconnected", error: err.message });
  }
});

app.listen(3006, () => console.log("Payment service running on port 3006"));
