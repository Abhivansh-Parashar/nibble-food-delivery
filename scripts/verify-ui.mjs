const apiBase = "http://localhost:5000/api";
let cookie = "";
async function req(path, { method = "GET", body } = {}) {
  const res = await fetch(`${apiBase}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const setCookie = res.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0];
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} ${res.status} ${JSON.stringify(data)}`);
  return data;
}

await req("/auth/login", { method: "POST", body: { email: "customer@hitbullseye.dev", password: "Demo@12345" } });
const { restaurants } = await req("/restaurants/nearby?lat=30.516459&lng=76.65921&radius=20000");
const restaurant = restaurants.find((entry) => entry.name === "Punjab Brew Company") ?? restaurants[0];
const { menu } = await req(`/restaurants/${restaurant._id}`);
const items = menu.filter((entry) => entry.isAvailable).slice(0, 2).map((entry) => ({ menuItemId: entry._id, quantity: 1, addOns: [] }));
await req("/cart", { method: "PUT", body: { restaurantId: restaurant._id, items } });
const { order } = await req("/orders", {
  method: "POST",
  body: {
    address: { label: "Campus", line1: "Chitkara University, Jansla", city: "Rajpura", postalCode: "140401", coords: { type: "Point", coordinates: [76.6592, 30.5165] } },
    paymentMode: "cod"
  }
});
console.log("order for UI:", order.orderNumber);

const target = await fetch("http://localhost:9222/json/new?http://localhost:5173/", { method: "PUT" }).then((response) => response.json());
const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const events = [];
ws.onmessage = (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message);
    pending.delete(message.id);
  } else if (message.method === "Runtime.exceptionThrown") {
    events.push(message.params.exceptionDetails?.exception?.description ?? "exception");
  } else if (message.method === "Log.entryAdded" && message.params.entry.level === "error") {
    events.push(message.params.entry.text);
  }
};
await new Promise((resolve) => { ws.onopen = resolve; });
const send = (method, params = {}) => new Promise((resolve) => {
  id += 1;
  pending.set(id, resolve);
  ws.send(JSON.stringify({ id, method, params }));
});

await send("Page.enable");
await send("Runtime.enable");
await send("Log.enable");
await send("Network.enable");
const [name, value] = cookie.split("=");
await send("Network.setCookie", { name, value, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" });
await send("Page.navigate", { url: `http://localhost:5173/orders/${order._id}` });
await new Promise((resolve) => setTimeout(resolve, 9000));

const result = await send("Runtime.evaluate", {
  expression: `JSON.stringify({
    body: document.body.innerText.slice(0, 120),
    loading: document.body.innerText.includes("Finding your order"),
    map: Boolean(document.querySelector(".leaflet-container")),
    tiles: document.querySelectorAll(".leaflet-tile").length,
    markers: document.querySelectorAll(".map-marker").length,
    metrics: document.querySelector(".live-metrics")?.innerText ?? null,
    legend: document.querySelector(".map-legend")?.innerText ?? null,
    cancelButton: Array.from(document.querySelectorAll("button")).some((button) => button.textContent.includes("Cancel order")),
    payButton: Array.from(document.querySelectorAll("button")).some((button) => button.textContent.includes("Scan UPI QR"))
  })`,
  returnByValue: true
});
console.log(result.result.result.value);
console.log("page errors:", events.filter((entry) => !entry.includes("favicon")).slice(0, 6));
await send("Page.close").catch(() => {});
ws.close();
