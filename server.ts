import crypto from 'node:crypto';
import dotenv from 'dotenv';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { confirmTicketPaymentPg, isPostgresConfigured, registerEventTicketPg } from './src/db/postgres.ts';
import { validateCategorySelection, validateGuestEmail, validateGuestName, DEFAULT_KCM_TICKET_TYPES } from './src/lib/ticketing.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);

function verifyWebhookSignature(rawBody: Buffer, signatureHeader: string | undefined, secret: string): boolean {
  if (!signatureHeader || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const provided = signatureHeader.replace(/^sha256=/i, '').trim();
  if (expected.length !== provided.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(provided, 'utf8'));
}

async function startServer() {
  const app = express();

  // Preserve raw body for webhook HMAC verification while parsing JSON safely
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      postgresConfigured: isPostgresConfigured(),
      paymentProviderConfigured: Boolean(process.env.PAYMENT_SECRET_KEY),
      webhookSecretConfigured: Boolean(process.env.PAYMENT_WEBHOOK_SECRET),
      emailConfigured: Boolean(process.env.EMAIL_PROVIDER_API_KEY),
    });
  });

  // Payment Checkout Session Handoff (Server-Side Integration Point)
  app.post('/api/payments/create-checkout-session', (req, res) => {
    const { ticketCode, eventSlug, amount, currency } = req.body ?? {};
    if (typeof ticketCode !== 'string' || !ticketCode.trim()) {
      return res.status(400).json({ error: 'ticketCode is required.' });
    }
    if (!process.env.PAYMENT_SECRET_KEY) {
      return res.status(501).json({
        configured: false,
        provider: process.env.PAYMENT_PROVIDER || 'stripe',
        ticketCode,
        eventSlug: typeof eventSlug === 'string' ? eventSlug : 'kcm',
        expectedAmount: typeof amount === 'number' ? amount : null,
        expectedCurrency: typeof currency === 'string' ? currency : 'ZMW',
        message:
          'Payment provider secret key is not configured. Add PAYMENT_SECRET_KEY and PAYMENT_WEBHOOK_SECRET in server environment secrets to activate live checkout.',
      });
    }

    // Integration point: call Stripe/Paystack Checkout API using process.env.PAYMENT_SECRET_KEY
    // and return the hosted checkout URL without altering ticket payment status client-side.
    return res.status(501).json({
      configured: true,
      provider: process.env.PAYMENT_PROVIDER || 'stripe',
      message: 'Connect your provider SDK call in server.ts (/api/payments/create-checkout-session).',
    });
  });

  // Trusted Server-Side Payment Provider Webhook
  app.post('/api/payments/webhook', async (req, res) => {
    const webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;
    if (!webhookSecret) {
      return res.status(501).json({ error: 'PAYMENT_WEBHOOK_SECRET is not configured on the server.' });
    }

    const rawBody = (req as express.Request & { rawBody?: Buffer }).rawBody;
    const signature = req.header('x-webhook-signature');
    if (!rawBody || !verifyWebhookSignature(rawBody, signature, webhookSecret)) {
      return res.status(401).json({ error: 'Invalid webhook signature.' });
    }

    const { ticketCode, provider, providerEventId, providerReference, paidAmount, paidCurrency } = req.body ?? {};
    if (
      typeof ticketCode !== 'string' ||
      typeof provider !== 'string' ||
      typeof providerEventId !== 'string' ||
      typeof providerReference !== 'string' ||
      typeof paidAmount !== 'number' ||
      typeof paidCurrency !== 'string'
    ) {
      return res.status(400).json({ error: 'Malformed webhook settlement payload.' });
    }

    if (isPostgresConfigured()) {
      try {
        const settlement = await confirmTicketPaymentPg({
          ticketCode,
          provider,
          providerEventId,
          providerReference,
          paidAmount,
          paidCurrency,
        });
        return res.json({ verified: true, settlement });
      } catch (err) {
        console.error('Webhook PostgreSQL settlement failed:', err);
        return res.status(422).json({ error: 'Payment settlement rejected.' });
      }
    }

    return res.json({
      verified: true,
      mode: 'integration-ready',
      message: 'Signature verified. Connect PostgreSQL or Firebase Admin settlement handler.',
    });
  });

  // Optional PostgreSQL Registration Bridge (when DATABASE_URL / PGHOST is provided)
  app.post('/api/postgres/register', async (req, res) => {
    if (!isPostgresConfigured()) {
      return res.status(501).json({ error: 'PostgreSQL is not configured in this environment.' });
    }

    const { eventSlug, guestName, guestEmail, category } = req.body ?? {};
    const nameCheck = validateGuestName(typeof guestName === 'string' ? guestName : '');
    if (!nameCheck.valid) return res.status(400).json({ error: nameCheck.error });

    const emailCheck = validateGuestEmail(typeof guestEmail === 'string' ? guestEmail : '');
    if (!emailCheck.valid) return res.status(400).json({ error: emailCheck.error });

    const categoryCheck = validateCategorySelection(
      typeof category === 'string' ? category : '',
      DEFAULT_KCM_TICKET_TYPES,
    );
    if (!categoryCheck.valid || !categoryCheck.ticketType) {
      return res.status(400).json({ error: categoryCheck.error || 'Invalid category' });
    }

    try {
      const confirmation = await registerEventTicketPg({
        eventSlug: typeof eventSlug === 'string' && eventSlug.trim() ? eventSlug.trim().toLowerCase() : 'kcm',
        guestName: nameCheck.normalized,
        guestEmail: emailCheck.normalized,
        category: categoryCheck.ticketType.name,
      });
      return res.status(201).json(confirmation);
    } catch (err) {
      console.error('PostgreSQL registration failed:', err);
      return res.status(400).json({ error: 'Could not register ticket. Check event availability and try again.' });
    }
  });

  // Email Delivery Integration Point (Never claims sent if provider key is absent)
  app.post('/api/notifications/ticket-confirmation', (req, res) => {
    const { ticketCode, guestEmail } = req.body ?? {};
    if (typeof ticketCode !== 'string' || typeof guestEmail !== 'string') {
      return res.status(400).json({ error: 'ticketCode and guestEmail are required.' });
    }
    if (!process.env.EMAIL_PROVIDER_API_KEY) {
      return res.status(202).json({
        sent: false,
        configured: false,
        message: 'Email delivery is not configured. Set EMAIL_PROVIDER_API_KEY and EMAIL_FROM_ADDRESS to enable confirmation emails.',
      });
    }
    return res.status(202).json({
      sent: false,
      configured: true,
      message: 'Connect transactional email provider SDK in server.ts (/api/notifications/ticket-confirmation).',
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KCM Ticketing server listening on http://localhost:${PORT}`);
  });
}

startServer();
