# RINDA HOMEMADE 🍪
Mobile-first ordering website for homemade butter cookies. Customer orders and tracking are backed only by a private Google Sheet via Google Apps Script.

## Files
- `index.html`: storefront, order form, customer order tracking
- `api/orders.js`: Vercel serverless API proxy
- `google-apps-script/Code.gs`: Google Sheets integration
- `README.md`: setup instructions

## Google Sheets setup (required before accepting real orders)
1. Create a new Google Sheet. Copy the spreadsheet ID from its URL.
2. Open Extensions → Apps Script and paste `google-apps-script/Code.gs`.
3. Replace `SHEET_ID` with the spreadsheet ID.
4. Generate a long random secret and set `API_KEY` to it in Apps Script.
5. Run `getSheet` once in Apps Script and authorize access.
6. Deploy → New deployment → Web app. Execute as **Me**; access **Anyone**. Copy the deployment URL.
7. In Vercel → Project Settings → Environment Variables, add:
   - `GOOGLE_APPS_SCRIPT_URL` = Apps Script Web App URL
   - `ORDER_API_KEY` = same random secret
8. (Optional) For Telegram order notifications, add these Vercel Environment Variables:
   - `TELEGRAM_BOT_TOKEN` = token from BotFather (keep secret)
   - `TELEGRAM_CHAT_ID` = the shop owner's Telegram chat ID
9. Redeploy the Vercel project.

## Telegram notification setup
1. Create a bot with `@BotFather` and keep its token private.
2. Open the new bot's chat as the owner and press **Start**.
3. Find the owner's numeric Telegram ID using `@userinfobot`; use that ID as `TELEGRAM_CHAT_ID`.
4. Add both variables above in Vercel → Project Settings → Environment Variables for Preview and Production.
5. Redeploy. After an order is successfully saved to Google Sheets, the API sends a Telegram message. If Telegram is unavailable, the saved order still succeeds.
6. Never paste the bot token into GitHub, the website, or a public chat. If exposed, revoke it with BotFather and issue a new token.

## Owner order management
The Google Sheet tab `Orders` is created automatically. Keep the sheet private.
- Column K (`shippingFee`): enter the delivery fee after checking the area.
- Column L (`status`): update the status to one of:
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

## Admin authentication foundation
The owner login foundation is implemented on the feature branch only.
Before testing it on a Vercel preview, configure these server-side Environment Variables:
- `ADMIN_PASSWORD_HASH`: scrypt hash in `scrypt$<32-128 hex salt>$<128 hex hash>` format. Never store a plaintext password.
- `ADMIN_SESSION_SECRET`: random secret of at least 32 bytes.
The login endpoint issues a Secure, HttpOnly, SameSite=Strict cookie. Do not expose these values in client-side code, Sheets, Telegram, or GitHub.
The current login page is a foundation only; order management, payment review, and inventory screens are not complete. Do not use this branch for real customer or payment operations yet.

## Notes
- Product price: 15 THB per bag (4 cookies).
- Shipping fee is confirmed manually by the shop based on delivery area.
- Customers track orders with order ID + phone number.
- Never commit API keys, Telegram bot tokens, customer data, or a public Sheet link.
- Free platform plans have usage limits and are subject to each provider's terms.
- This MVP does not process online payments or integrate courier GPS tracking.
