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
4. Add `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in Vercel → Project Settings → Environment Variables for Preview and Production. To notify a second shop owner, have them open the same bot, press Start, send it a message, then add their numeric chat ID as `TELEGRAM_CHAT_ID_2` in the same environments. Keep the bot token private.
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

## Customer payment flow (feature branch; not production-enabled)

The feature branch adds:
- `payment.html` and `api/payments.js`: customer lookup by order ID + order phone, dynamic PromptPay QR, optional bank transfer details, and slip submission.
- `google-apps-script/CustomerPayments.gs`: server-side order/phone verification, 12-hour expiry enforcement, and private Drive slip storage.
- `api/admin/payment-slip.js`: owner-session-only slip viewing; `adminGetPaymentSlip` is available through the Apps Script API.
- Payment expiry is stored in a new `expiresAt` column appended to the existing Payments tab. Existing columns and rows are preserved; legacy records with no expiry remain unchanged.

### Required Preview configuration
Vercel Preview Environment Variables:
- `PROMPTPAY_ID`: the shop's 10-digit PromptPay mobile number. Keep server-side only.
- `BANK_NAME`, `BANK_ACCOUNT_NAME`, `BANK_ACCOUNT_NUMBER`: optional; bank transfer is displayed only when all three are set.
- Existing `GOOGLE_APPS_SCRIPT_URL`, `ORDER_API_KEY`, `ADMIN_SESSION_SECRET` are still required.

Apps Script test project:
1. Use a copy of the production spreadsheet and a separate test Apps Script deployment.
2. Add `CustomerPayments.gs` alongside `OperationalSheets.gs` and the matching integrated reference `ProductionCode.gs`. Do not paste the reference over the live hardened project.
3. Create a private Drive folder for payment slips. Set Script Properties `PAYMENT_SLIP_FOLDER_ID` to that folder ID. Do not enable link sharing.
4. Deploy the test Web App and configure its URL and a dedicated test API key in Vercel Preview.
5. Add the Preview-only payment variables above. Do not add the PromptPay ID to repository source code.

Customer uploads are limited to JPEG, PNG, and PDF. The API checks the declared type and Apps Script checks the file signature before storing it in private Drive. The file ID is never sent to the customer. Only the owner session can retrieve the slip. A submitted slip remains `SLIP_SUBMITTED`; it is never automatically marked `PAID`.

**Release blockers:** The live Apps Script deployment is not modified by these Git commits. Do not enable real customer payments until the matching Apps Script actions are installed in a test project, Preview secrets and private Drive folder are configured, slip review is verified, and end-to-end tests pass. The existing finance dashboard has manual PAID/REJECTED controls; always inspect the uploaded slip and confirm funds in the bank before choosing PAID.
