# RPC Coordinator

A working prototype of the **Broker** architectural pattern, built for SENG315 & SENG451 Homework III (Group 6).

Live application: https://arsyqwe.github.io/broker-rpc-coordinator/

One-minute demo: [docs/demo.mp4](docs/demo.mp4)

Clients ask for a procedure by service name. The broker finds a healthy instance of that service, translates the call into the protocol the service speaks, and returns the answer. Clients never learn which instance, language or protocol was used.

| Service | Written in | Protocol | Instances | Methods |
| --- | --- | --- | --- | --- |
| `currency` | TypeScript | JSON-RPC 2.0 (text) | 2 | `convert`, `listRates` |
| `pricing` | AssemblyScript, compiled to WebAssembly | Custom binary frames | 2 | `quote`, `installments` |
| `documents` | Python (Pyodide) | XML-RPC | 1 | `receipt`, `analyze`, `slugify` |

Every component runs in its own Web Worker thread and shares no memory with the others. All communication is message passing over `MessageChannel` links, and every link has the broker at one end. The whole system is therefore a static site that GitHub Pages can host.

![Architecture diagram](docs/architecture.png)

## What the broker does

1. **Registry**: services register their contract (methods, parameters, limits) and send heartbeats.
2. **Validation**: checks parameters against the registered contract before any service is called.
3. **Routing**: round-robin between healthy instances.
4. **Translation**: one adapter per protocol.
5. **Failover**: times out, retries idempotent methods on another instance, and stops using failing instances (circuit breaker).
6. **Workflows**: runs dependent calls in order and feeds results of earlier steps into later ones.

## Project structure

```
src/shared/      Message types, error codes, transport
src/broker/      Broker, registry, dispatcher, circuit breaker, validation, protocol adapters
src/services/    The three services and the host they share
src/client/      Client-side proxy
src/ui/          Web page and the code that starts the threads
tests/           Unit, integration (real services) and browser tests
```

## Run it

Needs Node.js 22 or newer.

```sh
npm ci
npm run dev          # development server
npm run build        # production build in dist/
npm test             # unit and integration tests
npx playwright install chromium
npm run test:e2e     # browser tests, after npm run build
```

`BASE_URL=https://... npm run test:e2e` runs the browser tests against a deployed copy.

Exchange rates are fixed sample values, not market data.
