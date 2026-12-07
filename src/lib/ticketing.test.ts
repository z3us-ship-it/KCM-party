import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_KCM_EVENT,
  DEFAULT_KCM_TICKET_TYPES,
  canCheckInTicket,
  canConfirmPayment,
  computeEventSummary,
  formatEventDateRange,
  formatMoney,
  generateTicketCode,
  isValidTicketCodeFormat,
  validateCategorySelection,
  validateGuestEmail,
  validateGuestName,
  type TicketRecord,
} from './ticketing';

test('validateGuestName trims whitespace and enforces 2..80 chars', () => {
  assert.equal(validateGuestName(null).valid, false);
  assert.equal(validateGuestName(' A ').valid, false);
  assert.equal(validateGuestName('A'.repeat(81)).valid, false);
  const ok = validateGuestName('  Ama Mensah  ');
  assert.equal(ok.valid, true);
  assert.equal(ok.normalized, 'Ama Mensah');
});

test('validateGuestEmail normalizes case and rejects malformed emails', () => {
  assert.equal(validateGuestEmail(undefined).valid, false);
  assert.equal(validateGuestEmail('a@b').valid, false);
  assert.equal(validateGuestEmail('@domain.com').valid, false);
  assert.equal(validateGuestEmail('bad email@example.com').valid, false);
  const ok = validateGuestEmail('  Kwame.Boateng@Example.ORG ');
  assert.equal(ok.valid, true);
  assert.equal(ok.normalized, 'kwame.boateng@example.org');
});

test('validateCategorySelection handles null/undefined/inactive categories safely', () => {
  assert.equal(validateCategorySelection(null, DEFAULT_KCM_TICKET_TYPES).valid, false);
  assert.equal(validateCategorySelection(undefined, DEFAULT_KCM_TICKET_TYPES).valid, false);
  assert.equal(validateCategorySelection('', DEFAULT_KCM_TICKET_TYPES).valid, false);
  assert.equal(validateCategorySelection('VIP', DEFAULT_KCM_TICKET_TYPES).valid, false);

  const girls = validateCategorySelection('girls', DEFAULT_KCM_TICKET_TYPES);
  assert.equal(girls.valid, true);
  assert.equal(girls.ticketType?.price, 150);

  const boys = validateCategorySelection('Boys', DEFAULT_KCM_TICKET_TYPES);
  assert.equal(boys.valid, true);
  assert.equal(boys.ticketType?.price, 200);
});

test('generateTicketCode produces valid KCM-XXXXXXXX format', () => {
  const code = generateTicketCode('kcm');
  assert.equal(isValidTicketCodeFormat(code), true);
  assert.match(code, /^KCM-[A-F0-9]{8}$/);
  assert.throws(() => generateTicketCode('!bad!'));
});

test('canCheckInTicket enforces paid-only and single-use check-in', () => {
  assert.equal(
    canCheckInTicket({ ticketCode: 'KCM-1234ABCD', paymentStatus: 'pending', checkedIn: false }).allowed,
    false,
  );
  assert.equal(
    canCheckInTicket({ ticketCode: 'KCM-1234ABCD', paymentStatus: 'paid', checkedIn: true }).allowed,
    false,
  );
  assert.equal(
    canCheckInTicket({ ticketCode: 'KCM-1234ABCD', paymentStatus: 'paid', checkedIn: false }).allowed,
    true,
  );
});

test('canConfirmPayment only permits pending tickets', () => {
  assert.equal(canConfirmPayment({ paymentStatus: 'pending' }).allowed, true);
  assert.equal(canConfirmPayment({ paymentStatus: 'paid' }).allowed, false);
  assert.equal(canConfirmPayment({ paymentStatus: 'refunded' }).allowed, false);
});

test('computeEventSummary excludes void tickets and sums paid revenue accurately', () => {
  const sample: TicketRecord[] = [
    {
      id: 'KCM-00000001',
      eventId: 'kcm-annual-2026',
      organizerId: 'kcm-events',
      ticketTypeId: 'girls',
      ticketCode: 'KCM-00000001',
      guestName: 'Guest One',
      guestEmail: 'one@example.com',
      category: 'Girls',
      price: 150,
      currency: 'USD',
      paymentStatus: 'paid',
      checkedIn: true,
    },
    {
      id: 'KCM-00000002',
      eventId: 'kcm-annual-2026',
      organizerId: 'kcm-events',
      ticketTypeId: 'boys',
      ticketCode: 'KCM-00000002',
      guestName: 'Guest Two',
      guestEmail: 'two@example.com',
      category: 'Boys',
      price: 200,
      currency: 'USD',
      paymentStatus: 'pending',
      checkedIn: false,
    },
    {
      id: 'KCM-00000003',
      eventId: 'kcm-annual-2026',
      organizerId: 'kcm-events',
      ticketTypeId: 'boys',
      ticketCode: 'KCM-00000003',
      guestName: 'Guest Three',
      guestEmail: 'three@example.com',
      category: 'Boys',
      price: 200,
      currency: 'USD',
      paymentStatus: 'void',
      checkedIn: false,
    },
  ];
  const summary = computeEventSummary(sample, 500);
  assert.equal(summary.totalRegistered, 2);
  assert.equal(summary.paidCount, 1);
  assert.equal(summary.pendingCount, 1);
  assert.equal(summary.checkedInCount, 1);
  assert.equal(summary.paidRevenue, 150);
  assert.equal(summary.remainingCapacity, 498);
  assert.equal(formatMoney(150, 'ZMW'), 'ZMW 150');
  assert.equal(formatMoney(200, 'ZMW'), 'ZMW 200');
  const formattedCat = formatEventDateRange(
    DEFAULT_KCM_EVENT.startsAt,
    DEFAULT_KCM_EVENT.endsAt,
    DEFAULT_KCM_EVENT.timezone,
  );
  assert.match(formattedCat, /Dec 27, 2026/);
  assert.match(formattedCat, /14:00 – Late CAT/);
});
