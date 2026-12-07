import React, { useEffect, useMemo, useState } from 'react';
import { signInWithPopup, signOut, User } from 'firebase/auth';
import { CheckCircle2, LogIn, LogOut, Plus, QrCode, Search, ShieldCheck, UserPlus } from 'lucide-react';
import { auth, googleAuthProvider } from '../lib/firebase';
import {
  addOrganizerMember,
  bootstrapKcmCatalogIfMissing,
  checkInTicketAtomic,
  confirmPaymentAdmin,
  createEventWithTiers,
  fetchAdminDashboardData,
  updateEventSettings,
} from '../lib/firestoreStore';
import {
  AuditLogRecord,
  computeEventSummary,
  DEFAULT_KCM_ORGANIZER,
  EventRecord,
  EventStatus,
  formatMoney,
  OrganizerRole,
  PaymentStatus,
  SUPPORTED_CURRENCIES,
  TicketRecord,
  TicketTypeRecord,
} from '../lib/ticketing';

type AdminTab = 'ledger' | 'checkin' | 'events' | 'audit' | 'team';

interface AdminConsoleProps {
  user: User | null;
  onCatalogUpdated: () => void;
}

export const AdminConsole: React.FC<AdminConsoleProps> = ({ user, onCatalogUpdated }) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('ledger');
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [ticketTypesByEvent, setTicketTypesByEvent] = useState<Record<string, TicketTypeRecord[]>>({});
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  // Ledger filters & reconciliation state
  const [searchTerm, setSearchTerm] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<'all' | PaymentStatus>('all');
  const [reconcilingTicket, setReconcilingTicket] = useState<TicketRecord | null>(null);
  const [providerInput, setProviderInput] = useState('stripe');
  const [referenceInput, setReferenceInput] = useState('');

  // Door check-in state
  const [scanCode, setScanCode] = useState('');
  const [scanResult, setScanResult] = useState<{ ok: boolean; message: string; ticket?: TicketRecord } | null>(null);

  // New event form state
  const [newEventName, setNewEventName] = useState('');
  const [newEventSlug, setNewEventSlug] = useState('');
  const [newEventLocation, setNewEventLocation] = useState('');
  const [newEventTimezone, setNewEventTimezone] = useState('Africa/Lusaka');
  const [newEventCapacity, setNewEventCapacity] = useState('300');
  const [newEventCurrency, setNewEventCurrency] = useState('ZMW');
  const [newEventPrefix, setNewEventPrefix] = useState('KCM2');
  const [tierOneName, setTierOneName] = useState('Girls');
  const [tierOnePrice, setTierOnePrice] = useState('150');
  const [tierTwoName, setTierTwoName] = useState('Boys');
  const [tierTwoPrice, setTierTwoPrice] = useState('200');

  // Team invite state
  const [memberUid, setMemberUid] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<OrganizerRole>('staff');

  const isSuperAdmin = Boolean(user?.email && user.email.toLowerCase() === 'zeusishim010100@gmail.com');

  const loadDashboard = async (currentUser: User) => {
    setIsLoading(true);
    setStatusError(null);
    try {
      if (currentUser.email && currentUser.email.toLowerCase() === 'zeusishim010100@gmail.com') {
        await bootstrapKcmCatalogIfMissing(currentUser.uid, currentUser.email);
        onCatalogUpdated();
      }
      const data = await fetchAdminDashboardData(
        currentUser.uid,
        Boolean(currentUser.email && currentUser.email.toLowerCase() === 'zeusishim010100@gmail.com'),
      );
      setEvents(data.events);
      setTicketTypesByEvent(data.ticketTypesByEvent);
      setTickets(data.tickets);
      setAuditLogs(data.auditLogs);
      if (data.events.length > 0 && !data.events.some((e) => e.id === selectedEventId)) {
        setSelectedEventId(data.events[0].id);
      }
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Unable to load organizer workspace.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (user) {
      void loadDashboard(user);
    }
  }, [user?.uid]);

  const currentEvent = events.find((e) => e.id === selectedEventId) ?? events[0] ?? null;
  const eventTickets = useMemo(
    () => (currentEvent ? tickets.filter((t) => t.eventId === currentEvent.id) : []),
    [tickets, currentEvent?.id],
  );
  const summary = useMemo(
    () => computeEventSummary(eventTickets, currentEvent?.capacity ?? 0),
    [eventTickets, currentEvent?.capacity],
  );

  const filteredTickets = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return eventTickets.filter((t) => {
      if (paymentFilter !== 'all' && t.paymentStatus !== paymentFilter) return false;
      if (!q) return true;
      return (
        t.ticketCode.toLowerCase().includes(q) ||
        t.guestName.toLowerCase().includes(q) ||
        t.guestEmail.toLowerCase().includes(q)
      );
    });
  }, [eventTickets, searchTerm, paymentFilter]);

  const handleGoogleSignIn = async () => {
    setStatusError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Sign-in could not be completed.');
    }
  };

  const handleReconcileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !reconcilingTicket) return;
    setActionMessage(null);
    setStatusError(null);
    try {
      await confirmPaymentAdmin({
        ticket: reconcilingTicket,
        provider: providerInput,
        reference: referenceInput,
        actorUid: user.uid,
        actorEmail: user.email || 'organizer@kcm-events',
      });
      setReconcilingTicket(null);
      setReferenceInput('');
      setActionMessage(`Marked ${reconcilingTicket.ticketCode} as paid and recorded audit trail.`);
      await loadDashboard(user);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not confirm payment.');
    }
  };

  const handleDoorCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !currentEvent) return;
    setScanResult(null);
    try {
      const checked = await checkInTicketAtomic({
        ticketCode: scanCode,
        eventId: currentEvent.id,
        actorUid: user.uid,
        actorEmail: user.email || 'staff@kcm-events',
      });
      setScanResult({
        ok: true,
        message: `Checked in ${checked.guestName} (${checked.category}) — ${checked.ticketCode}.`,
        ticket: checked,
      });
      setScanCode('');
      await loadDashboard(user);
    } catch (err) {
      setScanResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Check-in failed.',
      });
    }
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setStatusError(null);
    setActionMessage(null);
    try {
      const now = new Date();
      const startsAt = new Date(now.getTime() + 7 * 86400000).toISOString();
      const endsAt = new Date(now.getTime() + 7 * 86400000 + 4 * 3600000).toISOString();
      const createdId = await createEventWithTiers({
        organizerId: currentEvent?.organizerId ?? DEFAULT_KCM_ORGANIZER.id,
        name: newEventName,
        slug: newEventSlug || newEventName,
        description: `${newEventName.trim()} official event registration and door check-in.`,
        startsAt,
        endsAt,
        timezone: newEventTimezone,
        location: newEventLocation,
        capacity: Number(newEventCapacity) || 250,
        currency: newEventCurrency,
        codePrefix: newEventPrefix,
        tiers: [
          { name: tierOneName, description: `${tierOneName} admission pass`, price: Number(tierOnePrice) || 0 },
          { name: tierTwoName, description: `${tierTwoName} admission pass`, price: Number(tierTwoPrice) || 0 },
        ],
        actorUid: user.uid,
        actorEmail: user.email || 'organizer@kcm-events',
      });
      setNewEventName('');
      setNewEventSlug('');
      setNewEventLocation('');
      setSelectedEventId(createdId);
      setActionMessage(`Published new event "${newEventName}" and refreshed live catalog.`);
      onCatalogUpdated();
      await loadDashboard(user);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not create event.');
    }
  };

  const handleQuickEventUpdate = async (status: EventStatus, currency: string, capacity: number) => {
    if (!user || !currentEvent) return;
    setStatusError(null);
    try {
      await updateEventSettings({
        event: currentEvent,
        status,
        currency,
        capacity,
        actorUid: user.uid,
        actorEmail: user.email || 'organizer@kcm-events',
      });
      setActionMessage(`Updated ${currentEvent.name} settings.`);
      onCatalogUpdated();
      await loadDashboard(user);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Failed to update event.');
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !currentEvent) return;
    setStatusError(null);
    try {
      await addOrganizerMember({
        organizerId: currentEvent.organizerId,
        eventId: currentEvent.id,
        memberUid,
        memberEmail,
        role: memberRole,
        actorUid: user.uid,
        actorEmail: user.email || 'organizer@kcm-events',
      });
      setMemberUid('');
      setMemberEmail('');
      setActionMessage(`Added ${memberEmail} as ${memberRole} for organizer ${currentEvent.organizerId}.`);
      await loadDashboard(user);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not add team member.');
    }
  };

  if (!user) {
    return (
      <main className="max-w-4xl mx-auto px-6 py-16">
        <div className="bg-white border border-slate-200 rounded-xl p-10 max-w-xl mx-auto">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-blue-700">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            Organizer &amp; Door Staff Access
          </div>
          <h1 className="mt-3 font-display text-3xl font-bold text-slate-900 tracking-tight">
            Sign in to Manage Events
          </h1>
          <p className="mt-3 text-sm text-slate-600 leading-relaxed">
            Ticket records contain guest contact information and payment reconciliation controls. Access is scoped by organizer membership and requires a verified sign-in.
          </p>

          {statusError && (
            <div role="alert" className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
              {statusError}
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleSignIn}
            className="mt-6 inline-flex items-center gap-2.5 px-5 py-2.5 rounded-lg bg-fuchsia-600 text-white text-sm font-semibold hover:bg-fuchsia-700 transition-colors"
          >
            <LogIn className="w-4 h-4" aria-hidden="true" />
            Sign in with Google
          </button>

          <div className="mt-8 pt-6 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-slate-600">
            <div>
              <span className="font-semibold text-slate-800 block">Atomic Door Check-In</span>
              Single-use ticket lookup prevents concurrent double check-in.
            </div>
            <div>
              <span className="font-semibold text-slate-800 block">Scoped Audit Trail</span>
              Every payment update and check-in records actor identity and timestamp.
            </div>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="max-w-6xl mx-auto px-6 py-10 space-y-8">
      {/* Workspace Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs text-slate-500">
            Signed in as <span className="font-medium text-slate-800">{user.email}</span>
            <span aria-hidden="true"> · </span>
            <span>{isSuperAdmin ? 'Organizer Owner' : 'Organizer Staff'}</span>
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-slate-900 tracking-tight">
            Organizer &amp; Check-In Console
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {events.length > 0 && (
            <div className="flex items-center gap-2">
              <label htmlFor="admin-event-select" className="text-xs font-medium text-slate-600">
                Event
              </label>
              <select
                id="admin-event-select"
                value={currentEvent?.id ?? ''}
                onChange={(e) => setSelectedEventId(e.target.value)}
                className="px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.name} ({ev.status})
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            Sign Out
          </button>
        </div>
      </div>

      {statusError && (
        <div role="alert" className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
          {statusError}
        </div>
      )}

      {actionMessage && (
        <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          {actionMessage}
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <section aria-label="Event Metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Registered Passes</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {summary.totalRegistered}
            <span className="text-sm font-normal text-slate-400"> / {currentEvent?.capacity ?? 0}</span>
          </div>
        </div>
        <div className="bg-white border border-purple-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Paid Revenue</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#240B4C] tabular-nums">
            {formatMoney(summary.paidRevenue, currentEvent?.currency ?? 'ZMW')}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Pending Payment</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-amber-700 tabular-nums">
            {summary.pendingCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Checked In</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
            {summary.checkedInCount}
            <span className="text-sm font-normal text-slate-400"> / {summary.paidCount} paid</span>
          </div>
        </div>
      </section>

      {/* Segmented Console Navigation */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
        {(
          [
            ['ledger', 'Ticket Ledger'],
            ['checkin', 'Door Check-In'],
            ['events', 'Events & Tiers'],
            ['audit', 'Audit Trail'],
            ['team', 'Team Access'],
          ] as [AdminTab, string][]
        ).map(([tabKey, label]) => (
          <button
            key={tabKey}
            type="button"
            onClick={() => setActiveTab(tabKey)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === tabKey
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
      ) : events.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
          <h2 className="font-display text-lg font-semibold text-slate-900">No Organizer Access Found</h2>
          <p className="mt-2 text-sm text-slate-600 max-w-md mx-auto">
            Your UID (<span className="font-mono">{user.uid}</span>) is not yet assigned to an organizer. Ask an organizer owner to add your UID under Team Access.
          </p>
        </div>
      ) : (
        <>
          {/* Ticket Ledger Tab */}
          {activeTab === 'ledger' && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="relative flex-1 min-w-[240px] max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                  <input
                    type="search"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search ticket code, guest name, or email"
                    aria-label="Search tickets"
                    className="w-full pl-9 pr-3.5 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(['all', 'pending', 'paid', 'refunded'] as const).map((statusKey) => (
                    <button
                      key={statusKey}
                      type="button"
                      onClick={() => setPaymentFilter(statusKey)}
                      className={`px-3 py-1 text-xs font-medium rounded-md capitalize whitespace-nowrap ${
                        paymentFilter === statusKey
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {statusKey}
                    </button>
                  ))}
                </div>
              </div>

              {reconcilingTicket && (
                <form
                  onSubmit={handleReconcileSubmit}
                  className="bg-white border border-blue-200 rounded-xl p-5 flex flex-wrap items-end gap-4"
                >
                  <div>
                    <div className="text-xs font-medium text-slate-500">Reconciling Ticket</div>
                    <div className="font-mono text-sm font-semibold text-slate-900">
                      {reconcilingTicket.ticketCode} · {reconcilingTicket.guestName}
                    </div>
                  </div>
                  <div>
                    <label htmlFor="rec-provider" className="block text-xs font-medium text-slate-600 mb-1">
                      Provider
                    </label>
                    <input
                      id="rec-provider"
                      type="text"
                      value={providerInput}
                      onChange={(e) => setProviderInput(e.target.value)}
                      required
                      className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="flex-1 min-w-[200px]">
                    <label htmlFor="rec-ref" className="block text-xs font-medium text-slate-600 mb-1">
                      Provider Transaction Reference
                    </label>
                    <input
                      id="rec-ref"
                      type="text"
                      value={referenceInput}
                      onChange={(e) => setReferenceInput(e.target.value)}
                      placeholder="ch_3Qx... or bank-ref-991"
                      required
                      className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      className="px-4 py-1.5 rounded-lg bg-blue-700 text-white text-sm font-medium hover:bg-blue-800"
                    >
                      Confirm Paid
                    </button>
                    <button
                      type="button"
                      onClick={() => setReconcilingTicket(null)}
                      className="px-3 py-1.5 text-sm text-slate-600 hover:text-slate-900"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                {filteredTickets.length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-600">
                    No tickets match the current filter for {currentEvent?.name}.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                          <th className="py-3 px-4">Code</th>
                          <th className="py-3 px-4">Guest</th>
                          <th className="py-3 px-4">Tier</th>
                          <th className="py-3 px-4 text-right">Amount</th>
                          <th className="py-3 px-4">Payment</th>
                          <th className="py-3 px-4">Check-In</th>
                          <th className="py-3 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredTickets.map((ticket) => (
                          <tr key={ticket.id} className="hover:bg-slate-50/70">
                            <td className="py-3 px-4 font-mono text-xs font-medium text-slate-900 tabular-nums">
                              {ticket.ticketCode}
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-medium text-slate-900">{ticket.guestName}</div>
                              <div className="text-xs text-slate-500">{ticket.guestEmail}</div>
                            </td>
                            <td className="py-3 px-4 text-slate-700">{ticket.category}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                              {formatMoney(ticket.price, ticket.currency)}
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`text-xs font-medium capitalize ${
                                  ticket.paymentStatus === 'paid'
                                    ? 'text-emerald-700'
                                    : ticket.paymentStatus === 'pending'
                                      ? 'text-amber-700'
                                      : 'text-slate-500'
                                }`}
                              >
                                {ticket.paymentStatus}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-xs">
                              {ticket.checkedIn ? (
                                <span className="font-medium text-emerald-700">Checked In</span>
                              ) : (
                                <span className="text-slate-500">Not Scanned</span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right">
                              {ticket.paymentStatus === 'pending' ? (
                                <button
                                  type="button"
                                  onClick={() => setReconcilingTicket(ticket)}
                                  className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
                                >
                                  Reconcile Payment
                                </button>
                              ) : !ticket.checkedIn && ticket.paymentStatus === 'paid' ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setScanCode(ticket.ticketCode);
                                    setActiveTab('checkin');
                                  }}
                                  className="text-xs font-medium text-slate-700 hover:underline whitespace-nowrap"
                                >
                                  Send to Check-In
                                </button>
                              ) : (
                                <span className="text-xs text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Atomic Door Check-In Tab */}
          {activeTab === 'checkin' && (
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <form
                onSubmit={handleDoorCheckIn}
                className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <QrCode className="w-4 h-4 text-blue-700" aria-hidden="true" />
                  Atomic Ticket Check-In
                </div>
                <p className="text-sm text-slate-600">
                  Enter or scan a guest ticket code. Firestore transactions enforce single-use check-in so two scanners cannot admit the same ticket twice.
                </p>

                <div>
                  <label htmlFor="scan-code" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Ticket Code
                  </label>
                  <input
                    id="scan-code"
                    type="text"
                    required
                    value={scanCode}
                    onChange={(e) => setScanCode(e.target.value.toUpperCase())}
                    placeholder="KCM-A1B2C3D4"
                    className="w-full px-3.5 py-2.5 font-mono text-sm uppercase border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                </div>

                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-lg bg-blue-700 text-white text-sm font-medium hover:bg-blue-800 transition-colors"
                >
                  Verify &amp; Check In
                </button>
              </form>

              <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6">
                <h2 className="font-display text-lg font-semibold text-slate-900">Verification Result</h2>
                {scanResult ? (
                  <div
                    className={`mt-4 p-4 rounded-lg border text-sm ${
                      scanResult.ok
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-red-50 border-red-200 text-red-900'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold">
                      {scanResult.ok && <CheckCircle2 className="w-4 h-4" aria-hidden="true" />}
                      {scanResult.ok ? 'Admitted' : 'Check-In Blocked'}
                    </div>
                    <p className="mt-1">{scanResult.message}</p>
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-slate-500">
                    Scan or enter a ticket code on the left to verify payment status and record atomic entry.
                  </p>
                )}
              </div>
            </section>
          )}

          {/* Events & Tiers Tab */}
          {activeTab === 'events' && (
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  Manage Current Event: {currentEvent?.name}
                </h2>
                {currentEvent && (
                  <>
                    <div className="grid grid-cols-3 gap-3 text-sm">
                      <div>
                        <label htmlFor="ev-status" className="block text-xs font-medium text-slate-600 mb-1">
                          Status
                        </label>
                        <select
                          id="ev-status"
                          value={currentEvent.status}
                          onChange={(e) =>
                            void handleQuickEventUpdate(
                              e.target.value as EventStatus,
                              currentEvent.currency,
                              currentEvent.capacity,
                            )
                          }
                          className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="draft">draft</option>
                          <option value="published">published</option>
                          <option value="closed">closed</option>
                          <option value="cancelled">cancelled</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="ev-currency" className="block text-xs font-medium text-slate-600 mb-1">
                          Currency
                        </label>
                        <select
                          id="ev-currency"
                          value={currentEvent.currency}
                          onChange={(e) =>
                            void handleQuickEventUpdate(
                              currentEvent.status,
                              e.target.value,
                              currentEvent.capacity,
                            )
                          }
                          className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white font-mono"
                        >
                          {SUPPORTED_CURRENCIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="ev-capacity" className="block text-xs font-medium text-slate-600 mb-1">
                          Capacity
                        </label>
                        <input
                          id="ev-capacity"
                          type="number"
                          min={1}
                          defaultValue={currentEvent.capacity}
                          onBlur={(e) => {
                            const val = Number(e.target.value);
                            if (val > 0 && val !== currentEvent.capacity) {
                              void handleQuickEventUpdate(currentEvent.status, currentEvent.currency, val);
                            }
                          }}
                          className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-mono tabular-nums"
                        />
                      </div>
                    </div>

                    <div className="pt-4 border-t border-slate-200">
                      <h3 className="text-xs font-medium text-slate-500 mb-3">Active Ticket Tiers</h3>
                      <div className="space-y-2">
                        {(ticketTypesByEvent[currentEvent.id] ?? []).map((tier) => (
                          <div
                            key={tier.id}
                            className="flex items-center justify-between py-2 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm"
                          >
                            <span className="font-medium text-slate-900">{tier.name}</span>
                            <span className="font-mono font-semibold text-slate-800 tabular-nums">
                              {formatMoney(tier.price, currentEvent.currency)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </div>

              <form
                onSubmit={handleCreateEvent}
                className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
              >
                <div className="flex items-center gap-2 font-display text-lg font-semibold text-slate-900">
                  <Plus className="w-4 h-4 text-blue-700" aria-hidden="true" />
                  Create Another Event
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="new-ev-name" className="block text-xs font-medium text-slate-600 mb-1">
                      Event Name
                    </label>
                    <input
                      id="new-ev-name"
                      type="text"
                      required
                      value={newEventName}
                      onChange={(e) => setNewEventName(e.target.value)}
                      placeholder="KCM Winter Retreat"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label htmlFor="new-ev-slug" className="block text-xs font-medium text-slate-600 mb-1">
                      URL Slug
                    </label>
                    <input
                      id="new-ev-slug"
                      type="text"
                      required
                      value={newEventSlug}
                      onChange={(e) => setNewEventSlug(e.target.value)}
                      placeholder="kcm-winter-2027"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="new-ev-loc" className="block text-xs font-medium text-slate-600 mb-1">
                      Location
                    </label>
                    <input
                      id="new-ev-loc"
                      type="text"
                      required
                      value={newEventLocation}
                      onChange={(e) => setNewEventLocation(e.target.value)}
                      placeholder="Accra Conference Hall"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label htmlFor="new-ev-tz" className="block text-xs font-medium text-slate-600 mb-1">
                      Timezone
                    </label>
                    <input
                      id="new-ev-tz"
                      type="text"
                      required
                      value={newEventTimezone}
                      onChange={(e) => setNewEventTimezone(e.target.value)}
                      placeholder="Africa/Accra"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="new-ev-cap" className="block text-xs font-medium text-slate-600 mb-1">
                      Capacity
                    </label>
                    <input
                      id="new-ev-cap"
                      type="number"
                      min={1}
                      value={newEventCapacity}
                      onChange={(e) => setNewEventCapacity(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="new-ev-cur" className="block text-xs font-medium text-slate-600 mb-1">
                      Currency
                    </label>
                    <select
                      id="new-ev-cur"
                      value={newEventCurrency}
                      onChange={(e) => setNewEventCurrency(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono"
                    >
                      {SUPPORTED_CURRENCIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="new-ev-prefix" className="block text-xs font-medium text-slate-600 mb-1">
                      Code Prefix
                    </label>
                    <input
                      id="new-ev-prefix"
                      type="text"
                      maxLength={8}
                      value={newEventPrefix}
                      onChange={(e) => setNewEventPrefix(e.target.value.toUpperCase())}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono uppercase"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                  <div>
                    <label htmlFor="tier1-name" className="block text-xs font-medium text-slate-600 mb-1">
                      Tier 1 Name &amp; Price
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="tier1-name"
                        type="text"
                        value={tierOneName}
                        onChange={(e) => setTierOneName(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg"
                      />
                      <input
                        type="number"
                        aria-label="Tier 1 Price"
                        min={0}
                        value={tierOnePrice}
                        onChange={(e) => setTierOnePrice(e.target.value)}
                        className="w-24 px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg font-mono"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="tier2-name" className="block text-xs font-medium text-slate-600 mb-1">
                      Tier 2 Name &amp; Price
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="tier2-name"
                        type="text"
                        value={tierTwoName}
                        onChange={(e) => setTierTwoName(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg"
                      />
                      <input
                        type="number"
                        aria-label="Tier 2 Price"
                        min={0}
                        value={tierTwoPrice}
                        onChange={(e) => setTierTwoPrice(e.target.value)}
                        className="w-24 px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg font-mono"
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-blue-700 text-white text-sm font-medium hover:bg-blue-800 transition-colors"
                >
                  Publish New Event
                </button>
              </form>
            </section>
          )}

          {/* Audit Trail Tab */}
          {activeTab === 'audit' && (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              {auditLogs.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-600">
                  No administrative audit entries recorded yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                        <th className="py-3 px-4">Timestamp</th>
                        <th className="py-3 px-4">Action</th>
                        <th className="py-3 px-4">Actor</th>
                        <th className="py-3 px-4">Summary</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {auditLogs.map((log) => (
                        <tr key={log.id}>
                          <td className="py-3 px-4 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                            {log.createdAt ? new Date(log.createdAt).toLocaleString() : 'Just now'}
                          </td>
                          <td className="py-3 px-4 font-mono text-xs font-medium text-slate-800">
                            {log.action}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600">{log.actorEmail}</td>
                          <td className="py-3 px-4 text-slate-800">{log.summary}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* Team Access Tab */}
          {activeTab === 'team' && (
            <section className="bg-white border border-slate-200 rounded-xl p-6 max-w-xl space-y-4">
              <div className="flex items-center gap-2 font-display text-lg font-semibold text-slate-900">
                <UserPlus className="w-4 h-4 text-blue-700" aria-hidden="true" />
                Grant Scoped Organizer Access
              </div>
              <p className="text-sm text-slate-600">
                Permissions are strictly scoped to organizer <span className="font-mono">{currentEvent?.organizerId}</span>.
              </p>
              <form onSubmit={handleAddMember} className="space-y-4">
                <div>
                  <label htmlFor="member-uid" className="block text-xs font-medium text-slate-600 mb-1">
                    Verified User UID
                  </label>
                  <input
                    id="member-uid"
                    type="text"
                    required
                    value={memberUid}
                    onChange={(e) => setMemberUid(e.target.value)}
                    placeholder="Firebase Auth UID"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="member-email" className="block text-xs font-medium text-slate-600 mb-1">
                    Email Address
                  </label>
                  <input
                    id="member-email"
                    type="email"
                    required
                    value={memberEmail}
                    onChange={(e) => setMemberEmail(e.target.value)}
                    placeholder="staff@kcm-events.org"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="member-role" className="block text-xs font-medium text-slate-600 mb-1">
                    Role
                  </label>
                  <select
                    id="member-role"
                    value={memberRole}
                    onChange={(e) => setMemberRole(e.target.value as OrganizerRole)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="staff">staff (Ticket Read &amp; Door Check-In)</option>
                    <option value="admin">admin (Events, Tiers &amp; Payment Reconciliation)</option>
                    <option value="owner">owner (Full Organizer &amp; Team Control)</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-blue-700 text-white text-sm font-medium hover:bg-blue-800"
                >
                  Add Organizer Member
                </button>
              </form>
            </section>
          )}
        </>
      )}
    </main>
  );
};
