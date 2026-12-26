# AutoCollect

Receivables management for small businesses. Import invoices from PDF, Excel or CSV, see who is late, match bank payments, and send WhatsApp payment reminders.

**React · Node.js · Express · MongoDB · WhatsApp Cloud API**

![Overview with overdue amounts by age](docs/overview.png)

## Features

- **Invoice extraction** from PDF, Excel and CSV reports, whatever the columns are called. Every row is checked and shown before it is saved.
- **Due dates** worked out from the file, the terms on the bill ("Net 45"), the customer's terms or your default, in that order
- **Bill reconciliation** that matches a bank statement to unpaid invoices, including part payments
- **WhatsApp reminders**, one at a time or in bulk, with sent, delivered and read tracking through webhooks
- **Overdue tracking** by age, by customer and by month
- **Separate accounts** for each business, with JWT sign-in

| Matching a bank statement | Sending reminders |
|---|---|
| ![Bank payments matched to invoices](docs/reconcile.png) | ![Reminder preview](docs/send.png) |

## Run it

You need [Node.js](https://nodejs.org) 22.13 or newer.

```bash
git clone https://github.com/Yashjaiswal01/autocollect.git
cd autocollect
npm install
npm run dev
```

Open http://localhost:5173 and choose **Open the demo business**. Files to import are in [`samples/`](samples).

The first start downloads a local copy of MongoDB (a few hundred MB). To use your own database instead, copy `.env.example` to `.env` and set `MONGODB_URI`.

Without WhatsApp keys the app runs in **demo mode**: nothing is sent, and delivery updates are simulated.

## How it works

```mermaid
flowchart LR
  F[PDF, Excel, CSV] --> E[Extract and check]
  E --> R[Review on screen]
  R --> DB[(MongoDB)]
  B[Bank statement] --> M[Match payments]
  M --> R
  DB --> W[Send reminders]
  W --> A[WhatsApp Cloud API]
  A -- signed webhook --> S[Delivery status]
  S --> DB
```

- **Extraction:** each file becomes a grid of cells, and the header row is found by its column names. For PDFs, text is placed into columns by its position on the page.
- **Reconciliation:** the invoice number in the reference is the strongest match, then customer plus exact amount. If only the amount matches, it is a suggestion that you must tick yourself.
- **Money** is stored as whole paise, so there are no rounding errors.
- **Payments** are saved with one atomic update, so an invoice can't be overpaid and importing a statement twice changes nothing.
- **Reminders** claim the invoice before sending, so a double click can't send two messages. Each invoice gets at most one a day unless you choose otherwise, and a customer who replies STOP gets no more.

### Security

- JWT in an `httpOnly` cookie, passwords hashed with bcrypt, and limited sign-in attempts
- Every database query is limited to the signed-in merchant, and tests check that one merchant can't reach another's data
- Webhooks are accepted only with a valid Meta signature (HMAC SHA-256)
- All input is validated with Zod

## Send real WhatsApp messages

1. Create an app with WhatsApp in the [Meta developer dashboard](https://developers.facebook.com/apps).
2. Create a **utility** template named `payment_reminder` in English, with this body, and wait for Meta to approve it:
   > Hello {{1}}, this is a reminder that invoice {{2}} for {{3}} {{4}}. If you have already paid, please ignore this message. Thank you, {{5}}. Reply STOP to turn off reminders.
3. Put the access token, phone number ID, app secret and a verify token of your choice in `.env`.
4. Set the webhook to `https://your-domain/api/webhooks/whatsapp` with the same verify token, and subscribe to `messages`.

Only message customers who have agreed to it. Meta may charge for template messages.

## Tests

```bash
npm test
```

20 tests run the API against a real MongoDB with a stand-in for Meta. They cover all the sample files, reconciliation, merchant isolation, simultaneous payments, double clicks and webhook signatures.

## Deploy

```bash
npm install
npm run build
NODE_ENV=production npm start
```

One server delivers both the API and the website. Set `MONGODB_URI` and `JWT_SECRET`, and use HTTPS, because sign-in needs it in production.

## Limits

- Scanned PDFs are not supported, because they contain no text
- Old `.xls` files need to be saved as `.xlsx` first
- All businesses on one server share one WhatsApp number

## Author

**Yash Jaiswal** · [@Yashjaiswal01](https://github.com/Yashjaiswal01)

## Licence

[MIT](LICENSE). All businesses, people and phone numbers in the demo are made up.
