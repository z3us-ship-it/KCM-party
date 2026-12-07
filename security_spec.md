# Security Specification & Payload-First Verification (KCM Ticketing)

## 1. Core Data Invariants
1. **Price & Status Integrity**: Public ticket creation (`create` on `/tickets/{ticketId}`) MUST enforce `paymentStatus == 'pending'`, `checkedIn == false`, `price == get(/events/{eventId}/ticketTypes/{ticketTypeId}).data.price`, `currency == get(/events/{eventId}).data.currency`, `category == ticketType.name`, and `createdAt == request.time`. Unauthenticated users can NEVER set `paymentStatus = 'paid'` or tamper with prices.
2. **PII Isolation**: Guest names and emails on `/tickets/{ticketId}` are NEVER readable (`get` or `list`) by anonymous users or non-organizer users. Only verified organizer members for that ticket's `organizerId` (or the bootstrapped owner) may read `/tickets/{ticketId}`.
3. **Scoped Organizer RBAC**: Organizer membership is stored in `/organizerMembers/{organizerId}_{uid}` and verified with `request.auth.token.email_verified == true`. Staff of Organizer A cannot read or mutate tickets/events belonging to Organizer B.
4. **Atomic Single Check-In**: Updating a ticket to `checkedIn: true` requires `existing().checkedIn == false` and `existing().paymentStatus == 'paid'`. Once checked in, subsequent check-in writes are rejected by rules and transactions.
5. **Immutable Audit Trail**: `/auditLogs/{logId}` is append-only (`allow update, delete: if false`) and requires `actorUid == request.auth.uid`.

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Self-Paid Ticket Forgery**: Anonymous `create` on `/tickets/KCM-1234ABCD` with `paymentStatus: 'paid'`.
2. **Price Tampering**: Anonymous `create` on `/tickets/KCM-1234ABCD` with `category: 'Boys'` and `price: 1` (instead of `200`).
3. **Pre-Checked-In Registration**: Anonymous `create` on `/tickets/KCM-1234ABCD` with `checkedIn: true`.
4. **Unpublished Event Registration**: Anonymous `create` on `/tickets/KCM-1234ABCD` referencing a `draft` or `closed` event.
5. **Shadow Field Injection**: Anonymous `create` on `/tickets/KCM-1234ABCD` adding unexpected key `isVip: true`.
6. **Public Ticket PII Scrape**: Anonymous `get` or `list` on `/tickets`.
7. **Unverified Email Admin Spoof**: Authenticated user with `email_verified: false` attempting `list` on `/tickets` or `update` on `/events/kcm`.
8. **Cross-Tenant Organizer Access**: Authenticated admin of `org_b` attempting `update` or `get` on a ticket belonging to `org_a`.
9. **Double Check-In Bypass**: Admin attempting `update` on an already checked-in ticket (`checkedIn == true`).
10. **Check-In Before Payment**: Admin attempting to set `checkedIn: true` while `paymentStatus == 'pending'`.
11. **Audit Log Tampering**: Any user (even admin) attempting `update` or `delete` on `/auditLogs/{logId}`.
12. **ID Poisoning**: Creating `/tickets/` with a malformed or oversized `ticketId` not matching `^[A-Z0-9]{2,8}-[A-F0-9]{8}$`.
