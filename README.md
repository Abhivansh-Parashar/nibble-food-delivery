# Nibble Food Delivery

Nibble is a full-stack food-delivery marketplace built as a college project. Customers can discover restaurants, customize a cart, place and track orders, and review completed deliveries. A role-aware operations application provides separate workflows for restaurant owners, delivery partners, and administrators.

## Features

### Customer application

The React customer app in [`frontend/`](./frontend) provides:

- Restaurant search, cuisine/category filters, menus, and food photography
- Cart quantity controls, coupons, saved addresses, and checkout
- Cash-on-delivery and optional Razorpay checkout/UPI QR payments
- Order history, cancellation where allowed, reorder, ratings, and live tracking
- Socket.IO updates for order status, payment, assignment, and delivery location

### Restaurant dashboard

Restaurant owners use the operations app in [`operations/`](./operations) to:

- Manage restaurant details and opening status
- Add and edit menu items and toggle availability
- Receive orders live and progress orders through kitchen statuses
- Review sales and order analytics

### Delivery partner dashboard

Delivery partners can:

- Go online/offline and share their current location
- Receive and claim eligible deliveries
- Update pickup and delivery status, verify the customer OTP, and view earnings

### Admin dashboard

Administrators can review accounts, restaurants, and orders, and approve or reject delivery-partner verification requests. Admin accounts are provisioned privately; public registration cannot create an administrator.

## Technology

- **Frontend:** React, Vite, React Router, Axios, Socket.IO client, Leaflet
- **Backend:** Node.js, Express, Socket.IO, Mongoose, Zod
- **Database:** MongoDB
- **Authentication:** Password hashing, JWT-backed httpOnly cookies, role-based authorization
- **Payments:** Optional Razorpay integration; explicitly labeled local mock payment for demonstrations
- **Testing:** Node.js integration tests and Playwright browser E2E tests
- **Deployment configuration:** Render API blueprint and Vercel projects for both frontends

## Repository layout

```text
frontend/       Customer web application
operations/     Restaurant, delivery partner, and admin workspace
src/            Express API, models, routes, services, and integration tests
tests/e2e/      Multi-role Playwright browser tests
```

## Installation and environment

Requirements: Node.js 20 or newer, npm, and Docker Desktop (or a MongoDB instance).

Clone the repository, install dependencies, and create local environment files:

```powershell
git clone <repository-url>
Set-Location nibble-food-delivery
npm ci
Copy-Item .env.example .env
Set-Location frontend
npm ci
Copy-Item .env.example .env
Set-Location ..\operations
npm ci
Copy-Item .env.example .env
Set-Location ..
```

Configure the root `.env` with a MongoDB connection string and a private JWT secret of at least 32 characters. The committed `.env.example` files contain placeholders/local development values only. Frontend configuration uses `VITE_API_URL` and `VITE_SOCKET_URL`. Google sign-in reads the public client ID from the API at runtime; `VITE_GOOGLE_CLIENT_ID` is only a fallback for local development. Add Razorpay credentials only if you intend to use provider payments. Never put private secrets in frontend `VITE_` variables because they are embedded in browser builds.

The root `.env.example` includes a local MongoDB URI for development. For a remote database, replace it with an authorized connection string and never commit that value.

## Local startup

Start Docker Desktop, then start MongoDB from the repository root:

```powershell
docker compose up -d mongodb
```

For a fresh database, seed the demo restaurants, menus, and role accounts once:

```powershell
npm run seed
```

Seeding generates passwords and writes the local-only account list to `demo-credentials.txt`. Running the seed again refreshes those demo passwords; do not rerun it if you need to preserve current demo credentials.

Start each service in its own PowerShell terminal:

**API**

```powershell
Set-Location 'C:\path\to\nibble-food-delivery'
npm run dev
```

**Customer application**

```powershell
Set-Location 'C:\path\to\nibble-food-delivery\frontend'
npm run dev
```

**Restaurant, delivery partner, and admin application**

```powershell
Set-Location 'C:\path\to\nibble-food-delivery\operations'
npm run dev
```

The API is available at `http://localhost:5000` (`GET /health`), the customer app at `http://localhost:5173`, and the operations app at `http://localhost:5174`.

To demonstrate the local mock payment, set `ENABLE_TEST_PAYMENTS=true` in the API terminal and `VITE_ENABLE_TEST_PAYMENTS=true` in the customer frontend terminal before starting them. This mock does not create a Razorpay transaction and is blocked by the API in production.

