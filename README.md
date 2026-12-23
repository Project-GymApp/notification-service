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
                               ├─► publish a delivered/abandoned notice, and wait
                               │   for the broker to confirm it
                               └─► acknowledge  ← only after the notice is confirmed
```

Acknowledgement happens **after** the attempt, so a crash in between means the
broker redelivers. That is expected rather than exceptional, and is why the
message's `eventId` is passed as the provider's idempotency key — it is what
stops a redelivery becoming two password emails.

The same mechanism keeps a notice from being lost (FR-047) without a database:
everything is published on a confirm channel, and a notice — or a retry copy —
the broker does not confirm leaves the original requeued instead of
acknowledged. The redelivery is one email by the idempotency key, and publishes
the notice again under the same `eventId`, derived from the request's.

## Message types

Content lives in `src/templates/*.html`, versioned in git and reviewed
in a pull request before it reaches anyone. `src/templates/catalogue.ts` lists every
type; these show the kinds there are.

| Type | Carries a capability | Required variables |
|---|---|---|
| `ACTIVATION` | yes | `gymName`, `gymSlug`, `staffDisplayName` |
| `PASSWORD_RECOVERY` | yes | `gymName`, `gymSlug` |
| `PASSWORD_CHANGED` | no | `gymName`, `changedAt` |
| `REGISTRATION_CONFIRMATION` (017) | yes | `gymName`, `gymSlug`, `firstName` |
| `REGISTRATION_ALREADY_CLIENT` (017) | yes | `gymName`, `gymSlug` |
| `REGISTRATION_CONTACT_GYM` (017) | no | `gymName` |
| `OPERATOR_INVITATION`, `OPERATOR_RECOVERY` | yes | `operatorName` |
| `OPERATOR_PASSWORD_CHANGED` | no | `operatorName` |

`gymSlug` is required by the capability-bearing types because the link must
carry the gym's short code — following it lands on that gym's sign-in page and
the recipient never types a code.

People, not Auth, asks for the three of registering online. Their link carries the capability
after `#`, so no server and no `Referer` sees it.

The operators' messages (015) name no gym and link to Virtue's console
(`CONSOLE_BASE_URL`); every other link goes to `APP_BASE_URL`.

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

## Reasons the code does not show

The code carries no comments (constitution, Principle X). What a change here could break without noticing:

- **The circuit opening does not cancel the consumer from each handler.** Several run at once, and a second cancel on the same tag closes the channel: the tag is claimed before awaiting and consumption is paused in one place.
- **Attempts are counted in an explicit header, not `x-death`,** which stops matching as soon as anything else dead-letters a message.
- **A provider's error message is never kept or published.** It often quotes the address, so the detail comes from the error's name.
- **Template variables are substituted as text only.** There is no way to write raw output, which is why this is not a templating engine. An unknown placeholder stays visible.
- **A delivery payload redacts itself** in JSON and in string interpolation, which does not call `toJSON`.
- **With `PROVIDER_API_KEY` blank every message is reported delivered and none is sent.** It is for local development and says so at startup.
- **Known limits:** the failure-rate window is in memory per instance; a message whose notice the broker refuses is requeued at once, without a delay.

## Operational bounds

All configuration, all stated, none load-bearing in the design. Defaults in
`.env.example`:

| Bound | Variable | Default | Requirement |
|---|---|---|---|
| Delivery attempts | `RETRY_MAX_ATTEMPTS` | 4 — the first, then three retries | FR-025 |
| Retry delays | `RETRY_DELAYS_MS` | 1m, 5m, 15m, each ±20% jitter | FR-025 |
| Retry window | — | about 21 minutes from first attempt to giving up | FR-025 |
| Circuit-breaker threshold | `BREAKER_FAILURE_THRESHOLD` | 5 consecutive transient failures | FR-028a |
| Circuit-breaker reset | `BREAKER_RESET_MS` | 60s, then one probe | FR-028a |
| Sustained-failure condition | `FAILURE_ALERT_THRESHOLD_PERCENT` | 50% of attempts not delivered… | FR-052, SC-015 |
| …over | `FAILURE_ALERT_WINDOW_MS` | the last 5 minutes… | FR-052, SC-015 |
| …once at least | `FAILURE_ALERT_MIN_ATTEMPTS` | 5 attempts are in that window | FR-052, SC-015 |
| Absolute ceiling | — | the capability's own expiry, whatever the above say | FR-026, FR-035 |

There must be exactly one delay per retry (`RETRY_MAX_ATTEMPTS - 1` of them); the
service refuses to start otherwise, because a mismatch makes the stated bound untrue.

**Alert on `notification_delivery_failing`.** It is 1 while the failed share of
attempts over the window is at or above the threshold, or while the circuit
breaker is open — an open breaker makes no attempts, so the rate alone would
clear exactly when delivery is most broken. The requester is told nothing by
design (004 FR-014), so this gauge is the only way a broken path is noticed. It
is computed per instance; alert on its maximum across instances.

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
  messaging/         MessagingModule - connection, topology; connects at bootstrap, never throws
  delivery/          DeliveryModule - subscribe, validate (DTOs through parseAs), deliver, notice, acknowledge
  provider/          ProviderModule - the delivery-provider port (interfaces/ and a token), the Resend adapter, the breaker
  notices/           NoticesModule - delivered | abandoned
  templates/         the three message types and their content
  health/            HealthModule - Terminus /health, /metrics
  observability/     logging, metrics
  common/            parseAs and its validators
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
