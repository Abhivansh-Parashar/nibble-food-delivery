import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import request from "supertest";
import { Server as SocketServer } from "socket.io";
import { io as connectSocket } from "socket.io-client";

process.env.NODE_ENV = "test";
process.env.MONGO_URI = "mongodb://127.0.0.1:27017/nibble_integration_test";
process.env.JWT_SECRET = "integration-test-secret-with-at-least-thirty-two-characters";
process.env.ENABLE_TEST_PAYMENTS = "true";
process.env.GOOGLE_CLIENT_ID = "integration-google-client-id.apps.googleusercontent.com";

test("real MongoDB API flow covers checkout, delivery, payment, and socket events", async () => {
  const [{ createApp }, { connectDatabase }, mongoose, { User, Restaurant, MenuItem, Cart, Order, PartnerLocation, Notification }, { configureSocket }, { createToken, hashPassword }] = await Promise.all([
    import("../app.js"),
    import("../config/db.js"),
    import("mongoose"),
    import("../models/User.js").then(async ({ User }) => ({
      User,
      ...(await import("../models/Restaurant.js")),
      ...(await import("../models/MenuItem.js")),
      ...(await import("../models/Cart.js")),
      ...(await import("../models/Order.js")),
      ...(await import("../models/PartnerLocation.js")),
      ...(await import("../models/Notification.js"))
    })),
    import("../socket.js"),
    import("../services/authService.js")
  ]);

  const emitted = [];
  let socketHttpServer;
  let socketServer;
  const sockets = [];
  const io = { to: (room) => ({ emit: (event, payload) => emitted.push({ room, event, payload }) }) };
  const app = createApp(io);
  const roleAgent = (role) => {
    const agent = request.agent(app);
    return Object.fromEntries(["get", "post", "put", "patch"].map((method) => [
      method,
      (path) => agent[method](path).set("x-app-role", role)
    ]));
  };

  try {
    await connectDatabase();
    await Promise.all([User, Restaurant, MenuItem, Cart, Order, PartnerLocation, Notification].map((model) => model.deleteMany({})));

    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const customer = roleAgent("customer");
    const googleCustomer = roleAgent("customer");
    const restaurantOwner = roleAgent("operations");
    const partner = roleAgent("operations");
    const pendingPartner = roleAgent("operations");
    const admin = roleAgent("operations");

    const missingPhoneRegistration = await request(app).post("/api/auth/register").send({
      name: "Missing Phone Customer",
      email: `missing-phone-${suffix}@example.test`,
      password: "StrongPass123",
      role: "customer"
    });
    assert.equal(missingPhoneRegistration.status, 400);

    const customerRegistration = await customer.post("/api/auth/register").send({
      name: "Integration Customer",
      email: `customer-${suffix}@example.test`,
      password: "StrongPass123",
      phone: "+91 9876543210",
      role: "customer"
    });
    assert.equal(customerRegistration.status, 201, JSON.stringify(customerRegistration.body));
    assert.equal(customerRegistration.body.user.passwordHash, undefined);
    assert.equal(customerRegistration.body.user.phone, "+91 9876543210");
    const unauthorizedAdminLogin = await request(app).post("/api/auth/login").send({
      email: `customer-${suffix}@example.test`,
      password: "StrongPass123",
      role: "admin"
    });
    assert.equal(unauthorizedAdminLogin.status, 401);
    assert.equal(await User.exists({ email: `customer-${suffix}@example.test`, role: "admin" }), null);

    await User.create({
      name: "Integration Administrator",
      email: `admin-${suffix}@example.test`,
      role: "admin",
      passwordHash: await hashPassword("StrongPass123")
    });
    const adminLogin = await admin.post("/api/auth/login").send({
      email: `admin-${suffix}@example.test`,
      password: "StrongPass123",
      role: "admin"
    });
    assert.equal(adminLogin.status, 200, JSON.stringify(adminLogin.body));
    assert.equal(adminLogin.body.user.passwordHash, undefined);

    const googleEmail = `google-${suffix}@example.test`;
    const googleProfile = {
      name: "Google Integration Customer",
      email: googleEmail,
      email_verified: true,
      aud: process.env.GOOGLE_CLIENT_ID,
      sub: `google-sub-${suffix}`
    };
    const googleConfig = await request(app).get("/api/auth/google/config");
    assert.equal(googleConfig.status, 200);
    assert.equal(googleConfig.body.clientId, process.env.GOOGLE_CLIENT_ID);

    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = async (input, options) => {
        const url = typeof input === "string" ? input : input.url;
        if (url.startsWith("https://oauth2.googleapis.com/tokeninfo?id_token=")) {
          return new Response(JSON.stringify(googleProfile), {
            status: 200,
            headers: { "content-type": "application/json" }
          });
        }
        return originalFetch(input, options);
      };
      const googleSignUp = await googleCustomer.post("/api/auth/google")
        .send({ credential: "integration-google-id-token", role: "customer" });
      assert.equal(googleSignUp.status, 200, JSON.stringify(googleSignUp.body));
      assert.equal(googleSignUp.body.user.email, googleEmail);
      assert.equal(googleSignUp.body.user.passwordHash, undefined);
      assert.match(googleSignUp.headers["set-cookie"].join(";"), /HttpOnly/i);

      const missingPhoneCheckout = await googleCustomer.post("/api/orders").send({
        address: {
          label: "Home",
          line1: "2 Test Street",
          city: "Rajpura",
          coords: { type: "Point", coordinates: [0.01, 0.01] }
        },
        paymentMode: "cod"
      });
      assert.equal(missingPhoneCheckout.status, 400);

      const phoneCompletion = await googleCustomer.patch("/api/auth/me")
        .send({ phone: "+91 9876543214" });
      assert.equal(phoneCompletion.status, 200, JSON.stringify(phoneCompletion.body));
      assert.equal(phoneCompletion.body.user.phone, "+91 9876543214");

      const googleLogin = await googleCustomer.post("/api/auth/google")
        .send({ credential: "integration-google-id-token", role: "customer" });
      assert.equal(googleLogin.status, 200, JSON.stringify(googleLogin.body));
      assert.equal(googleLogin.body.user._id, googleSignUp.body.user._id);
      assert.equal(googleLogin.body.user.phone, "+91 9876543214");
      assert.equal(await User.countDocuments({ email: googleEmail, role: "customer" }), 1);
    } finally {
      globalThis.fetch = originalFetch;
    }

    const restaurantRegistration = await restaurantOwner.post("/api/auth/register").send({
      name: "Integration Kitchen",
      email: `restaurant-${suffix}@example.test`,
      password: "StrongPass123",
      phone: "+91 9876543211",
      role: "restaurant"
    });
    assert.equal(restaurantRegistration.status, 201, JSON.stringify(restaurantRegistration.body));
    const restaurantId = restaurantRegistration.body.user.restaurantId;
    assert.ok(restaurantId);

    const restaurantUpdate = await restaurantOwner.patch("/api/restaurants/manage").send({
      address: "1 Integration Road, Rajpura",
      cuisines: ["Indian"],
      deliveryFee: 25,
      location: { type: "Point", coordinates: [0, 0] }
    });
    assert.equal(restaurantUpdate.status, 200, JSON.stringify(restaurantUpdate.body));
    assert.deepEqual(restaurantUpdate.body.restaurant.location.coordinates, [0, 0]);

    const menuResponse = await restaurantOwner.post("/api/restaurants/manage/menu").send({
      name: "Integration Thali",
      price: 399,
      category: "Meals",
      isVeg: true
    });
    assert.equal(menuResponse.status, 201, JSON.stringify(menuResponse.body));
    const menuItemId = menuResponse.body.menuItem._id;

    const partnerRegistration = await partner.post("/api/auth/register").send({
      name: "Integration Rider",
      email: `partner-${suffix}@example.test`,
      password: "StrongPass123",
      phone: "+91 9876543212",
      role: "partner"
    });
    assert.equal(partnerRegistration.status, 201, JSON.stringify(partnerRegistration.body));
    const pendingPartnerRegistration = await pendingPartner.post("/api/auth/register").send({
      name: "Pending Integration Rider",
      email: `pending-partner-${suffix}@example.test`,
      password: "StrongPass123",
      phone: "+91 9876543213",
      role: "partner"
    });
    assert.equal(pendingPartnerRegistration.status, 201, JSON.stringify(pendingPartnerRegistration.body));
    assert.equal((await pendingPartner.post("/api/partners/shift").send({ action: "start" })).status, 403);
    assert.equal((await pendingPartner.get("/api/partners/work")).status, 403);
    assert.equal((await pendingPartner.post("/api/partners/orders/not-an-id/claim").send({})).status, 403);
    assert.equal((await pendingPartner.get("/api/orders")).status, 403);
    assert.equal((await customer.get("/api/admin/overview")).status, 403);
    const adminOverview = await admin.get("/api/admin/overview");
    assert.equal(adminOverview.status, 200, JSON.stringify(adminOverview.body));
    assert.ok(adminOverview.body.summary.pendingPartners >= 1);
    assert.equal(adminOverview.body.users.some((user) => user.passwordHash !== undefined), false);
    await User.findByIdAndUpdate(partnerRegistration.body.user._id, {
      $set: { "partnerProfile.verificationStatus": "verified" }
    });
    assert.equal((await partner.post("/api/partners/shift").send({ action: "start" })).status, 200);
    assert.equal((await partner.post("/api/partners/location").send({ lng: 0.001, lat: 0.001 })).status, 202);

    const publicMenu = await request(app).get(`/api/restaurants/${restaurantId}/menu`);
    assert.equal(publicMenu.status, 200);
    assert.equal(publicMenu.body.menu.length, 1);

    const dishSearch = await request(app).get("/api/restaurants/all").query({ search: "Integration Thali" });
    assert.ok(dishSearch.body.restaurants.some((restaurant) => restaurant._id === restaurantId));
    const categoryFilter = await request(app).get("/api/restaurants/all").query({ category: "Meals" });
    assert.ok(categoryFilter.body.restaurants.some((restaurant) => restaurant._id === restaurantId));

    const forbiddenManage = await customer.get("/api/restaurants/manage");
    assert.equal(forbiddenManage.status, 403);

    const cartResponse = await customer.put("/api/cart").send({
      restaurantId,
      items: [{ menuItemId, quantity: 1, addOns: [] }]
    });
    assert.equal(cartResponse.status, 200, JSON.stringify(cartResponse.body));
    assert.equal(cartResponse.body.cart.items[0].unitPrice, 399);

    const address = {
      label: "Home",
      line1: "2 Test Street",
      city: "Rajpura",
      postalCode: "140401",
      coords: { type: "Point", coordinates: [0.01, 0.01] }
    };
    const checkout = await customer.post("/api/orders").send({
      address,
      paymentMode: "cod",
      couponCode: "NIBBLE20"
    });
    assert.equal(checkout.status, 201, JSON.stringify(checkout.body));
    const orderId = checkout.body.order._id;
    assert.equal(checkout.body.order.status, "placed");
    assert.equal(checkout.body.order.amountBreakup.itemTotal, 399);
    assert.equal(checkout.body.order.amountBreakup.discount, 80);
    const restaurantOrders = await restaurantOwner.get("/api/orders");
    const visibleRestaurantOrder = restaurantOrders.body.orders.find((order) => order._id === orderId);
    assert.equal(visibleRestaurantOrder.customerId.phone, "+91 9876543210");

    assert.equal((await customer.patch(`/api/orders/${orderId}/status`).send({ status: "accepted" })).status, 409);
    for (const status of ["accepted", "preparing", "ready_for_pickup"]) {
      const response = await restaurantOwner.patch(`/api/orders/${orderId}/status`).send({ status });
      assert.equal(response.status, 200, `${status}: ${JSON.stringify(response.body)}`);
    }

    const readyOrder = await Order.findById(orderId).lean();
    assert.equal(readyOrder.partnerId.toString(), partnerRegistration.body.user._id);
    const partnerWork = await partner.get("/api/partners/work");
    assert.equal(partnerWork.status, 200);
    assert.equal(partnerWork.body.active.length, 1);
    assert.equal(partnerWork.body.active[0].customerId.phone, "+91 9876543210");

    const trackingOrder = await customer.get(`/api/orders/${orderId}`);
    assert.equal(trackingOrder.status, 200);
    const deliveryCode = trackingOrder.body.order.deliveryCode;
    assert.match(deliveryCode, /^\d{4}$/);

    for (const status of ["picked_up", "out_for_delivery"]) {
      const response = await partner.patch(`/api/orders/${orderId}/status`).send({ status });
      assert.equal(response.status, 200, `${status}: ${JSON.stringify(response.body)}`);
    }
    const wrongDeliveryCode = deliveryCode === "0000" ? "0001" : "0000";
    const rejectedDelivery = await partner.patch(`/api/orders/${orderId}/status`).send({ status: "delivered", deliveryCode: wrongDeliveryCode });
    assert.equal(rejectedDelivery.status, 400);
    const delivery = await partner.patch(`/api/orders/${orderId}/status`).send({ status: "delivered", deliveryCode });
    assert.equal(delivery.status, 200, JSON.stringify(delivery.body));
    assert.equal(delivery.body.order.otp, undefined);
    const completedPartnerWork = await partner.get("/api/partners/work");
    assert.equal(completedPartnerWork.body.active.length, 0);
    assert.ok(completedPartnerWork.body.history.some((order) => order._id === orderId && order.status === "delivered"));

    const skippedStatusOrder = await Order.create({
      orderNumber: `HBSKIP${Date.now()}`,
      customerId: customerRegistration.body.user._id,
      restaurantId,
      items: [{ menuItemId, name: "Integration Thali", quantity: 1, unitPrice: 399, addOns: [] }],
      amountBreakup: { itemTotal: 399, deliveryFee: 25, taxes: 20, discount: 0, grandTotal: 444 },
      address,
      paymentMode: "cod",
      otp: "4321",
      statusHistory: [{ status: "placed", changedBy: customerRegistration.body.user._id }]
    });
    const directReadyStatus = await restaurantOwner.patch(`/api/orders/${skippedStatusOrder._id}/status`)
      .send({ status: "ready_for_pickup" });
    assert.equal(directReadyStatus.status, 200, JSON.stringify(directReadyStatus.body));
    const backwardsStatus = await restaurantOwner.patch(`/api/orders/${skippedStatusOrder._id}/status`)
      .send({ status: "accepted" });
    assert.equal(backwardsStatus.status, 409);

    const retryOrder = await Order.create({
      orderNumber: `HBRETRY${Date.now()}`,
      customerId: customerRegistration.body.user._id,
      restaurantId,
      partnerId: partnerRegistration.body.user._id,
      items: [{ menuItemId, name: "Integration Thali", quantity: 1, unitPrice: 399, addOns: [] }],
      amountBreakup: { itemTotal: 399, deliveryFee: 25, taxes: 20, discount: 0, grandTotal: 444 },
      address,
      paymentMode: "cod",
      status: "out_for_delivery",
      otp: "1234",
      statusHistory: [{ status: "out_for_delivery", changedBy: partnerRegistration.body.user._id }]
    });
    for (let attempt = 1; attempt <= 7; attempt += 1) {
      const rejectedAttempt = await partner.patch(`/api/orders/${retryOrder._id}/status`)
        .send({ status: "delivered", deliveryCode: "0000" });
      assert.equal(rejectedAttempt.status, 400);
    }
    const missingCode = await partner.patch(`/api/orders/${retryOrder._id}/status`)
      .send({ status: "delivered" });
    assert.equal(missingCode.status, 400);
    const afterRetries = await partner.patch(`/api/orders/${retryOrder._id}/status`)
      .send({ status: "delivered", deliveryCode: "1234" });
    assert.equal(afterRetries.status, 200);
    assert.equal(afterRetries.body.order.otp, undefined);

    const rating = await customer.post(`/api/orders/${orderId}/rating`).send({ rating: 5, review: "Integration test" });
    assert.equal(rating.status, 200, JSON.stringify(rating.body));

    assert.equal((await customer.put("/api/cart").send({
      restaurantId,
      items: [{ menuItemId, quantity: 1, addOns: [] }]
    })).status, 200);
    const onlineCheckout = await customer.post("/api/orders").send({ address, paymentMode: "razorpay" });
    assert.equal(onlineCheckout.status, 201, JSON.stringify(onlineCheckout.body));
    const testPayment = await customer.post(`/api/orders/${onlineCheckout.body.order._id}/payment/test`).send({});
    assert.equal(testPayment.status, 200, JSON.stringify(testPayment.body));
    assert.equal(testPayment.body.testMode, true);
    assert.equal(testPayment.body.order.paymentStatus, "paid");
    const duplicateTestPayment = await customer.post(`/api/orders/${onlineCheckout.body.order._id}/payment/test`).send({});
    assert.equal(duplicateTestPayment.status, 409);

    assert.ok(emitted.some(({ event }) => event === "order:created"));
    assert.ok(emitted.some(({ event }) => event === "order:assigned"));
    assert.ok(emitted.some(({ event }) => event === "order:status"));
    assert.ok(emitted.every(({ payload }) => payload?.otp === undefined));

    socketHttpServer = createServer();
    socketServer = new SocketServer(socketHttpServer);
    configureSocket(socketServer);
    await new Promise((resolve) => socketHttpServer.listen(0, "127.0.0.1", resolve));
    const socketUrl = `http://127.0.0.1:${socketHttpServer.address().port}`;
    const connectUser = (userId, role) => new Promise((resolve, reject) => {
      const socket = connectSocket(socketUrl, {
        auth: { token: createToken(userId, role) },
        transports: ["websocket"],
        reconnection: false
      });
      sockets.push(socket);
      socket.once("connect", () => resolve(socket));
      socket.once("connect_error", reject);
    });
    const [customerSocket, restaurantSocket, partnerSocket, pendingPartnerSocket] = await Promise.all([
      connectUser(customerRegistration.body.user._id, "customer"),
      connectUser(restaurantRegistration.body.user._id, "restaurant"),
      connectUser(partnerRegistration.body.user._id, "partner"),
      connectUser(pendingPartnerRegistration.body.user._id, "partner")
    ]);

    customerSocket.emit("order:join", orderId);
    restaurantSocket.emit("order:join", orderId);
    partnerSocket.emit("order:join", orderId);
    customerSocket.emit("restaurant:join", restaurantId);
    restaurantSocket.emit("restaurant:join", restaurantId);
    customerSocket.emit("partner:join", partnerRegistration.body.user._id);
    partnerSocket.emit("partner:join", partnerRegistration.body.user._id);
    pendingPartnerSocket.emit("order:join", orderId);
    pendingPartnerSocket.emit("partner:join", pendingPartnerRegistration.body.user._id);

    const waitForRoomMembership = async (room, expectedSockets) => {
      const expectedIds = expectedSockets.map((socket) => socket.id);
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline) {
        const members = await socketServer.in(room).fetchSockets();
        const memberIds = members.map((member) => member.id);
        if (memberIds.length === expectedIds.length && expectedIds.every((id) => memberIds.includes(id))) return members;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.fail(`Room ${room} did not contain exactly the expected sockets`);
    };

    await waitForRoomMembership(`order:${orderId}`, [customerSocket, restaurantSocket, partnerSocket]);
    await waitForRoomMembership(`restaurant:${restaurantId}`, [restaurantSocket]);
    await waitForRoomMembership(`partner:${partnerRegistration.body.user._id}`, [partnerSocket]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    await waitForRoomMembership(`user:${pendingPartnerRegistration.body.user._id}`, []);
    await waitForRoomMembership(`partner:${pendingPartnerRegistration.body.user._id}`, []);
    const partnerApproval = await admin.patch(`/api/admin/partners/${pendingPartnerRegistration.body.user._id}/verification`)
      .send({ status: "verified" });
    assert.equal(partnerApproval.status, 200, JSON.stringify(partnerApproval.body));
    assert.equal(partnerApproval.body.partner.partnerProfile.verificationStatus, "verified");
    assert.equal((await pendingPartner.get("/api/partners/work")).status, 200);
  } finally {
    sockets.forEach((socket) => socket.disconnect());
    if (socketServer) await new Promise((resolve) => socketServer.close(resolve));
    await mongoose.disconnect();
  }
});