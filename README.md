# RINDA HOMEMADE 🍪
Mobile-first ordering website for homemade butter cookies. Customer orders and tracking are backed only by a private Google Sheet via Google Apps Script.

## Files
- `index.html`: storefront, order form, customer order tracking
- `api/orders.js`: Vercel serverless API proxy
- `google-apps-script/Code.gs`: Google Sheets integration
- `README.md`: setup instructions

## Google Sheets / Apps Script setup
The existing live Apps Script is the Security Hardened version supplied by the owner. Its API key is read from Script Properties as `ORDER_API_KEY`; do not replace this live project with an older template.

For a new test deployment, use `google-apps-script/ProductionCode.gs` as the integrated reference implementation. It contains the existing `create` and `track` contracts plus the owner order actions `adminListOrders` and `adminUpdateOrder`. Set Script Properties `SHEET_ID` and `ORDER_API_KEY` in the test Apps Script project before deploying; do not hardcode either secret in source. The production spreadsheet ID embedded in this reference file is sensitive operational configuration; do not make the repository public.

To enable owner order management in a test deployment:
1. Make a copy of the live spreadsheet and Apps Script project.
2. Verify `CONFIG.SHEET_ID` points to the test spreadsheet.
3. Set Script Properties → `ORDER_API_KEY` to a new long random key.
4. Deploy the test Apps Script as a Web App, executing as the owner.
5. Configure the Vercel Preview Environment Variables `GOOGLE_APPS_SCRIPT_URL` and `ORDER_API_KEY` with the test deployment values.
6. Configure `ADMIN_PASSWORD_HASH` and `ADMIN_SESSION_SECRET` for the preview environment.
7. Test order creation, tracking, admin listing, shipping updates, and status updates before considering production.

## Telegram notification setup
1. Create a bot with `@BotFather` and keep its token private.
2. Open the new bot's chat as the owner and press **Start**.
3. Find the owner's numeric Telegram ID using `@userinfobot`; use that ID as `TELEGRAM_CHAT_ID`.
4. Add both variables above in Vercel → Project Settings → Environment Variables for Preview and Production.
5. Redeploy. After an order is successfully saved to Google Sheets, the API sends a Telegram message. If Telegram is unavailable, the saved order still succeeds.
6. Never paste the bot token into GitHub, the website, or a public chat. If exposed, revoke it with BotFather and issue a new token.

## Owner order management
The integrated Apps Script actions read and update the existing `Orders` sheet. Keep the sheet private. The dashboard writes the shipping fee and fulfillment status through the authenticated Vercel API. The allowed statuses are:
  - ได้รับคำสั่งซื้อแล้ว
  - กำลังเตรียมสินค้า
  - พร้อมจัดส่ง
  - กำลังจัดส่ง
  - จัดส่งสำเร็จ

## Development branch
- Commerce-suite work is developed on `feature/rinda-commerce-suite` and is not production-ready until reviewed and tested.
- Run automated checks with `npm test` (Node.js 18 or newer).
- The API validates order fields and calculates the 15 THB unit price server-side; customer-submitted prices are ignored.
- The repository Apps Script file is a setup template, not the live hardened deployment. Do not paste it over the live Apps Script project.

## Admin authentication and dashboard
The owner login and order dashboard are implemented on the feature branch only. Before testing them on a Vercel preview, configure these server-side Environment Variables:
- `ADMIN_PASSWORD_HASH`: scrypt hash in `scrypt$<32-128 hex salt>$<128 hex hash>` format. Never store a plaintext password.
- `ADMIN_SESSION_SECRET`: random secret of at least 32 bytes.
The login endpoint issues a Secure, HttpOnly, SameSite=Strict cookie. Do not expose these values in client-side code, Sheets, Telegram, or GitHub.
The dashboard currently supports order listing, searching, shipping-fee updates, and fulfillment-status updates. Payment review and persistent inventory management are not yet integrated. Do not use this branch for real payment or stock operations yet.

