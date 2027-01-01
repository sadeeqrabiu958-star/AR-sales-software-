let products = [];
let cart = [];

const money = amount =>
  "₦" + Number(amount || 0).toLocaleString("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

function showMessage(message) {
  alert(message);
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

// NAVIGATION

document.querySelectorAll("[data-page]").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".page").forEach(page =>
      page.classList.remove("active")
    );

    document.getElementById(button.dataset.page)
      .classList.add("active");
  });
});

// DASHBOARD

async function loadDashboard() {
  const data = await API.get("/dashboard");

  document.getElementById("totalProducts").textContent =
    data.products;

  document.getElementById("stockValue").textContent =
    money(data.stockValue);

  document.getElementById("todaySales").textContent =
    money(data.todaySales);

  document.getElementById("todayExpenses").textContent =
    money(data.todayExpenses);
}

// INVENTORY

async function loadProducts() {
  products = await API.get("/products");

  const list = document.getElementById("productList");

  list.innerHTML = products.map(product => `
    <div class="product-row">
      <div>
        <strong>${escapeHTML(product.name)}</strong>
        <p>Code: ${escapeHTML(product.code || "-")}</p>
        <p>Quantity: ${product.quantity}</p>
        <p>Price: ${money(product.selling_price)}</p>
      </div>

      <button class="danger"
        onclick="deleteProduct(${product.id})">
        Delete
      </button>
    </div>
  `).join("");

  document.getElementById("stockProduct").innerHTML =
    products.map(p => `
      <option value="${p.id}">
        ${escapeHTML(p.name)}
      </option>
    `).join("");

  renderPOS();
}

document.getElementById("productForm")
  .addEventListener("submit", async event => {
    event.preventDefault();

    const form = new FormData(event.target);

    try {
      await API.post("/products", {
        name: form.get("name"),
        code: form.get("code"),
        quantity: Number(form.get("quantity")),
        costPrice: Number(form.get("costPrice")),
        sellingPrice: Number(form.get("sellingPrice"))
      });

      event.target.reset();
      await refresh();
      showMessage("Product added successfully");
    } catch (error) {
      showMessage(error.message);
    }
  });

async function deleteProduct(id) {
  if (!confirm("Archive this product?")) return;

  try {
    await API.delete("/products/" + id);
    await refresh();
  } catch (error) {
    showMessage(error.message);
  }
}

document.getElementById("stockForm")
  .addEventListener("submit", async event => {
    event.preventDefault();

    const form = new FormData(event.target);

    try {
      await API.post("/stock", {
        productId: Number(form.get("productId")),
        type: form.get("type"),
        quantity: Number(form.get("quantity")),
        description: form.get("description")
      });

      event.target.reset();
      await refresh();
      showMessage("Stock updated");
    } catch (error) {
      showMessage(error.message);
    }
  });

// POS


// POS

function renderPOS() {
  const search = document.getElementById("posSearch");
  const keyword = search.value.trim().toLowerCase();

  const filteredProducts = products.filter(p =>
    String(p.name || "").toLowerCase().includes(keyword) ||
    String(p.code || "").toLowerCase().includes(keyword)
  );

  document.getElementById("posProducts").innerHTML =
    filteredProducts.length
      ? filteredProducts.map(p => `
          <div class="pos-item">
            <h3>${escapeHTML(p.name)}</h3>
            <p>${money(p.selling_price)}</p>
            <p>Available: ${p.quantity}</p>

            <button
              onclick="addToCart(${p.id})"
              ${Number(p.quantity) < 1 ? "disabled" : ""}
            >
              Add
            </button>
          </div>
        `).join("")
      : "<p>No products found</p>";
}

document.getElementById("posSearch")
  .addEventListener("input", renderPOS);

function addToCart(id) {
  const product = products.find(p => p.id === id);

  if (!product || Number(product.quantity) < 1) {
    return showMessage("Product unavailable");
  }

  const existing = cart.find(item => item.id === id);

  if (existing) {
    if (existing.quantity >= Number(product.quantity)) {
      return showMessage("Not enough stock");
    }

    existing.quantity++;
  } else {
    cart.push({
      id,
      name: product.name,
      price: Number(product.selling_price),
      quantity: 1
    });
  }

  renderCart();
}

function renderCart() {
  const list = document.getElementById("cartList");

  list.innerHTML = cart.length
    ? cart.map(item => `
        <div class="cart-item">
          <strong>${escapeHTML(item.name)}</strong>

          <span>
            ${money(item.price * item.quantity)}
          </span>

          <div class="cart-controls">
            <button
              onclick="changeCartQuantity(${item.id}, -1)"
            >−</button>

            <strong>${item.quantity}</strong>

            <button
              onclick="changeCartQuantity(${item.id}, 1)"
            >+</button>

            <button class="danger"
              onclick="removeFromCart(${item.id})"
            >Remove</button>
          </div>
        </div>
      `).join("")
    : "<p>Cart is empty</p>";

  const total = cart.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0
  );

  document.getElementById("cartTotal").textContent =
    "Total: " + money(total);
}

