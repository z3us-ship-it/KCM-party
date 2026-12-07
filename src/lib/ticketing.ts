export type EventStatus = 'draft' | 'published' | 'closed' | 'cancelled';
export type PaymentStatus = 'pending' | 'paid' | 'refunded' | 'void';
export type OrganizerRole = 'owner' | 'admin' | 'staff';

export interface OrganizerRecord {
  id: string;
  slug: string;
  name: string;
  contactEmail: string;
}

export interface EventRecord {
  id: string;
  organizerId: string;
  slug: string;
  name: string;
  description: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  location: string;
  capacity: number;
  currency: string;
  codePrefix: string;
  status: EventStatus;
}

export interface TicketTypeRecord {
  id: string;
  eventId: string;
  name: string;
  description: string;
  price: number;
  capacity?: number | null;
  active: boolean;
  sortOrder: number;
}

export interface TicketRecord {
  id: string;
  eventId: string;
  organizerId: string;
  ticketTypeId: string;
  ticketCode: string;
  guestName: string;
  guestEmail: string;
  category: string;
  price: number;
  currency: string;
  paymentStatus: PaymentStatus;
  paymentProvider?: string;
  paymentReference?: string;
  checkedIn: boolean;
  checkedInAt?: string | null;
  checkedInBy?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface AuditLogRecord {
  id: string;
  eventId: string;
  organizerId: string;
  ticketCode?: string;
  actorUid: string;
  actorEmail: string;
  action:
    | 'payment_confirmed'
    | 'payment_refunded'
    | 'ticket_checked_in'
    | 'event_created'
    | 'event_updated'
    | 'ticket_type_updated'
    | 'member_added';
  summary: string;
  createdAt?: string;
}

export interface RegistrationConfirmation {
  ticketCode: string;
  eventId: string;
  eventName: string;
  guestName: string;
  guestEmail: string;
  category: string;
  price: number;
  currency: string;
  paymentStatus: 'pending';
  persistedToCloud: boolean;
}

export const SUPPORTED_CURRENCIES = ['ZMW', 'USD', 'GHS', 'EUR', 'GBP', 'KES', 'NGN'] as const;

export const DEFAULT_KCM_ORGANIZER: OrganizerRecord = {
  id: 'kcm-events',
  slug: 'kcm-events',
  name: 'KCM Events',
  contactEmail: 'tickets@kcm-events.example.org',
};

export const DEFAULT_KCM_EVENT: EventRecord = {
  id: 'kcm-annual-2026',
  organizerId: 'kcm-events',
  slug: 'kcm',
  name: 'K.C.M — One Last Dance: 2026 Finale',
  description:
    'One Last Dance 2026 Finale at Choeef & Booze, Cool Side Lodge. Fun vibes & chill music, nice food by Chef, and drinks & booze. Strictly 18+ only — an additional K50 (ZMW 50) applies for payments made at the gate.',
  startsAt: '2026-12-27T12:00:00Z',
  endsAt: '2026-12-27T21:59:00Z',
  timezone: 'Africa/Lusaka',
  location: 'Choeef & Booze · Cool Side Lodge',
  capacity: 500,
  currency: 'ZMW',
  codePrefix: 'KCM',
  status: 'published',
};

export const DEFAULT_KCM_TICKET_TYPES: TicketTypeRecord[] = [
  {
    id: 'girls',
    eventId: 'kcm-annual-2026',
    name: 'Girls',
    description: 'Advance Girls pass · 18+ only · +ZMW 50 at the gate if unpaid',
    price: 150,
    capacity: 250,
    active: true,
    sortOrder: 1,
  },
  {
    id: 'boys',
    eventId: 'kcm-annual-2026',
    name: 'Boys',
    description: 'Advance Boys pass · 18+ only · +ZMW 50 at the gate if unpaid',
    price: 200,
    capacity: 250,
    active: true,
    sortOrder: 2,
  },
];

const EMAIL_PATTERN = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
const CODE_PREFIX_PATTERN = /^[A-Z0-9]{2,8}$/;
const TICKET_CODE_PATTERN = /^[A-Z0-9]{2,8}-[A-F0-9]{8}$/;

export function validateGuestName(name: string | null | undefined): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = (name ?? '').trim();
  if (normalized.length < 2 || normalized.length > 80) {
    return {
      valid: false,
      normalized,
      error: 'Please enter a full name between 2 and 80 characters.',
    };
  }
  return { valid: true, normalized };
}

export function validateGuestEmail(email: string | null | undefined): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = (email ?? '').trim().toLowerCase();
  if (normalized.length < 5 || normalized.length > 120 || !EMAIL_PATTERN.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Please enter a valid email address.',
    };
  }
  return { valid: true, normalized };
}

