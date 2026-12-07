import React, { useState } from 'react';
import { ArrowRight, Calendar, CheckCircle2, CreditCard, MapPin, Music, Printer, Ticket, Utensils, Wine } from 'lucide-react';
import {
  DEFAULT_KCM_EVENT,
  DEFAULT_KCM_TICKET_TYPES,
  EventRecord,
  formatEventDateRange,
  formatMoney,
  RegistrationConfirmation,
  TicketTypeRecord,
  validateCategorySelection,
  validateGuestEmail,
  validateGuestName,
} from '../lib/ticketing';
import { registerTicketInFirestore } from '../lib/firestoreStore';

interface PublicPortalProps {
  events: EventRecord[];
  ticketTypesByEvent: Record<string, TicketTypeRecord[]>;
  isLoadingCatalog: boolean;
  isPreviewCatalog: boolean;
  onOpenAdmin: () => void;
}

const FLYER_IMAGE_URL = '/assets/aistudio/WhatsApp_Image_2026-12-07_at_12.12.13_PM_02e65892.jpeg';

export const PublicPortal: React.FC<PublicPortalProps> = ({
  events,
  ticketTypesByEvent,
  isLoadingCatalog,
  isPreviewCatalog,
  onOpenAdmin,
}) => {
  const activeEvents = events.length > 0 ? events : [DEFAULT_KCM_EVENT];
  const [selectedEventId, setSelectedEventId] = useState<string>(activeEvents[0].id);
  const currentEvent = activeEvents.find((e) => e.id === selectedEventId) ?? activeEvents[0];
  const currentTiers =
    (ticketTypesByEvent[currentEvent.id] && ticketTypesByEvent[currentEvent.id].length > 0
      ? ticketTypesByEvent[currentEvent.id]
      : DEFAULT_KCM_TICKET_TYPES
    ).filter((t) => t.active);

  const [selectedCategory, setSelectedCategory] = useState<string>(currentTiers[0]?.name ?? 'Girls');
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<RegistrationConfirmation | null>(null);
  const [checkoutNotice, setCheckoutNotice] = useState<string | null>(null);
  const [flyerImgFailed, setFlyerImgFailed] = useState(false);
  const [deskImgFailed, setDeskImgFailed] = useState(false);

  const selectedTier = currentTiers.find((t) => t.name === selectedCategory) ?? currentTiers[0];

  const handleEventChange = (eventId: string) => {
    setSelectedEventId(eventId);
    const nextTiers = (ticketTypesByEvent[eventId] ?? DEFAULT_KCM_TICKET_TYPES).filter((t) => t.active);
    setSelectedCategory(nextTiers[0]?.name ?? '');
    setFormError(null);
    setConfirmation(null);
    setCheckoutNotice(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setCheckoutNotice(null);

    const nameCheck = validateGuestName(guestName);
    if (!nameCheck.valid) {
      setFormError(nameCheck.error || 'Please enter a valid name.');
      return;
    }

    const emailCheck = validateGuestEmail(guestEmail);
    if (!emailCheck.valid) {
      setFormError(emailCheck.error || 'Please enter a valid email address.');
      return;
    }

    const categoryCheck = validateCategorySelection(selectedCategory, currentTiers);
    if (!categoryCheck.valid || !categoryCheck.ticketType) {
      setFormError(categoryCheck.error || 'Please select an available ticket tier.');
      return;
    }

    if (isPreviewCatalog) {
      setFormError(
        'This event is currently in preview. An organizer must sign in once in the Organizer Portal to publish the live event catalog before tickets can be issued.',
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const issued = await registerTicketInFirestore({
        event: currentEvent,
        ticketType: categoryCheck.ticketType,
        guestName: nameCheck.normalized,
        guestEmail: emailCheck.normalized,
      });

      void fetch('/api/notifications/ticket-confirmation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticketCode: issued.ticketCode,
          guestEmail: issued.guestEmail,
          eventName: issued.eventName,
        }),
      }).catch(() => undefined);

      setConfirmation(issued);
      setGuestName('');
      setGuestEmail('');
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to complete registration right now. Please try again.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleProceedToPayment = async () => {
    if (!confirmation) return;
    setCheckoutNotice(null);
    try {
      const res = await fetch('/api/payments/create-checkout-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticketCode: confirmation.ticketCode,
          eventSlug: currentEvent.slug,
          amount: confirmation.price,
          currency: confirmation.currency,
        }),
      });
      const data = (await res.json()) as { message?: string; checkoutUrl?: string };
      if (data.checkoutUrl) {
        setCheckoutNotice(`Checkout session ready: ${data.checkoutUrl}`);
      } else {
        setCheckoutNotice(
          data.message ||
            'Ticket remains pending until confirmed by a trusted server-side payment provider webhook.',
        );
      }
    } catch {
      setCheckoutNotice('Payment checkout service is unreachable. Your reservation code remains saved as pending.');
    }
  };

  const getTierColors = (tierName: string, isSelected: boolean) => {
    const isGirls = tierName.toLowerCase().includes('girl');
    if (isGirls) {
      return isSelected
        ? 'bg-fuchsia-50/90 border-fuchsia-600 ring-1 ring-fuchsia-600'
        : 'bg-white border-fuchsia-200 hover:border-fuchsia-400';
    }
    return isSelected
      ? 'bg-blue-50/90 border-blue-600 ring-1 ring-blue-600'
      : 'bg-white border-blue-200 hover:border-blue-400';
  };

  return (
    <main id="top" className="max-w-6xl mx-auto px-6 py-10 space-y-16">
      {/* Electric Royal-Violet & Magenta Spotlight Hero Split */}
      <section
        aria-labelledby="hero-heading"
        className="rounded-2xl bg-gradient-to-br from-[#1B073F] via-[#340D73] to-[#0E2469] text-white p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch border border-fuchsia-500/30"
      >
        <div className="lg:col-span-7 flex flex-col justify-between py-2">
          <div>
            <p className="text-xs font-semibold tracking-wider text-amber-300">
              2026 Finale · 18+ Only · CAT
            </p>
            <h1
              id="hero-heading"
              className="mt-3 font-display font-bold tracking-tight text-white leading-[1.06]"
              style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)', textWrap: 'balance' }}
            >
              {currentEvent.name}
            </h1>

            {/* Clean unboxed metadata without orphan dots */}
            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-purple-100">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-fuchsia-300 shrink-0" aria-hidden="true" />
                <span>{formatEventDateRange(currentEvent.startsAt, currentEvent.endsAt, currentEvent.timezone)}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-sky-300 shrink-0" aria-hidden="true" />
                <span>{currentEvent.location}</span>
              </span>
              <span className="tabular-nums font-medium text-amber-200">
                Capacity {currentEvent.capacity}
              </span>
            </div>

            <p className="mt-5 text-base text-purple-100/90 leading-relaxed max-w-xl">
              {currentEvent.description}
            </p>

            {/* Flyer Highlight Strip */}
            <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-purple-100">
              <div className="flex items-center gap-2 rounded-lg bg-white/10 border border-white/15 px-3 py-2.5">
                <Music className="w-4 h-4 text-fuchsia-300 shrink-0" aria-hidden="true" />
                <span>Fun vibes &amp; chill music</span>
              </div>
              <div className="flex items-center gap-2 rounded-lg bg-white/10 border border-white/15 px-3 py-2.5">
                <Utensils className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
                <span>Nice food by Chef</span>
              </div>
              <div className="flex items-center gap-2 rounded-lg bg-white/10 border border-white/15 px-3 py-2.5">
                <Wine className="w-4 h-4 text-sky-300 shrink-0" aria-hidden="true" />
                <span>Drinks &amp; Booze</span>
              </div>
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-white/15 flex flex-wrap items-center justify-between gap-4">
            {activeEvents.length > 1 ? (
              <div className="flex items-center gap-3">
                <label htmlFor="event-picker" className="text-xs font-medium text-purple-200">
                  Switch Event
                </label>
                <select
                  id="event-picker"
                  value={currentEvent.id}
                  onChange={(e) => handleEventChange(e.target.value)}
                  className="px-3 py-1.5 text-sm bg-white/10 border border-white/25 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-amber-300"
                >
                  {activeEvents.map((ev) => (
                    <option key={ev.id} value={ev.id} className="text-slate-900">
                      {ev.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="text-sm text-purple-100">
                Currency:{' '}
                <span className="font-mono font-semibold text-amber-300">{currentEvent.currency}</span>
                <span aria-hidden="true"> · </span>
                <span className="text-fuchsia-200">+ZMW 50 at gate</span>
              </div>
            )}

            <a
              href="#register"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-amber-400 text-[#1B073F] text-sm font-bold hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0"
            >
              Reserve Your Pass
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </a>
          </div>
        </div>

        <div className="lg:col-span-5 relative rounded-xl overflow-hidden border border-fuchsia-400/40 bg-[#12052C] min-h-[320px] flex items-center justify-center">
          {!flyerImgFailed ? (
            <img
              src={FLYER_IMAGE_URL}
              alt="K.C.M One Last Dance 2026 Finale official event flyer"
              referrerPolicy="no-referrer"
              onError={() => setFlyerImgFailed(true)}
              className="w-full h-full lg:h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center">
              <Ticket className="w-10 h-10 text-fuchsia-400 mb-3" aria-hidden="true" />
              <p className="font-display font-semibold text-white">{currentEvent.name}</p>
              <p className="text-sm text-purple-200 mt-1">{currentEvent.location}</p>
            </div>
          )}
        </div>
      </section>

      {/* Registration Workspace */}
      <section id="register" aria-labelledby="register-heading" className="scroll-mt-24">
        <div className="flex flex-wrap items-baseline justify-between gap-4 mb-6">
          <div>
            <h2 id="register-heading" className="font-display text-2xl font-bold text-[#240B4C] tracking-tight">
              Select Ticket Pass &amp; Register
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Advance pricing in {currentEvent.currency}. Payments made at the gate incur an additional ZMW 50.
            </p>
          </div>
          {isPreviewCatalog && !isLoadingCatalog && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="text-sm font-semibold text-fuchsia-700 hover:underline whitespace-nowrap"
            >
              Organizer: Publish Live Catalog →
            </button>
          )}
        </div>

        {isLoadingCatalog ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-7 h-56 bg-white border border-purple-200 rounded-xl animate-pulse" />
            <div className="lg:col-span-5 h-56 bg-white border border-purple-200 rounded-xl animate-pulse" />
          </div>
        ) : confirmation ? (
          <div
            data-testid="ticket-confirmation-card"
            className="bg-white border border-purple-200 rounded-xl p-8 max-w-2xl"
          >
            <div className="flex items-start justify-between gap-4 pb-6 border-b border-purple-100">
              <div>
                <div className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700">
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  Reservation Recorded
                </div>
                <h3 className="mt-1 font-display text-2xl font-bold text-[#240B4C]">
                  {confirmation.eventName}
                </h3>
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-500">Ticket Code</div>
                <div
                  data-testid="issued-ticket-code"
                  className="font-mono text-lg font-semibold text-[#240B4C] tabular-nums"
                >
                  {confirmation.ticketCode}
                </div>
              </div>
            </div>

            <dl className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-6 text-sm">
              <div>
                <dt className="text-slate-500">Guest</dt>
                <dd className="mt-1 font-medium text-slate-900">{confirmation.guestName}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Category</dt>
                <dd className="mt-1 font-medium text-slate-900">{confirmation.category}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Amount Due</dt>
                <dd className="mt-1 font-mono font-semibold text-fuchsia-700 tabular-nums">
                  {formatMoney(confirmation.price, confirmation.currency)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Payment Status</dt>
                <dd className="mt-1 font-medium text-amber-700">Pending Confirmation</dd>
              </div>
            </dl>

            {checkoutNotice && (
              <div className="mt-6 p-4 rounded-lg bg-purple-50 border border-purple-200 text-sm text-slate-700">
                {checkoutNotice}
              </div>
            )}

            <div className="mt-8 pt-6 border-t border-purple-100 flex flex-wrap items-center gap-3 no-print">
              <button
                type="button"
                onClick={handleProceedToPayment}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-fuchsia-600 text-white text-sm font-semibold hover:bg-fuchsia-700 transition-colors"
              >
                <CreditCard className="w-4 h-4" aria-hidden="true" />
                Proceed to Payment
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-purple-200 bg-white text-slate-700 text-sm font-medium hover:bg-purple-50 transition-colors"
              >
                <Printer className="w-4 h-4" aria-hidden="true" />
                Print Pass
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmation(null);
                  setCheckoutNotice(null);
                }}
                className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-[#240B4C]"
              >
                Register Another Guest
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Vibrant Flyer-Matched Tier Selection */}
            <div className="lg:col-span-7 space-y-4">
              {currentTiers.map((tier) => {
                const isSelected = selectedTier?.id === tier.id;
                const isGirls = tier.name.toLowerCase().includes('girl');
                return (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => {
                      setSelectedCategory(tier.name);
                      setFormError(null);
                    }}
                    aria-pressed={isSelected}
                    className={`w-full text-left p-6 rounded-xl border-2 transition-colors flex items-center justify-between gap-6 ${getTierColors(
                      tier.name,
                      isSelected,
                    )}`}
                  >
                    <div>
                      <div className="flex items-center gap-3">
                        <span className="font-display text-lg font-bold text-[#240B4C]">
                          {tier.name} Pass
                        </span>
                        <span
                          className={`text-xs font-semibold ${
                            isSelected
                              ? isGirls
                                ? 'text-fuchsia-700'
                                : 'text-blue-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {isSelected ? 'Selected' : 'Available'}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-slate-600">{tier.description}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className={`font-mono text-xl font-bold tabular-nums ${
                          isGirls ? 'text-fuchsia-700' : 'text-blue-700'
                        }`}
                      >
                        {formatMoney(tier.price, currentEvent.currency)}
                      </div>
                      <div className="text-xs text-slate-500">K{tier.price} Advance</div>
                    </div>
                  </button>
                );
              })}

              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-950">
                <span className="font-semibold">Gate Policy:</span> 18+ only (no under 18). An additional{' '}
                <span className="font-mono font-semibold">ZMW 50 (K50)</span> will be charged for payments made at the gate.
              </div>
            </div>

            {/* Guest Registration Form */}
            <form
              onSubmit={handleSubmit}
              noValidate
              className="lg:col-span-5 bg-white border border-purple-200 rounded-xl p-6 space-y-5"
            >
              <div className="pb-4 border-b border-purple-100 flex items-baseline justify-between">
                <h3 className="font-display text-lg font-bold text-[#240B4C]">Guest Details</h3>
                {selectedTier && (
                  <span className="font-mono text-sm font-semibold text-fuchsia-700 tabular-nums">
                    {selectedTier.name} · {formatMoney(selectedTier.price, currentEvent.currency)}
                  </span>
                )}
              </div>

              <div>
                <label htmlFor="guest-name" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Full Name
                </label>
                <input
                  id="guest-name"
                  name="guestName"
                  type="text"
                  required
                  maxLength={80}
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Chanda Mwansa"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-purple-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-fuchsia-600 focus:border-fuchsia-600"
                />
              </div>

              <div>
                <label htmlFor="guest-email" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Email Address
                </label>
                <input
                  id="guest-email"
                  name="guestEmail"
                  type="email"
                  required
                  maxLength={120}
                  value={guestEmail}
                  onChange={(e) => setGuestEmail(e.target.value)}
                  placeholder="chanda.mwansa@example.com"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-purple-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-fuchsia-600 focus:border-fuchsia-600"
                />
              </div>

              {formError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
                >
                  {formError}
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-2.5 px-4 rounded-lg bg-gradient-to-r from-fuchsia-600 to-violet-700 text-white text-sm font-semibold hover:from-fuchsia-700 hover:to-violet-800 disabled:opacity-60 transition-colors"
              >
                {isSubmitting ? 'Reserving Ticket...' : 'Reserve Ticket'}
              </button>

              <p className="text-xs text-slate-500 leading-relaxed">
                Receive your unique ticket code immediately. Entry unlocks once payment is confirmed by the payment provider.
              </p>
            </form>
          </div>
        )}
      </section>

      {/* Arrival & Check-In Process */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch pt-4 border-t border-purple-200/70">
        <div className="lg:col-span-5 rounded-xl overflow-hidden border border-purple-200 bg-purple-50 min-h-[240px]">
          {!deskImgFailed ? (
            <img
              src="/src/assets/images/kcm_checkin_desk_1796608443328.jpg"
              alt="KCM event registration and check-in welcome desk"
              referrerPolicy="no-referrer"
              onError={() => setDeskImgFailed(true)}
              className="w-full h-full lg:h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center p-8 text-sm text-slate-600">
              Cool Side Lodge Welcome &amp; Check-In Desk
            </div>
          )}
        </div>

        <div className="lg:col-span-7 bg-white border border-purple-200 rounded-xl p-8 flex flex-col justify-center">
          <h2 className="font-display text-2xl font-bold text-[#240B4C] tracking-tight">
            How Check-In Works at Cool Side Lodge
          </h2>
          <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-6">
            <div>
              <div className="font-mono text-xs font-bold text-fuchsia-600">01</div>
              <h3 className="mt-1 font-display font-semibold text-[#240B4C]">Reserve Pass</h3>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                Lock in Girls (ZMW 150) or Boys (ZMW 200) advance pricing online.
              </p>
            </div>
            <div>
              <div className="font-mono text-xs font-bold text-blue-600">02</div>
              <h3 className="mt-1 font-display font-semibold text-[#240B4C]">Settle Payment</h3>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                Paid status is confirmed through the server-side payment provider before doors open at 14:00 CAT.
              </p>
            </div>
            <div>
              <div className="font-mono text-xs font-bold text-amber-600">03</div>
              <h3 className="mt-1 font-display font-semibold text-[#240B4C]">Single-Scan Entry</h3>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                Door staff verify your ticket code atomically so passes cannot be reused.
              </p>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
};