## Notes
- Product price: 15 THB per bag (4 cookies).
- Shipping fee is confirmed manually by the shop based on delivery area.
- Customers track orders with order ID + phone number.
- Never commit API keys, Telegram bot tokens, customer data, or a public Sheet link.
- Free platform plans have usage limits and are subject to each provider's terms.
- This MVP does not process online payments or integrate courier GPS tracking.


## Admin order management API extension (feature branch)
The owner orders dashboard uses two additional Apps Script actions: `adminListOrders` and `adminUpdateOrder`. The integrated Apps Script reference is `google-apps-script/ProductionCode.gs`. `AdminExtensions.gs` is retained as a standalone reference only. The current live deployment is not changed by repository commits. Owner API requests are authenticated by the Vercel signed session cookie; the Apps Script API key remains server-side in Vercel. The dashboard lists up to 500 recent orders and permits shipping-fee and fulfillment-status updates. Payment confirmation and persistent inventory operations are not enabled yet.


## Persistent payment and inventory API (feature branch)

The branch now includes `google-apps-script/OperationalSheets.gs`, which adds guarded, persistent `Ingredients`, `StockMovements`, and `Payments` tabs. It must be added to the same Apps Script project as `ProductionCode.gs`; do not add the older `AdminExtensions.gs` because its function names overlap.

New Apps Script actions:
- `adminListInventory`: list ingredients and recent stock movements.
- `adminSaveIngredient`: create or update an ingredient.
- `adminRecordStockMovement`: record purchases, production usage, or adjustments; negative stock is rejected.
- `adminCreatePayment`: create a pending payment record only after the order shipping fee is set.
- `adminListPayments`: list recent payment records for owner review.
- `adminUpdatePayment`: owner-side manual confirmation/rejection/expiry transition.

The Vercel route `/api/admin/operations` requires the signed owner session and same-origin POST requests. It keeps the Apps Script API key server-side.

**Not yet customer-payment complete:** PromptPay QR payload generation/display, customer slip upload to private Drive storage, customer slip-submission endpoint, and customer-facing payment status are not included. Inventory persistence is implemented at the ingredient/stock-movement level; recipe authoring, production batches, and automatic ingredient consumption are not yet included. Do not accept real customer payments or rely on this branch for production inventory until those parts and end-to-end tests are complete.

The current branch's GitHub Actions test workflow has reported failures in recent runs; a completed green run is still required before release. The production Apps Script and Vercel deployment have not been changed by these branch commits.

## Owner inventory page (feature branch)

The owner dashboard links to `/admin/inventory.html`. The page uses the authenticated `/api/admin/operations` route to list ingredients, set opening balances, add ingredients, and record stock movements. Opening balances are also written to `StockMovements` as `ADJUSTMENT_IN` entries with reference `OPENING-STOCK`.

Before use, install the matching `google-apps-script/OperationalSheets.gs` alongside the integrated test `ProductionCode.gs` in a **copy** of the spreadsheet and Apps Script project. Configure the Preview environment with the test Apps Script URL and a dedicated API key. Do not paste this reference build over the live hardened Apps Script project. The opening-stock button only inserts known purchase items missing from the inventory; it can be retried safely after a partial failure. Packaging items without confirmed pack counts and recipe ingredients without purchase prices are intentionally not seeded.

## Current Apps Script file set for the commerce-suite preview

For the current feature-branch preview, create a **separate test Apps Script project** and add only these two source files:
- `ProductionCode.gs` — order creation/tracking, owner order actions, and dispatch for inventory/payment actions.
- `OperationalSheets.gs` — persistent Ingredients, StockMovements, and Payments handlers.

Do not add the legacy `Code.gs` template or `AdminExtensions.gs`; they contain overlapping global functions/constants and are not part of this integrated set. The API dispatch in `ProductionCode.gs` must include `adminListPayments` and call the operational handlers directly. Configure Script Properties `SHEET_ID` and `ORDER_API_KEY` on the test project, then deploy as a Web App. Keep the existing live project and spreadsheet unchanged until all storefront, order tracking, owner dashboard, inventory and payment-ledger tests pass. This pair does not by itself establish that payment-slip upload, PromptPay or other separately deployed integrations are configured.
