# Security notes

## A capability is readable in the broker while queued

This service consumes delivery requests from RabbitMQ. A request for
`ACTIVATION` or `PASSWORD_RECOVERY` carries a **capability** - a one-time
secret that lets its holder set a staff member's password. So does one for
`REGISTRATION_CONFIRMATION` or `REGISTRATION_ALREADY_CLIENT` (017), which lets
its holder finish a client's registration.

While that message sits in the queue, **its body is readable by anyone with
broker access**, including through the RabbitMQ management interface.

This is a deliberate, recorded trade (001 FR-175a, 005 plan Risks). The earlier
design held requests in this service's own database and avoided it - but lost
every pending request whenever the service was unavailable, so a person had to
ask for recovery again. The broker was chosen to close that gap.

**What bounds it:**

- Every message is published with a broker expiry no later than the
  capability's own (001 FR-175a). An unconsumed request cannot outlive the
  secret it carries.
- The consumer re-checks the expiry on receipt, because a classic queue applies
  a per-message expiry only at the head of the queue (FR-026). That check is
  the guarantee; the broker expiry is the backstop.
- The queue has **no long-retention dead-letter path**. An expired reset
  message has no diagnostic value, and retaining one is the single thing this
  design forbids (FR-030).

**What the deployment must therefore provide**, and which this service cannot
provide for itself:

- Broker access control treated as a security boundary, not an operations
  convenience
- Encryption at rest on the broker
- Management-interface access restricted and audited

These belong to Constitution open decision 12 (deployment). They are recorded
here so the obligation does not lapse between the specification and the
runbook.

## This service stores nothing

No database, no cache, no persistent volume (FR-029, SC-005). The address,
variables, capability and rendered body exist only in memory, for one delivery
attempt.

That is enforced three ways rather than by discipline:

1. There is no datastore in `compose.yaml` or the deployment.
2. `eslint.config.js` fails the build if any file under `src/` imports a
   database, cache or job-queue library.
3. `tests/retention/retention.spec.ts` exercises all four settle paths -
   success, permanent failure, expiry abandonment, malformed - and fails if a
   capability or address appears in any log, trace, metric, published notice,
   or anywhere on disk.

If a datastore is ever added here, FR-038's full tenant-isolation duty returns
with it, and the retention invariant goes back to being a rule someone must
remember. Weigh both before doing it.

## Reporting

Security issues: contact the Virtue maintainers privately rather than opening
an issue.
