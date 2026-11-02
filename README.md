# Virtue — Notification Service

Virtue's ninth service. Owns every message Virtue sends to a person outside the
application: what messages exist, what they say, and getting them delivered.

**Specification**: `specs/005-notification-service/` in the Virtue SaaS repository.

---

## Three absences that are the design

A change that reintroduces any of these is wrong, and the build will usually say so.

| Absent | Why |
|---|---|
| **No database, cache or persistent volume** | Nothing it handles is written to disk (FR-029, SC-005). This is what turns "never retain a password-reset capability" from a rule someone must remember into a property of the deployment |
| **No business API** | It subscribes to a broker queue. The only port is management `8184` — health and metrics (FR-020, FR-051) |
| **No job queue, scheduler or Redis** | The broker is the queue. A job library would retain payloads, which is the one thing forbidden (research R-101) |

`eslint.config.js` fails the build if anything under `src/` imports a database,
cache or job-queue library — the guarantee is enforced, not just documented.

## How it works

```
Auth outbox → RabbitMQ ─────► consume ──► render from a template file
             (expiry =         │
              capability's)    ├─► send via the delivery provider
                               ├─► publish a delivered/abandoned notice
                               └─► acknowledge  ← only after settling
```

Acknowledgement happens **after** the attempt, so a crash in between means the
broker redelivers. That is expected rather than exceptional, and is why the
message's `eventId` is passed as the provider's idempotency key — it is what
stops a redelivery becoming two password emails.

## Message types

Three. Content lives in `src/templates/*.html`, versioned in git and reviewed
in a pull request before it reaches anyone.

| Type | Carries a capability | Required variables |
|---|---|---|
| `ACTIVATION` | yes | `gymName`, `gymSlug`, `staffDisplayName` |
| `PASSWORD_RECOVERY` | yes | `gymName`, `gymSlug` |
| `PASSWORD_CHANGED` | no | `gymName`, `changedAt` |

`gymSlug` is required by the capability-bearing types because the link must
carry the gym's short code — following it lands on that gym's sign-in page and
the recipient never types a code.

`actionUrl` and `expiresAt` are **derived by this service**, never supplied. A
publisher able to set the link target could point every Virtue email anywhere.

### Changing an email's wording

Edit the file, open a pull request, ship this service. **No other service
changes and none needs releasing** — that is most of what the separate service
buys over an integration inside Auth.

## Running locally

```bash
pnpm install
cp .env.example .env          # a blank PROVIDER_API_KEY sends no mail - every message is acknowledged unsent
docker compose up -d rabbitmq
pnpm start:dev
```

No migrations, no schema to create. If you find yourself needing either,
something has been added that should not exist.

```bash
pnpm test          # retention suite runs first, by design
pnpm lint
pnpm typecheck
```

## Operational bounds

All configuration, all stated, none load-bearing in the design. Defaults in
`.env.example`:

| Bound | Default | Requirement |
|---|---|---|
| Delivery attempts | 4 | FR-025 |
| Retry delays | 1m, 5m, 15m, with jitter | FR-025 |
| Circuit-breaker threshold | 5 consecutive transient failures | FR-028a |
| Circuit-breaker reset | 60s | FR-028a |
| Absolute ceiling | the capability's own expiry | FR-026, FR-035 |

Jitter matters more than it looks: without it, every queued message retries at
the same instant and thunder-herds a recovering provider.

The circuit breaker counts **transient** failures only. A rejected address is
the provider working correctly, and counting it would open the breaker over a
typo in somebody's email.

## Code layout

A NestJS project (Constitution X, *Framework conventions*): one `AppModule` over feature modules,
Nest DI and lifecycle hooks, `@nestjs/config`, `@nestjs/terminus`.

```text
src/
  main.ts            management port 8184 only
  app.module.ts      AppModule.forRoot(env): configuration validated from env, never written back
  config/            AppConfig - every bound validated at start, named but never echoed
  broker/            BrokerModule - connection, topology; connects at bootstrap, never throws
  consumer/          ConsumerModule - subscribe, validate, deliver, notice, acknowledge
  provider/          ProviderModule - the delivery-provider port, the Resend adapter, the breaker
  notices/           NoticesModule - delivered | abandoned
  templates/         the three message types and their content
  health/            HealthModule - Terminus /health, /metrics
  observability/     logging, metrics
```

Tests boot `AppModule` through `@nestjs/testing` and replace `DELIVERY_PROVIDER` with a stub, so
`pnpm test` needs no provider key.

## Observability

Metrics on `:8184/metrics`, health on `:8184/health` (`{"status":"ok", …}`, Terminus's result).

Health reports **up with the broker and the provider unreachable** — reporting
unhealthy for a dependency outage would make an orchestrator stop routing to a
service that is working, while the broker holds the backlog safely.

**No metric carries a tenant label.** Hundreds of gyms would make it
high-cardinality, and FR-050 forbids it. Per-tenant and per-message questions
are answered in the delivery provider's console, located by the tenant
identifier attached to the provider's metadata.

Alerting matters more here than in most services: by design the requester is
told nothing about whether their email was sent, so an alert is the only way a
broken delivery path becomes visible.

## Security

See [SECURITY.md](./SECURITY.md). The short version: a capability is readable
in the broker while queued, which is a recorded trade bounded by the message
expiry, and the deployment owes this service broker access control and
encryption at rest.
