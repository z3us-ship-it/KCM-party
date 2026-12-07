import React from 'react';

export const DocumentationView: React.FC = () => {
  return (
    <main className="max-w-4xl mx-auto px-6 py-12 space-y-10">
      <div className="pb-6 border-b border-slate-200">
        <p className="text-xs font-medium text-blue-700">Architecture &amp; Deployment Reference</p>
        <h1 className="mt-2 font-display text-3xl font-bold text-slate-900 tracking-tight">
          KCM Ticketing Database &amp; Integration Guide
        </h1>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
          The repository ships with versioned PostgreSQL/Supabase migrations as well as live Firestore persistence and Express server-side integration endpoints.
        </p>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
        <h2 className="font-display text-lg font-semibold text-slate-900">01. PostgreSQL Migrations &amp; Fixes</h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          Versioned SQL migrations live in <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">supabase/migrations/</code>. They expand the initial single-event KCM draft into a multi-organizer, multi-event schema (<code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">organizers</code>, <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">organizer_members</code>, <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">events</code>, <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">ticket_types</code>, <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">tickets</code>, <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">payment_transactions</code>, and <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">audit_logs</code>).
        </p>
        <ul className="list-disc pl-5 text-sm text-slate-600 space-y-1.5">
          <li>Fixes null category checks and removes undefined variable references by reading authoritative prices from <code className="font-mono text-xs">ticket_types</code>.</li>
          <li>Enforces strict email validation, composite event/tier foreign keys, and capacity row locking during registration.</li>
          <li>Provides <code className="font-mono text-xs">confirm_ticket_payment</code> restricted exclusively to <code className="font-mono text-xs">service_role</code> and atomic <code className="font-mono text-xs">check_in_ticket</code>.</li>
        </ul>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
        <h2 className="font-display text-lg font-semibold text-slate-900">02. Payment Provider &amp; Email Integration Points</h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          Unauthenticated browser clients can never mark tickets paid. Configure server secrets in your hosting environment matching <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">.env.example</code>:
        </p>
        <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 font-mono text-xs text-slate-800 space-y-1">
          <div>PAYMENT_PROVIDER=stripe</div>
          <div>PAYMENT_SECRET_KEY=...</div>
          <div>PAYMENT_WEBHOOK_SECRET=...</div>
          <div>EMAIL_PROVIDER_API_KEY=...</div>
          <div>EMAIL_FROM_ADDRESS=tickets@kcm-events.example.org</div>
        </div>
        <p className="text-sm text-slate-600 leading-relaxed">
          Webhook settlement verifies HMAC-SHA256 signatures on <code className="font-mono text-xs">/api/payments/webhook</code> before settling payment state.
        </p>
      </section>
    </main>
  );
};
