const http = require("http");
const fs = require("fs");
const path = require("path");
const { db, initDatabase } = require("./database");

const PORT = 3000;
const ROOT = __dirname;

initDatabase();
function runTransaction(callback) {
  db.exec("BEGIN");

  try {
    const result = callback();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
function send(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*"
  });
  res.end(JSON.stringify(data));
}

function getBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";

    req.on("data", chunk => {
      body += chunk;
      if (body.length > 1000000) {
        reject(new Error("Request too large"));
        req.destroy();
      }
    });

    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });

    req.on("error", reject);
  });
}

function validNumber(value) {
  return Number.isFinite(Number(value)) && Number(value) >= 0;
}

function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const method = req.method;
  const p = url.pathname;

  if (method === "GET" && p === "/api/dashboard") {
    const products = db.prepare(
      "SELECT COUNT(*) AS total FROM products WHERE active=1"
    ).get();

    const stock = db.prepare(
      "SELECT COALESCE(SUM(quantity * cost_price),0) AS value FROM products WHERE active=1"
    ).get();

    const sales = db.prepare(
      "SELECT COALESCE(SUM(total),0) AS total FROM sales WHERE date(created_at)=date('now','localtime')"
    ).get();

    const expenses = db.prepare(
      "SELECT COALESCE(SUM(amount),0) AS total FROM expenses WHERE date(created_at)=date('now','localtime')"
    ).get();

    return send(res, 200, {
      products: products.total,
      stockValue: stock.value,
      todaySales: sales.total,
      todayExpenses: expenses.total
    });
  }

  if (method === "GET" && p === "/api/products") {
    return send(res, 200, db.prepare(
      "SELECT * FROM products WHERE active=1 ORDER BY name"
    ).all());
  }

  if (method === "POST" && p === "/api/products") {
    return getBody(req).then(b => {
      if (!b.name || !validNumber(b.quantity) ||
          !validNumber(b.costPrice) ||
          !validNumber(b.sellingPrice)) {
        return send(res, 400, { error: "Invalid product details" });
      }

      const result = db.prepare(`
        INSERT INTO products
        (name, code, quantity, cost_price, selling_price)
        VALUES (?, ?, ?, ?, ?)
      `).run(
        b.name.trim(),
        b.code || null,
        Number(b.quantity),
        Number(b.costPrice),
        Number(b.sellingPrice)
      );

      return send(res, 201, { id: Number(result.lastInsertRowid) });
    });
  }

  const productMatch = p.match(/^\/api\/products\/(\d+)$/);

  if (productMatch && method === "DELETE") {
    const result = db.prepare(
      "UPDATE products SET active=0 WHERE id=?"
    ).run(Number(productMatch[1]));

    return send(res, 200, { deleted: result.changes > 0 });
  }

  if (method === "POST" && p === "/api/stock") {
    return getBody(req).then(b => {
      const quantity = Number(b.quantity);
      const product = db.prepare(
        "SELECT * FROM products WHERE id=? AND active=1"
      ).get(Number(b.productId));

      if (!product || !Number.isInteger(quantity) || quantity === 0) {
        return send(res, 400, { error: "Invalid stock movement" });
      }

      const change = b.type === "increase" ? quantity :
                     b.type === "decrease" ? -quantity : 0;

      if (!change || product.quantity + change < 0) {
        return send(res, 400, { error: "Invalid stock quantity" });
      }

      const update = db.transaction(() => {
        db.prepare(
          "UPDATE products SET quantity=quantity+? WHERE id=?"
        ).run(change, product.id);

        db.prepare(`
          INSERT INTO stock_movements
          (product_id, type, quantity, description)
          VALUES (?, ?, ?, ?)
        `).run(product.id, b.type, quantity, b.description || "");
      });

      update();
      return send(res, 200, { success: true });
    });
  }

  if (method === "GET" && p === "/api/sales") {
    return send(res, 200, db.prepare(
      "SELECT * FROM sales ORDER BY id DESC LIMIT 500"
    ).all());
  }

  if (method === "POST" && p === "/api/sales") {
    return getBody(req).then(b => {
      if (!Array.isArray(b.items) || !b.items.length ||
          !["cash", "transfer"].includes(b.paymentMethod)) {
        return send(res, 400, { error: "Invalid sale" });
      }

      try {
        const createSale = db.transaction(() => {
          let total = 0;
          const items = [];

          for (const item of b.items) {
            const product = db.prepare(
              "SELECT * FROM products WHERE id=? AND active=1"
            ).get(Number(item.productId));

            const qty = Number(item.quantity);

            if (!product || !Number.isInteger(qty) ||
                qty < 1 || product.quantity < qty) {
              throw new Error("Insufficient stock or invalid product");
            }

            total += product.selling_price * qty;
            items.push({ product, qty });
          }

          const sale = db.prepare(`
            INSERT INTO sales (total, payment_method)
            VALUES (?, ?)
          `).run(total, b.paymentMethod);

          const saleId = Number(sale.lastInsertRowid);

          for (const item of items) {
            db.prepare(`
              INSERT INTO sale_items
              (sale_id, product_id, quantity, unit_price, unit_cost)
              VALUES (?, ?, ?, ?, ?)
            `).run(
              saleId,
              item.product.id,
              item.qty,
              item.product.selling_price,
              item.product.cost_price
            );

            db.prepare(
              "UPDATE products SET quantity=quantity-? WHERE id=?"
            ).run(item.qty, item.product.id);

            db.prepare(`
              INSERT INTO stock_movements
              (product_id, type, quantity, description)
              VALUES (?, 'sale', ?, ?)
            `).run(item.product.id, item.qty, `Sale ${saleId}`);
          }

          return { saleId, total };
        });

        return send(res, 201, createSale());
      } catch (error) {
        return send(res, 400, { error: error.message });
      }
    });
  }

  if (method === "GET" && p === "/api/expenses") {
    return send(res, 200, db.prepare(
      "SELECT * FROM expenses ORDER BY id DESC LIMIT 500"
    ).all());
  }

  if (method === "GET" && p === "/api/returns") {
  return send(res, 200, db.prepare(
    "SELECT * FROM returns ORDER BY id DESC LIMIT 500"
  ).all());
}

