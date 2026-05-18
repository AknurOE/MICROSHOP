const express = require("express");
const { Pool } = require("pg");
const client = require("prom-client");

const app = express();
app.use(express.json());

const register = new client.Registry();
client.collectDefaultMetrics({ register });

const httpRequests = new client.Counter({
  name: "product_http_requests_total",
  help: "Total HTTP requests to product service",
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

app.get("/products", async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM products ORDER BY id");
    httpRequests.inc({ method: "GET", route: "/products", status: 200 });
    res.json(result.rows);
  } catch (err) {
    httpRequests.inc({ method: "GET", route: "/products", status: 500 });
    res.status(500).json({ error: err.message });
  }
});

app.get("/products/:id", async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM products WHERE id = $1", [
      req.params.id,
    ]);
    if (result.rows.length === 0)
      return res.status(404).json({ error: "Product not found" });
    httpRequests.inc({ method: "GET", route: "/products/:id", status: 200 });
    res.json(result.rows[0]);
  } catch (err) {
    httpRequests.inc({ method: "GET", route: "/products/:id", status: 500 });
    res.status(500).json({ error: err.message });
  }
});

app.post("/products", async (req, res) => {
  const { name, description, price, stock } = req.body;
  try {
    const result = await pool.query(
      "INSERT INTO products (name, description, price, stock) VALUES ($1, $2, $3, $4) RETURNING *",
      [name, description, price, stock],
    );
    httpRequests.inc({ method: "POST", route: "/products", status: 201 });
    res.status(201).json(result.rows[0]);
  } catch (err) {
    httpRequests.inc({ method: "POST", route: "/products", status: 500 });
    res.status(500).json({ error: err.message });
  }
});

app.get("/metrics", async (req, res) => {
  res.set("Content-Type", register.contentType);
  res.end(await register.metrics());
});

app.get("/health", (_, res) => res.json({ status: "ok", service: "product" }));

app.listen(3002, () => console.log("Product service running on port 3002"));
