import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesContent = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
const sqlContent = fs.readFileSync(
  path.resolve(process.cwd(), 'supabase/migrations/202612060001_kcm_ticketing_foundation.sql'),
  'utf8',
);

test('Firestore rules enforce default deny, email verification, and PII isolation', () => {
  assert.match(rulesContent, /match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
  assert.match(rulesContent, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesContent, /allow get: if isValidTicketCode\(ticketId\) && isOrganizerMember\(existing\(\)\.organizerId\)/);
  assert.match(rulesContent, /allow list: if isOrganizerMember\(existing\(\)\.organizerId\)/);
});

test('Firestore rules block self-paid forgery, price tampering, and double check-in', () => {
  assert.match(rulesContent, /incoming\(\)\.paymentStatus == 'pending'/);
  assert.match(rulesContent, /incoming\(\)\.checkedIn == false/);
  assert.match(rulesContent, /data\.price == incoming\(\)\.price/);
  assert.match(rulesContent, /existing\(\)\.checkedIn == false &&[\s\S]*?existing\(\)\.paymentStatus == 'paid'/);
  assert.match(rulesContent, /match \/auditLogs\/\{logId\}[\s\S]*?allow update, delete: if false;/);
});

test('PostgreSQL migration fixes starter SQL bugs and enforces least privilege', () => {
  // Ensures v_category is declared and null category is rejected
  assert.match(sqlContent, /v_category text;/);
  assert.match(sqlContent, /v_category := btrim\(coalesce\(p_ticket_type_name, ''\)\);/);
  // Ensures confirm_ticket_payment is revoked from anon and authenticated
  assert.match(
    sqlContent,
    /revoke all on function public\.confirm_ticket_payment[\s\S]*?from public, anon, authenticated;/,
  );
  // Ensures composite foreign key prevents mismatched ticket_type / event
  assert.match(sqlContent, /foreign key \(ticket_type_id, event_id\)/);
  // Ensures atomic check-in checks checked_in = false and payment_status = 'paid'
  assert.match(sqlContent, /where id = v_ticket\.id\s+and checked_in = false\s+and payment_status = 'paid'/);
});