const itemsMatch = p.match(/^\/api\/sales\/(\d+)\/items$/);

if (method === "GET" && itemsMatch) {
  return send(res, 200, db.prepare(
    "SELECT * FROM sale_items WHERE sale_id=?"
  ).all(Number(itemsMatch[1])));
}

if (method === "POST" && p === "/api/returns") {
  return getBody(req).then(b => {
    try {
      const processReturn = db.transaction(() => {
        const item = db.prepare(`
          SELECT * FROM sale_items WHERE id=?
        `).get(Number(b.saleItemId));

        const previous = db.prepare(`
          SELECT COALESCE(SUM(quantity),0) AS total
          FROM returns WHERE sale_item_id=?
        `).get(Number(b.saleItemId));

        const quantity = Number(b.quantity);

        if (!item || !Number.isInteger(quantity) ||
            quantity < 1 ||
            previous.total + quantity > item.quantity) {
          throw new Error("Invalid return quantity");
        }

        const restocked = b.restock === true ? 1 : 0;
        const amount = item.unit_price * quantity;
        const cost = item.unit_cost * quantity;

        const result = db.prepare(`
          INSERT INTO returns
          (sale_id, sale_item_id, product_id, quantity,
           amount, cost_amount, restocked, reason)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          item.sale_id,
          item.id,
          item.product_id,
          quantity,
          amount,
          cost,
          restocked,
          b.reason || ""
        );

        if (restocked) {
          db.prepare(`
            UPDATE products
            SET quantity=quantity+?
            WHERE id=?
          `).run(quantity, item.product_id);

          db.prepare(`
            INSERT INTO stock_movements
            (product_id, type, quantity, description)
            VALUES (?, 'return', ?, ?)
          `).run(item.product_id, quantity, "Customer return");
        }

        return {
          returnId: Number(result.lastInsertRowid),
          amount
        };
      });

      return send(res, 201, processReturn());
    } catch (error) {
      return send(res, 400, { error: error.message });
    }
  });
}
  if (method === "POST" && p === "/api/expenses") {
    return getBody(req).then(b => {
      if (!b.description || !validNumber(b.amount) ||
          Number(b.amount) <= 0) {
        return send(res, 400, { error: "Invalid expense" });
      }

      const result = db.prepare(`
        INSERT INTO expenses (description, amount)
        VALUES (?, ?)
      `).run(b.description, Number(b.amount));

      return send(res, 201, { id: Number(result.lastInsertRowid) });
    });
  }

  if (method === "GET" && p === "/api/reports") {
    const start = url.searchParams.get("start");
    const end = url.searchParams.get("end");

    if (!start || !end ||
        !/^\d{4}-\d{2}-\d{2}$/.test(start) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) {
      return send(res, 400, { error: "Invalid report dates" });
    }

    const sales = db.prepare(`
      SELECT
        COALESCE(SUM(total),0) AS revenue,
        COALESCE(SUM(
          (SELECT SUM(quantity * unit_cost)
           FROM sale_items WHERE sale_id=sales.id)
        ),0) AS cost
      FROM sales
      WHERE date(created_at) BETWEEN ? AND ?
    `).get(start, end);

    const returns = db.prepare(`
      SELECT
        COALESCE(SUM(amount),0) AS amount,
        COALESCE(SUM(cost_amount),0) AS cost
      FROM returns
      WHERE date(created_at) BETWEEN ? AND ?
    `).get(start, end);

    const expenses = db.prepare(`
      SELECT COALESCE(SUM(amount),0) AS total
      FROM expenses
      WHERE date(created_at) BETWEEN ? AND ?
    `).get(start, end);

    const revenue = sales.revenue - returns.amount;
    const gross = revenue - (sales.cost - returns.cost);

    return send(res, 200, {
      revenue,
      costOfGoods: sales.cost - returns.cost,
      grossProfit: gross,
      expenses: expenses.total,
      netProfit: gross - expenses.total
    });
  }

  return send(res, 404, { error: "Route not found" });
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    });
    return res.end();
  }

  if (req.url.startsWith("/api/")) {
    try {
      await route(req, res);
    } catch (error) {
      if (!res.writableEnded) {
        send(res, 500, { error: error.message });
      }
    }
    return;
  }

  const pathname = new URL(
    req.url, `http://${req.headers.host || "localhost"}`
  ).pathname;

  const files = {
    "/": "index.html",
    "/index.html": "index.html",
    "/style.css": "style.css",
    "/app.js": "app.js",
    "/api.js": "api.js",
    "/manifest.json": "manifest.json",
    "/service-worker.js": "service-worker.js"
  };

  const filename = files[pathname];

  if (!filename) return send(res, 404, { error: "File not found" });

  const filepath = path.join(ROOT, filename);
  const types = {
    ".html": "text/html",
    ".css": "text/css",
    ".js": "text/javascript",
    ".json": "application/json"
  };

  fs.readFile(filepath, (err, content) => {
    if (err) return send(res, 404, { error: "File missing" });

    res.writeHead(200, {
      "Content-Type": types[path.extname(filepath)] || "text/plain"
    });
    res.end(content);
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`EASYBIZ running on port ${PORT}`);
});