function changeCartQuantity(id, change) {
  const item = cart.find(item => item.id === id);
  const product = products.find(p => p.id === id);

  if (!item || !product) return;

  const newQuantity = item.quantity + change;

  if (newQuantity < 1) {
    return removeFromCart(id);
  }

  if (newQuantity > Number(product.quantity)) {
    return showMessage("Not enough stock");
  }

  item.quantity = newQuantity;
  renderCart();
}

function removeFromCart(id) {
  cart = cart.filter(item => item.id !== id);
  renderCart();
}


function addToCart(id) {
  const product = products.find(p => p.id === id);

  if (!product || product.quantity < 1) {
    return showMessage("Product unavailable");
  }

  const existing = cart.find(item => item.id === id);

  if (existing) {
    if (existing.quantity >= product.quantity) {
      return showMessage("Not enough stock");
    }
    existing.quantity++;
  } else {
    cart.push({
      id,
      name: product.name,
      price: product.selling_price,
      quantity: 1
    });
  }

  renderCart();
}

function renderCart() {
  const list = document.getElementById("cartList");

  list.innerHTML = cart.map(item => `
    <div class="sale-row">
      <span>${escapeHTML(item.name)}</span>

      <span>${item.quantity} × ${money(item.price)}</span>

      <button class="danger"
        onclick="removeFromCart(${item.id})">
        Remove
      </button>
    </div>
  `).join("");

  const total = cart.reduce(
    (sum, item) => sum + item.price * item.quantity, 0
  );

  document.getElementById("cartTotal").textContent =
    "Total: " + money(total);
}

function removeFromCart(id) {
  cart = cart.filter(item => item.id !== id);
  renderCart();
}

document.getElementById("completeSale")
  .addEventListener("click", async () => {
    if (!cart.length) {
      return showMessage("Cart is empty");
    }

    try {
      const result = await API.post("/sales", {
        paymentMethod:
          document.getElementById("paymentMethod").value,
        items: cart.map(item => ({
          productId: item.id,
          quantity: item.quantity
        }))
      });

      cart = [];
      renderCart();
      await refresh();

      showMessage(
        "Sale completed!\nReceipt: EB-" + result.saleId +
        "\nTotal: " + money(result.total)
      );
    } catch (error) {
      showMessage(error.message);
    }
  });

// SALES HISTORY

async function loadSales() {
  const sales = await API.get("/sales");

  document.getElementById("salesList").innerHTML =
    sales.map(s => `
      <div class="sale-row">
        <span>Sale EB-${s.id}</span>
        <span>${money(s.total)}</span>
        <span>${escapeHTML(s.payment_method)}</span>
        <span>${escapeHTML(s.created_at)}</span>
      </div>
    `).join("");
}

// EXPENSES

async function loadExpenses() {
  const expenses = await API.get("/expenses");

  document.getElementById("expensesList").innerHTML =
    expenses.map(e => `
      <div class="expense-row">
        <span>${escapeHTML(e.description)}</span>
        <strong>${money(e.amount)}</strong>
      </div>
    `).join("");
}

document.getElementById("expenseForm")
  .addEventListener("submit", async event => {
    event.preventDefault();

    const form = new FormData(event.target);

    try {
      await API.post("/expenses", {
        description: form.get("description"),
        amount: Number(form.get("amount"))
      });

      event.target.reset();
      await refresh();
      showMessage("Expense saved");
    } catch (error) {
      showMessage(error.message);
    }
  });

// REPORTS

document.getElementById("generateReport")
  .addEventListener("click", async () => {
    const start = document.getElementById("reportStart").value;
    const end = document.getElementById("reportEnd").value;

    try {
      const report = await API.get(
        `/reports?start=${start}&end=${end}`
      );

      document.getElementById("reportResult").innerHTML = `
        <div class="report-card">
          <p>Revenue: ${money(report.revenue)}</p>
          <p>Cost of goods: ${money(report.costOfGoods)}</p>
          <p>Gross profit: ${money(report.grossProfit)}</p>
          <p>Expenses: ${money(report.expenses)}</p>
          <h3>Net profit: ${money(report.netProfit)}</h3>
        </div>
      `;
    } catch (error) {
      showMessage(error.message);
    }
  });

// REFRESH

async function refresh() {
  try {
    await Promise.all([
      loadDashboard(),
      loadProducts(),
      loadSales(),
      loadExpenses()
    ]);
  
  } catch (error) {
    showMessage("Cannot connect to EASYBIZ server");
  }
}

refresh();
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./service-worker.js")
    .catch(error => console.error(error));
}
