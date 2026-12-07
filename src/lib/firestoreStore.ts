import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  AuditLogRecord,
  canCheckInTicket,
  canConfirmPayment,
  DEFAULT_KCM_EVENT,
  DEFAULT_KCM_ORGANIZER,
  DEFAULT_KCM_TICKET_TYPES,
  EventRecord,
  EventStatus,
  generateTicketCode,
  OrganizerRole,
  PaymentStatus,
  RegistrationConfirmation,
  TicketRecord,
  TicketTypeRecord,
} from './ticketing';

function timestampToIso(value: unknown): string | undefined {
  if (!value) return undefined;
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'string') return value;
  return undefined;
}

export async function fetchPublishedEvents(): Promise<{
  events: EventRecord[];
  ticketTypesByEvent: Record<string, TicketTypeRecord[]>;
}> {
  const eventsPath = 'events';
  try {
    const q = query(collection(db, eventsPath), where('status', '==', 'published'), limit(20));
    const snap = await getDocs(q);
    const events: EventRecord[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        organizerId: String(data.organizerId),
        slug: String(data.slug),
        name: String(data.name),
        description: String(data.description ?? ''),
        startsAt: String(data.startsAt),
        endsAt: String(data.endsAt),
        timezone: String(data.timezone ?? 'Africa/Lusaka'),
        location: String(data.location ?? ''),
        capacity: Number(data.capacity ?? 100),
        currency: String(data.currency ?? 'ZMW'),
        codePrefix: String(data.codePrefix ?? 'KCM'),
        status: (data.status as EventStatus) ?? 'published',
      };
    });

    const ticketTypesByEvent: Record<string, TicketTypeRecord[]> = {};
    for (const ev of events) {
      const typesPath = `events/${ev.id}/ticketTypes`;
      try {
        const typeSnap = await getDocs(query(collection(db, typesPath), limit(20)));
        ticketTypesByEvent[ev.id] = typeSnap.docs
          .map((td) => {
            const tdata = td.data();
            return {
              id: td.id,
              eventId: ev.id,
              name: String(tdata.name),
              description: String(tdata.description ?? ''),
              price: Number(tdata.price ?? 0),
              capacity: typeof tdata.capacity === 'number' ? tdata.capacity : null,
              active: Boolean(tdata.active),
              sortOrder: Number(tdata.sortOrder ?? 0),
            };
          })
          .sort((a, b) => a.sortOrder - b.sortOrder);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, typesPath);
      }
    }

    return { events, ticketTypesByEvent };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, eventsPath);
  }
}

