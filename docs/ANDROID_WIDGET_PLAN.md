# RINDA HOMEMADE Android Admin Widget

## Goal
A native Android home-screen widget for the shop owner. It lists payments in `SLIP_SUBMITTED` state and lets the owner open a slip or start a payment-confirmation flow from the widget.

## Existing production contract
- Base URL: `https://rinda-homemade.vercel.app`
- Sign-in: `POST /api/admin/auth` with the existing owner password. The server returns the existing `rinda_admin_session` cookie.
- Payment list: `GET /api/admin/operations?payments=1`; display only entries whose state is `SLIP_SUBMITTED`.
- Order details: `GET /api/admin/orders`; join by `orderId` when additional customer/order information is needed.
- Slip retrieval: `POST /api/admin/operations` with `{ action: "getPaymentSlip", paymentId }`.
- Confirmation: `POST /api/admin/operations` with `{ action: "updatePayment", paymentId, state: "PAID" }`.
- The current API requires the existing signed owner session cookie. POST requests also require the same-origin check, so the native client must send the production Origin header. The server continues to enforce that only `SLIP_SUBMITTED` payments can become `PAID`.
- Successful confirmation continues through the existing Apps Script transition and Telegram notification flow. No new payment database or payment processor is introduced.

## Security requirements
- Never embed `ORDER_API_KEY`, Apps Script credentials, Telegram bot token, or `ADMIN_SESSION_SECRET` in the Android package.
- Store the short-lived owner session cookie using Android Keystore-backed encryption.
- Keep the existing eight-hour server session expiry; when expired, require the owner to sign in again.
- Require an explicit confirmation step before sending the PAID action. Show order ID and amount in that step.
- Never infer payment success from an uploaded slip. The owner must verify the bank account independently.
- Do not log passwords, cookies, slip contents, or payment identifiers.
- Use HTTPS only and disable HTTP cleartext traffic.

## Proposed Android implementation
- Native Kotlin Android application under `android-widget/`.
- Android AppWidgetProvider home-screen widget, with a small list of pending slips and manual refresh.
- WorkManager for refreshes and network actions; respect Android background execution limits.
- Login screen reuses the current owner authentication endpoint.
- Slip detail screen downloads the existing slip endpoint response and displays supported image files.
- Widget confirmation button opens a compact confirmation screen; only the explicit confirm button submits the existing PAID action.
- Widget refreshes after confirmation and shows a concise success/error state.

## Rollout and validation
1. Build the native project and verify Kotlin/Gradle compilation.
2. Verify sign-in, session expiry, pending-slip filtering, slip display, and explicit confirmation against a non-production/test order first.
3. Verify that successful confirmation changes payment/order state and sends the existing Telegram notification exactly once.
4. Install the APK on the owner's Android phone, add the widget from the launcher, and test refresh/re-login behavior.
5. Do not change the current production website or Apps Script payment flow unless a tested API gap requires it.

## Current status
Architecture and API contract documented. Native Android implementation has not yet been built, compiled, or installed.