export function validateCategorySelection(
  category: string | null | undefined,
  ticketTypes: TicketTypeRecord[],
): {
  valid: boolean;
  ticketType?: TicketTypeRecord;
  error?: string;
} {
  const normalized = (category ?? '').trim().toLowerCase();
  if (!normalized) {
    return { valid: false, error: 'Please select a ticket category.' };
  }
  const match = ticketTypes.find(
    (t) => t.active && (t.name.trim().toLowerCase() === normalized || t.id.toLowerCase() === normalized),
  );
  if (!match) {
    return { valid: false, error: 'Selected ticket category is unavailable.' };
  }
  return { valid: true, ticketType: match };
}

export function generateTicketCode(prefix = 'KCM'): string {
  const cleanPrefix = prefix.trim().toUpperCase();
  if (!CODE_PREFIX_PATTERN.test(cleanPrefix)) {
    throw new Error('Invalid ticket code prefix');
  }
  const bytes = new Uint8Array(4);
  globalThis.crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `${cleanPrefix}-${hex}`;
}

export function isValidTicketCodeFormat(code: string | null | undefined): boolean {
  if (!code) return false;
  return TICKET_CODE_PATTERN.test(code.trim().toUpperCase());
}

export function formatMoney(amount: number, currency: string): string {
  const safeCurrency = /^[A-Z]{3}$/.test(currency) ? currency : 'ZMW';
  if (safeCurrency === 'ZMW') {
    return `ZMW ${amount.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  }
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: safeCurrency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${safeCurrency} ${amount}`;
  }
}

export function formatEventDateRange(startsAt: string, endsAt: string, timezone: string): string {
  const rawTz = (timezone || 'Africa/Lusaka').trim();
  const isCat = rawTz.toUpperCase() === 'CAT' || rawTz === 'Africa/Lusaka' || rawTz === 'Africa/Harare';
  const ianaTz = rawTz.toUpperCase() === 'CAT' ? 'Africa/Lusaka' : rawTz;
  const labelTz = isCat ? 'CAT' : rawTz;

  try {
    const start = new Date(startsAt);
    const end = new Date(endsAt);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return `${startsAt} (${labelTz})`;
    }
    const dateFmt = new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: ianaTz,
    });
    const timeFmt = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: ianaTz,
    });
    const startHour = timeFmt.format(start);
    const endHour = timeFmt.format(end);
    const endDisplay = endHour === '23:59' ? 'Late' : endHour;
    return `${dateFmt.format(start)} · ${startHour} – ${endDisplay} ${labelTz}`;
  } catch {
    return `${startsAt} (${labelTz})`;
  }
}

export function canConfirmPayment(ticket: Pick<TicketRecord, 'paymentStatus'>): {
  allowed: boolean;
  reason?: string;
} {
  if (ticket.paymentStatus === 'paid') {
    return { allowed: false, reason: 'Ticket is already marked paid.' };
  }
  if (ticket.paymentStatus !== 'pending') {
    return { allowed: false, reason: `Cannot confirm payment for a ${ticket.paymentStatus} ticket.` };
  }
  return { allowed: true };
}

export function canCheckInTicket(ticket: Pick<TicketRecord, 'paymentStatus' | 'checkedIn' | 'ticketCode'>): {
  allowed: boolean;
  reason?: string;
} {
  if (ticket.checkedIn) {
    return { allowed: false, reason: `Ticket ${ticket.ticketCode} has already been checked in.` };
  }
  if (ticket.paymentStatus !== 'paid') {
    return {
      allowed: false,
      reason: `Ticket ${ticket.ticketCode} is ${ticket.paymentStatus}. Confirm payment before check-in.`,
    };
  }
  return { allowed: true };
}

export function computeEventSummary(tickets: TicketRecord[], capacity: number) {
  const activeTickets = tickets.filter((t) => t.paymentStatus !== 'void');
  const paidTickets = activeTickets.filter((t) => t.paymentStatus === 'paid');
  const pendingTickets = activeTickets.filter((t) => t.paymentStatus === 'pending');
  const checkedInTickets = activeTickets.filter((t) => t.checkedIn);
  const paidRevenue = paidTickets.reduce((sum, t) => sum + t.price, 0);
  const remainingCapacity = Math.max(0, capacity - activeTickets.length);

  return {
    totalRegistered: activeTickets.length,
    paidCount: paidTickets.length,
    pendingCount: pendingTickets.length,
    checkedInCount: checkedInTickets.length,
    paidRevenue,
    remainingCapacity,
  };
}
