import http from "node:http";

const PORT = Number(process.env.PORT || 4173);
const MODE = process.env.DEMO_MODE || "baseline"; // baseline | clean-refactor | regression

const products = [
  { id: "p-1", name: "Mechanical Keyboard", price: 120 },
  { id: "p-2", name: "Ergonomic Mouse", price: 65 },
];

function renderHtml(mode) {
  const isRegression = mode === "regression";
  const timestamp =
    mode === "clean-refactor"
      ? "2026-12-24 09:59:59 UTC"
      : "2026-12-24 08:00:00 UTC";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Parity Demo Store</title>
  <style>
    body {
      font-family: system-ui, -apple-system, sans-serif;
      margin: 0;
      padding: 32px;
      background: ${isRegression ? "#fee2e2" : "#f8fafc"};
      color: #0f172a;
    }
    .card {
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 20px;
      max-width: 640px;
    }
    .meta { font-size: 12px; color: #64748b; margin-bottom: 16px; }
    .item {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 10px 0;
      border-bottom: 1px solid #e2e8f0;
    }
    button {
      background: #2563eb;
      color: #ffffff;
      border: none;
      border-radius: 6px;
      padding: 8px 14px;
      cursor: pointer;
    }
    #cart-status {
      margin-top: 16px;
      font-weight: 600;
      color: #15803d;
    }
  </style>
</head>
<body>
  <main class="card">
    <h1>Parity Demo Store</h1>
    <div class="meta">Last synced: <span data-parity-mask>${timestamp}</span></div>
    <section aria-label="Product catalog" id="catalog">Loading...</section>
    <div id="cart-status" role="status">Cart: 0 item(s)</div>
  </main>

  <script>
    let cartCount = 0;
    const isRegression = ${JSON.stringify(isRegression)};

    async function loadProducts() {
      const res = await fetch('/api/products');
      const data = await res.json();
      const container = document.getElementById('catalog');
      container.innerHTML = '';

      if (isRegression) {
        console.error('Hydration failed because the initial UI does not match what was rendered on the server.');
      }

      for (const item of data.items) {
        const row = document.createElement('div');
        row.className = 'item';
        const label = document.createElement('span');
        label.textContent = item.name + ' - $' + item.price;
        row.appendChild(label);

        if (!isRegression) {
          const btn = document.createElement('button');
          btn.textContent = 'Add ' + item.name;
          btn.setAttribute('data-testid', 'add-' + item.id);
          btn.onclick = () => {
            cartCount += 1;
            document.getElementById('cart-status').textContent = 'Cart: ' + cartCount + ' item(s)';
          };
          row.appendChild(btn);
        }
        container.appendChild(row);
      }
    }

    loadProducts();
  </script>
</body>
</html>`;
}

const server = http.createServer((req, res) => {
  if (req.url === "/api/products") {
    res.writeHead(200, { "Content-Type": "application/json" });
    const payload =
      MODE === "regression"
        ? { items: products } // Regression: dropped `total` field
        : { items: products, total: products.length };
    res.end(JSON.stringify(payload));
    return;
  }

  if (req.url === "/" || req.url === "/index.html") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(renderHtml(MODE));
    return;
  }

  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("Not found");
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[demo-app] Listening on http://127.0.0.1:${PORT} (mode=${MODE})`);
});