export async function registerTicketInFirestore(params: {
  event: EventRecord;
  ticketType: TicketTypeRecord;
  guestName: string;
  guestEmail: string;
}): Promise<RegistrationConfirmation> {
  const ticketCode = generateTicketCode(params.event.codePrefix);
  const path = `tickets/${ticketCode}`;
  try {
    await setDoc(doc(db, 'tickets', ticketCode), {
      eventId: params.event.id,
      organizerId: params.event.organizerId,
      ticketTypeId: params.ticketType.id,
      ticketCode,
      guestName: params.guestName,
      guestEmail: params.guestEmail,
      category: params.ticketType.name,
      price: params.ticketType.price,
      currency: params.event.currency,
      paymentStatus: 'pending',
      checkedIn: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      ticketCode,
      eventId: params.event.id,
      eventName: params.event.name,
      guestName: params.guestName,
      guestEmail: params.guestEmail,
      category: params.ticketType.name,
      price: params.ticketType.price,
      currency: params.event.currency,
      paymentStatus: 'pending',
      persistedToCloud: true,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function bootstrapKcmCatalogIfMissing(actorUid: string, actorEmail: string): Promise<void> {
  const orgRef = doc(db, 'organizers', DEFAULT_KCM_ORGANIZER.id);
  try {
    const orgSnap = await getDoc(orgRef);
    if (!orgSnap.exists()) {
      await setDoc(orgRef, {
        slug: DEFAULT_KCM_ORGANIZER.slug,
        name: DEFAULT_KCM_ORGANIZER.name,
        contactEmail: DEFAULT_KCM_ORGANIZER.contactEmail,
        createdAt: serverTimestamp(),
      });
    }

    const memberId = `${DEFAULT_KCM_ORGANIZER.id}_${actorUid}`;
    const memberRef = doc(db, 'organizerMembers', memberId);
    const memberSnap = await getDoc(memberRef);
    if (!memberSnap.exists()) {
      await setDoc(memberRef, {
        organizerId: DEFAULT_KCM_ORGANIZER.id,
        uid: actorUid,
        email: actorEmail,
        role: 'owner',
        createdAt: serverTimestamp(),
      });
    }

    const eventRef = doc(db, 'events', DEFAULT_KCM_EVENT.id);
    const eventSnap = await getDoc(eventRef);
    if (!eventSnap.exists()) {
      await setDoc(eventRef, {
        organizerId: DEFAULT_KCM_EVENT.organizerId,
        slug: DEFAULT_KCM_EVENT.slug,
        name: DEFAULT_KCM_EVENT.name,
        description: DEFAULT_KCM_EVENT.description,
        startsAt: DEFAULT_KCM_EVENT.startsAt,
        endsAt: DEFAULT_KCM_EVENT.endsAt,
        timezone: DEFAULT_KCM_EVENT.timezone,
        location: DEFAULT_KCM_EVENT.location,
        capacity: DEFAULT_KCM_EVENT.capacity,
        currency: DEFAULT_KCM_EVENT.currency,
        codePrefix: DEFAULT_KCM_EVENT.codePrefix,
        status: DEFAULT_KCM_EVENT.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      for (const tier of DEFAULT_KCM_TICKET_TYPES) {
        await setDoc(doc(db, `events/${DEFAULT_KCM_EVENT.id}/ticketTypes`, tier.id), {
          eventId: DEFAULT_KCM_EVENT.id,
          name: tier.name,
          description: tier.description,
          price: tier.price,
          capacity: tier.capacity ?? null,
          active: tier.active,
          sortOrder: tier.sortOrder,
        });
      }

      await setDoc(doc(collection(db, 'auditLogs')), {
        eventId: DEFAULT_KCM_EVENT.id,
        organizerId: DEFAULT_KCM_ORGANIZER.id,
        actorUid,
        actorEmail,
        action: 'event_created',
        summary: `Initialized ${DEFAULT_KCM_EVENT.name} with Girls (150) and Boys (200) tiers.`,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'organizers/kcm-events');
  }
}

export async function fetchAdminDashboardData(actorUid: string, isSuperAdmin: boolean): Promise<{
  events: EventRecord[];
  ticketTypesByEvent: Record<string, TicketTypeRecord[]>;
  tickets: TicketRecord[];
  auditLogs: AuditLogRecord[];
}> {
  let organizerIds: string[] = [];

  if (isSuperAdmin) {
    organizerIds = [DEFAULT_KCM_ORGANIZER.id];
  } else {
    try {
      const memSnap = await getDocs(
        query(collection(db, 'organizerMembers'), where('uid', '==', actorUid), limit(20)),
      );
      organizerIds = memSnap.docs.map((d) => String(d.data().organizerId));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'organizerMembers');
    }
  }

  if (organizerIds.length === 0) {
    return { events: [], ticketTypesByEvent: {}, tickets: [], auditLogs: [] };
  }

  const events: EventRecord[] = [];
  const ticketTypesByEvent: Record<string, TicketTypeRecord[]> = {};
  const tickets: TicketRecord[] = [];
  const auditLogs: AuditLogRecord[] = [];

  for (const orgId of organizerIds.slice(0, 5)) {
    try {
      const evSnap = await getDocs(query(collection(db, 'events'), where('organizerId', '==', orgId), limit(25)));
      for (const d of evSnap.docs) {
        const data = d.data();
        events.push({
          id: d.id,
          organizerId: String(data.organizerId),
          slug: String(data.slug),
          name: String(data.name),
          description: String(data.description ?? ''),
          startsAt: String(data.startsAt),
          endsAt: String(data.endsAt),
          timezone: String(data.timezone ?? 'Africa/Lusaka'),
          location: String(data.location ?? ''),
          capacity: Number(data.capacity ?? 100),
          currency: String(data.currency ?? 'ZMW'),
          codePrefix: String(data.codePrefix ?? 'KCM'),
          status: (data.status as EventStatus) ?? 'draft',
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'events');
    }

    try {
      const tSnap = await getDocs(
        query(collection(db, 'tickets'), where('organizerId', '==', orgId), limit(250)),
      );
      for (const d of tSnap.docs) {
        const data = d.data();
        tickets.push({
          id: d.id,
          eventId: String(data.eventId),
          organizerId: String(data.organizerId),
          ticketTypeId: String(data.ticketTypeId),
          ticketCode: String(data.ticketCode),
          guestName: String(data.guestName),
          guestEmail: String(data.guestEmail),
          category: String(data.category),
          price: Number(data.price ?? 0),
          currency: String(data.currency ?? 'ZMW'),
          paymentStatus: (data.paymentStatus as PaymentStatus) ?? 'pending',
          paymentProvider: data.paymentProvider ? String(data.paymentProvider) : undefined,
          paymentReference: data.paymentReference ? String(data.paymentReference) : undefined,
          checkedIn: Boolean(data.checkedIn),
          checkedInAt: timestampToIso(data.checkedInAt) ?? null,
          checkedInBy: data.checkedInBy ? String(data.checkedInBy) : null,
          createdAt: timestampToIso(data.createdAt),
          updatedAt: timestampToIso(data.updatedAt),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'tickets');
    }

    try {
      const aSnap = await getDocs(
        query(collection(db, 'auditLogs'), where('organizerId', '==', orgId), limit(100)),
      );
      for (const d of aSnap.docs) {
        const data = d.data();
        auditLogs.push({
          id: d.id,
          eventId: String(data.eventId),
          organizerId: String(data.organizerId),
          ticketCode: data.ticketCode ? String(data.ticketCode) : undefined,
          actorUid: String(data.actorUid),
          actorEmail: String(data.actorEmail),
          action: data.action,
          summary: String(data.summary),
          createdAt: timestampToIso(data.createdAt),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'auditLogs');
    }
  }

  tickets.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  auditLogs.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  for (const ev of events) {
    try {
      const typeSnap = await getDocs(query(collection(db, `events/${ev.id}/ticketTypes`), limit(20)));
      ticketTypesByEvent[ev.id] = typeSnap.docs
        .map((td) => {
          const tdata = td.data();
          return {
            id: td.id,
            eventId: ev.id,
            name: String(tdata.name),
            description: String(tdata.description ?? ''),
            price: Number(tdata.price ?? 0),
            capacity: typeof tdata.capacity === 'number' ? tdata.capacity : null,
            active: Boolean(tdata.active),
            sortOrder: Number(tdata.sortOrder ?? 0),
          };
        })
        .sort((a, b) => a.sortOrder - b.sortOrder);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `events/${ev.id}/ticketTypes`);
    }
  }

  return { events, ticketTypesByEvent, tickets, auditLogs };
}

export async function confirmPaymentAdmin(params: {
  ticket: TicketRecord;
  provider: string;
  reference: string;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const guard = canConfirmPayment(params.ticket);
  if (!guard.allowed) {
    throw new Error(guard.reason || 'Payment cannot be confirmed.');
  }
  const cleanProvider = params.provider.trim();
  const cleanRef = params.reference.trim();
  if (cleanProvider.length < 2 || cleanRef.length < 3) {
    throw new Error('Payment provider and reference ID (min 3 characters) are required.');
  }

  const path = `tickets/${params.ticket.ticketCode}`;
  try {
    await runTransaction(db, async (tx) => {
      const ticketRef = doc(db, 'tickets', params.ticket.ticketCode);
      const snap = await tx.get(ticketRef);
      if (!snap.exists()) {
        throw new Error('Ticket record no longer exists.');
      }
      const liveData = snap.data();
      if (liveData.paymentStatus !== 'pending') {
        throw new Error(`Ticket is already marked ${String(liveData.paymentStatus)}.`);
      }

      tx.update(ticketRef, {
        paymentStatus: 'paid',
        paymentProvider: cleanProvider,
        paymentReference: cleanRef,
        updatedAt: serverTimestamp(),
      });

      const auditRef = doc(collection(db, 'auditLogs'));
      tx.set(auditRef, {
        eventId: params.ticket.eventId,
        organizerId: params.ticket.organizerId,
        ticketCode: params.ticket.ticketCode,
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
        action: 'payment_confirmed',
        summary: `Reconciled payment for ${params.ticket.ticketCode} (${cleanProvider}: ${cleanRef}).`,
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && !err.message.toLowerCase().includes('permission')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function checkInTicketAtomic(params: {
  ticketCode: string;
  eventId?: string;
  actorUid: string;
  actorEmail: string;
}): Promise<TicketRecord> {
  const cleanCode = params.ticketCode.trim().toUpperCase();
  const path = `tickets/${cleanCode}`;
  try {
    return await runTransaction(db, async (tx) => {
      const ticketRef = doc(db, 'tickets', cleanCode);
      const snap = await tx.get(ticketRef);
      if (!snap.exists()) {
        throw new Error(`No ticket found for code ${cleanCode}.`);
      }
      const data = snap.data();
      if (params.eventId && data.eventId !== params.eventId) {
        throw new Error(`Ticket ${cleanCode} belongs to a different event.`);
      }

      const ticket: TicketRecord = {
        id: snap.id,
        eventId: String(data.eventId),
        organizerId: String(data.organizerId),
        ticketTypeId: String(data.ticketTypeId),
        ticketCode: String(data.ticketCode),
        guestName: String(data.guestName),
        guestEmail: String(data.guestEmail),
        category: String(data.category),
        price: Number(data.price ?? 0),
        currency: String(data.currency ?? 'ZMW'),
        paymentStatus: data.paymentStatus as PaymentStatus,
        paymentProvider: data.paymentProvider ? String(data.paymentProvider) : undefined,
        paymentReference: data.paymentReference ? String(data.paymentReference) : undefined,
        checkedIn: Boolean(data.checkedIn),
        checkedInAt: timestampToIso(data.checkedInAt) ?? null,
        checkedInBy: data.checkedInBy ? String(data.checkedInBy) : null,
      };

      const guard = canCheckInTicket(ticket);
      if (!guard.allowed) {
        throw new Error(guard.reason || 'Check-in rejected.');
      }

      tx.update(ticketRef, {
        checkedIn: true,
        checkedInAt: serverTimestamp(),
        checkedInBy: params.actorUid,
        updatedAt: serverTimestamp(),
      });

      const auditRef = doc(collection(db, 'auditLogs'));
      tx.set(auditRef, {
        eventId: ticket.eventId,
        organizerId: ticket.organizerId,
        ticketCode: ticket.ticketCode,
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
        action: 'ticket_checked_in',
        summary: `Checked in ${ticket.guestName} (${ticket.category}) with code ${ticket.ticketCode}.`,
        createdAt: serverTimestamp(),
      });

      return {
        ...ticket,
        checkedIn: true,
        checkedInAt: new Date().toISOString(),
        checkedInBy: params.actorUid,
      };
    });
  } catch (err) {
    if (err instanceof Error && !err.message.toLowerCase().includes('permission')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createEventWithTiers(params: {
  organizerId: string;
  name: string;
  slug: string;
  description: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  location: string;
  capacity: number;
  currency: string;
  codePrefix: string;
  tiers: { name: string; description: string; price: number }[];
  actorUid: string;
  actorEmail: string;
}): Promise<string> {
  const eventId = params.slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  try {
    await setDoc(doc(db, 'events', eventId), {
      organizerId: params.organizerId,
      slug: eventId,
      name: params.name.trim(),
      description: params.description.trim(),
      startsAt: params.startsAt,
      endsAt: params.endsAt,
      timezone: params.timezone.trim(),
      location: params.location.trim(),
      capacity: Math.max(1, Math.floor(params.capacity)),
      currency: params.currency.trim().toUpperCase(),
      codePrefix: params.codePrefix.trim().toUpperCase(),
      status: 'published',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (let idx = 0; idx < params.tiers.length; idx++) {
      const tier = params.tiers[idx];
      const tierId = tier.name.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-') || `tier-${idx + 1}`;
      await setDoc(doc(db, `events/${eventId}/ticketTypes`, tierId), {
        eventId,
        name: tier.name.trim(),
        description: tier.description.trim(),
        price: Math.max(0, Math.floor(tier.price)),
        capacity: null,
        active: true,
        sortOrder: idx + 1,
      });
    }

    await setDoc(doc(collection(db, 'auditLogs')), {
      eventId,
      organizerId: params.organizerId,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      action: 'event_created',
      summary: `Created event "${params.name.trim()}" (${params.currency.toUpperCase()}).`,
      createdAt: serverTimestamp(),
    });

    return eventId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `events/${eventId}`);
  }
}

export async function updateEventSettings(params: {
  event: EventRecord;
  currency: string;
  status: EventStatus;
  capacity: number;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const path = `events/${params.event.id}`;
  try {
    await updateDoc(doc(db, 'events', params.event.id), {
      currency: params.currency.toUpperCase(),
      status: params.status,
      capacity: Math.max(1, Math.floor(params.capacity)),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(collection(db, 'auditLogs')), {
      eventId: params.event.id,
      organizerId: params.event.organizerId,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      action: 'event_updated',
      summary: `Updated ${params.event.name}: status=${params.status}, currency=${params.currency.toUpperCase()}, capacity=${params.capacity}.`,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function addOrganizerMember(params: {
  organizerId: string;
  eventId: string;
  memberUid: string;
  memberEmail: string;
  role: OrganizerRole;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const memberId = `${params.organizerId}_${params.memberUid.trim()}`;
  try {
    await setDoc(doc(db, 'organizerMembers', memberId), {
      organizerId: params.organizerId,
      uid: params.memberUid.trim(),
      email: params.memberEmail.trim().toLowerCase(),
      role: params.role,
      createdAt: serverTimestamp(),
    });
    await setDoc(doc(collection(db, 'auditLogs')), {
      eventId: params.eventId,
      organizerId: params.organizerId,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      action: 'member_added',
      summary: `Granted ${params.role} access to ${params.memberEmail.trim().toLowerCase()}.`,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `organizerMembers/${memberId}`);
  }
}