To create an administrator locally, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` (at least 12 characters) in the API environment, then run `npm run create:admin` from the repository root. Admins cannot self-register through the app.

## Tests and builds

From the repository root:

```powershell
npm test
npm run test:e2e
Set-Location frontend
npm run build
Set-Location ..\operations
npm run build
```

The integration tests require a reachable MongoDB instance. The browser E2E suite expects MongoDB and the API/customer/operations development servers on their documented local ports.

## Payments

Razorpay credentials are optional. For test-mode provider payments, configure `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` in the root `.env`. Payment signature verification and signed webhook reconciliation are implemented. Configure `RAZORPAY_WEBHOOK_SECRET` from a Razorpay dashboard webhook pointing at `/api/payments/webhook` so UPI QR payments are confirmed server-side. Do not claim a provider payment has been verified unless you completed it using the provider sandbox.

The local application test-payment endpoint is disabled by default and always disabled in production. To use it for a local demonstration, set both `ENABLE_TEST_PAYMENTS=true` for the API and `VITE_ENABLE_TEST_PAYMENTS=true` for the customer Vite app. It is not a real Razorpay payment.

## API contract

- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `POST /api/auth/google` (Google Identity token verification; set `GOOGLE_CLIENT_ID` in the API environment)
- `GET /api/restaurants/nearby?lat=12.9716&lng=77.5946&radius=5000`
- `GET /api/restaurants/:id` and `GET /api/restaurants/:id/menu`
- `GET /api/cart`, `PUT /api/cart`, `DELETE /api/cart`
- `POST /api/orders`, `GET /api/orders`, `GET /api/orders/:id`
- `GET /api/orders/:id/tracking` (OSRM route, ETA, pickup time, endpoints)
- `POST /api/orders/:id/reorder`
- `POST /api/orders/:id/payment`, `POST /api/orders/:id/payment/verify`
- `POST /api/orders/:id/payment/qr`, `GET /api/orders/:id/payment/qr`
- `PATCH /api/orders/:id/status`
- `POST /api/partners/location`, `GET /api/partners/available`
- `GET /api/partners/work`, `PATCH /api/partners/availability`, `POST /api/partners/orders/:orderId/claim`
- `GET/PATCH /api/restaurants/manage`, `GET/POST/PATCH/DELETE /api/restaurants/manage/menu`, `GET /api/restaurants/manage/analytics`
- `GET /api/admin/overview`, `PATCH /api/admin/partners/:partnerId/verification` (administrator only)

Browser requests send credentials (`withCredentials: true`) because authentication uses an httpOnly cookie. A bearer token is also accepted for mobile/API clients.

## Deployment preparation

Deployment configuration is prepared for one Render API service and two Vercel static sites. Connect a Git repository before importing these configurations:

1. Create a MongoDB Atlas database and allow network access only from the backend's required outbound addresses (or a narrowly scoped temporary rule during setup). Keep its URI in Render's secret environment settings.
2. Deploy the API from the repository root using `render.yaml`. Set `MONGO_URI`, `CLIENT_URL`, and `OPERATIONS_URL` to the Atlas URI and exact customer/operations HTTPS origins. Render generates `JWT_SECRET`; keep it stable across API restarts. Add optional Razorpay keys only when enabled. Set `GOOGLE_CLIENT_ID` on the API when Google sign-in is configured; the API exposes this public client ID through its Google auth config endpoint.
3. Create two Vercel projects, with root directories `frontend` and `operations`. For both projects set `VITE_API_URL` to the Render API origin followed by `/api`, and `VITE_SOCKET_URL` to the Render API origin without `/api`. `VITE_GOOGLE_CLIENT_ID` is optional because the frontends retrieve the client ID from the API at runtime.
4. Update the Render CORS origins (`CLIENT_URL`, `OPERATIONS_URL`) to exactly match the assigned Vercel HTTPS origins. Add both deployed HTTPS origins to the authorized JavaScript origins for the Google OAuth client.
5. Confirm the API `/health` endpoint, customer and operations sign-in, MongoDB persistence, Socket.IO updates, and Razorpay test-mode flow before switching any payment credentials to live mode.

Vercel builds fail early if `VITE_API_URL` is missing or points at localhost. Set it to the Render API's HTTPS origin plus `/api`; `VITE_SOCKET_URL` may be set to the API's HTTPS origin, or is derived from `VITE_API_URL`. Backend production startup requires explicit HTTPS values for `CLIENT_URL` and `OPERATIONS_URL`.

Do not set `ENABLE_TEST_PAYMENTS=true` in production. The API requires `NODE_ENV=production` for secure cross-site cookies; use HTTPS for both Vercel sites and the Render API. Never put MongoDB, JWT, or Razorpay secrets in Vercel build variables or source control. The Render blueprint leaves URI/origins/payment values unset for the account owner to supply. Deployment configuration alone does not mean the application has been deployed.

## Real-time contract

Socket.IO connects to the backend with browser credentials. The client can emit:

- `order:join` with an order ID
- `restaurant:join` with a restaurant ID
- `partner:join` with the authenticated partner ID

The server emits `order:created`, `order:status`, `order:assigned`, `order:payment`, and `partner:location` to role-specific rooms. Partner GPS writes are persisted as a single current `2dsphere` location with a TTL; active order rooms receive the location broadcast. When a kitchen marks an order ready, the nearest available rider with a fresh location is assigned automatically.

## Implementation notes

- Restaurant and partner coordinates use GeoJSON `Point` values with explicit `2dsphere` indexes.
- The order state machine is checked on the server; clients cannot skip role-owned transitions.
- The cart is locked to one restaurant by its `restaurantId`.
- Razorpay order creation, signature verification, signed webhook reconciliation, and UPI QR payments are implemented.
- Live tracking resolves the driving route through the public OSRM service with a ten-minute cache and falls back to a straight line (labelled in the UI) when the router is unreachable.
- The rider marker advances from the recorded pickup time against the route duration, so reopening the page resumes at the real position instead of restarting the animation.
