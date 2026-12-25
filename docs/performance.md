# Performance & Instruction Count Budget

This document is the performance tuning guide for governance deployments expecting high traffic (thousands of concurrent voters). It covers Soroban instruction budgets, RPC connection pooling, proposal fetch caching, CDN configuration for the frontend, and the benchmarks/thresholds used to validate a deployment.

> **Note:** All figures in this guide are starting points. Before relying on them for a production deployment, review them against actual testnet performance data collected with the load tests described in [Load Testing](#load-testing) and the baseline in `tests/baselines/perf_contract_execution.json`.

Soroban charges fees based on CPU instruction counts. This document records the baseline instruction counts for key governance operations and defines the CI regression gate.

## Instruction Count Baselines

These baselines are stored in `contracts/governance/src/benchmarks.rs` as constants. CI fails if any operation exceeds its baseline by more than 10%.

| Operation | Baseline (instructions) | CI Limit (+10%) |
|-----------|------------------------|-----------------|
| `create_proposal` | 5,000,000 | 5,500,000 |
| `cast_vote` | 5,000,000 | 5,500,000 |
| `finalise` | 5,000,000 | 5,500,000 |

Soroban's per-transaction limit is **100,000,000 instructions**. All governance operations consume well under 10% of that budget.

See [docs/benchmarks.md](benchmarks.md) for the full benchmark harness and [docs/instruction-budgets.md](instruction-budgets.md) for the detailed instruction budget model and fee implications.

## Scaling Analysis

- **`create_proposal`**: O(1) — reads token supply once, writes one proposal record.
- **`cast_vote`**: O(1) — reads voter balance at snapshot ledger, writes vote record and updated proposal totals. Cost does not grow with total voter count.
- **`finalise`**: O(1) — reads proposal totals (accumulated during voting), performs arithmetic checks, writes one state update.

## Running Benchmarks Locally

```bash
cargo test bench_ --features testutils -- --nocapture
```

This prints instruction counts for each operation and asserts they stay within the 10% regression threshold.

## CI Integration

The `benchmark` job in `.github/workflows/ci.yml` runs `cargo test bench_` on every push and pull request to `main` and `develop`. The job fails if any benchmark assertion fails, blocking the merge.

## Methodology

Benchmarks use the Soroban SDK's `env.budget().reset_default()` and `env.budget().instructions_consumed()` to measure the exact instruction count of each operation in isolation. Each benchmark:

1. Sets up a fresh environment with deployed contracts
2. Resets the budget immediately before the operation under test
3. Reads the consumed instruction count after the call
4. Asserts the count is within the allowed threshold

## Soroban Instruction Budget Management Under Load

Instruction counts are per-transaction and do not grow with the number of concurrent voters, but the *fee* and *simulation* paths do interact with load:

- **Simulation cost:** every `cast_vote` submission is simulated before it is sent. Under load, simulation requests are the dominant RPC cost. Cache simulation results for identical (contract, function, args, ledger) tuples where safe, and never simulate with a stale ledger sequence.
- **Budget headroom:** the current baselines (5,000,000 instructions per operation) leave >90% headroom against the 100,000,000 per-transaction limit. Do not add unbounded loops or per-voter iteration to on-chain paths; keep operations O(1) as described in [Scaling Analysis](#scaling-analysis).
- **Fee buffers:** set `fee` / `baseFee` with a buffer (commonly 1.5–2x the simulated fee) so that a ledger close or minor state change between simulation and submission does not cause `txInsufficientFee` failures during a spike.
- **Batching and backpressure:** if the RPC provider throttles, queue and retry with exponential backoff rather than increasing parallelism; see [RPC Connection Pooling](#rpc-connection-pooling).
- **Regression gate:** the 10% CI limit in `contracts/governance/src/benchmarks.rs` is the guardrail. Any change that pushes an operation near the limit must be justified against [docs/instruction-budgets.md](instruction-budgets.md).

## RPC Connection Pooling

A governance deployment with thousands of concurrent voters is dominated by RPC traffic: proposal reads (`getLedgerEntries` / simulation) and vote submissions (`sendTransaction` + `getTransaction` polling). Tune the client and the provider side together.

### HTTP keep-alive and pooling

- Reuse connections. Configure the HTTP client with keep-alive enabled and a pool sized to the expected concurrency, e.g. `maxSockets`/`maxConnections` of 50–100 per backend process, and an idle timeout of 30–60 s.
- Do not create a new client per request; instantiate one pooled client at process start and share it.
- Set explicit connect and request timeouts (e.g. 2 s connect, 10 s request) so a slow RPC node cannot exhaust the pool.

### Retry and backoff

- Retry only idempotent reads and `getTransaction` polls by default. For `sendTransaction`, retry only on transport errors, not on application errors, to avoid double-submission.
- Use exponential backoff with jitter (e.g. base 200 ms, cap 5 s, max 5 attempts).
- Treat HTTP 429 and 5xx as retryable; treat 4xx validation errors as terminal.

### Load balancing across providers

- Run at least two independent RPC providers behind a client-side load balancer or a reverse proxy, with health checks and automatic failover.
- Spread read traffic (proposal fetches, event queries) across providers; route submissions to a primary provider with a secondary as failover.
- Keep per-provider rate limits in mind: size the pool and concurrency per provider, not globally.

## Proposal Fetch Caching

Proposal data is read-heavy and changes rarely between `create_proposal` and `finalise`. Caching is the single largest lever for read traffic.

### Client-side cache

- Cache proposal list and proposal detail responses in memory (or a shared Redis layer for multi-instance deployments).
- Recommended TTLs:
  - Open proposal list: 5–15 s
  - Individual open proposal: 5–15 s
  - Finalised/closed proposal: 5–10 minutes (immutable once finalised)
  - Voter eligibility / snapshot data: cache for the duration of the voting window
- Serve stale-while-revalidate: return the cached value immediately and refresh in the background so a cache miss never blocks a voter.

### Edge / CDN caching of read-only data

- Expose proposal reads through a read-only API endpoint that sets `Cache-Control: public, max-age=5, stale-while-revalidate=30` for open proposals and `max-age=600, immutable` for finalised proposals.
- Include the ledger sequence or proposal state in the cache key so stale entries are never served across a state transition.
- Never cache vote submission responses or anything authenticated.

### Invalidation

- Invalidate the affected proposal's cache entry on `finalise` (and on any state-changing governance call) by keying on proposal ID and bumping a version/ledger component.
- Because finalised proposals are immutable, they can be cached aggressively once the finalise event is observed.
- Prefer short TTLs plus event-driven invalidation over long TTLs with manual purges.

## CDN Configuration for the Frontend

- **Static assets** (JS/CSS/fonts/images with content hashes): `Cache-Control: public, max-age=31536000, immutable`.
- **HTML entry point** (`index.html`): `Cache-Control: public, max-age=0, must-revalidate` so new deployments are picked up immediately.
- **API responses**: cache only the read-only proposal endpoints as described above; bypass the CDN for vote submission and any authenticated route.
- **Origin shielding**: enable a shield POP in front of the origin to collapse cache misses and protect the origin during a vote spike.
- **Compression and HTTP/2+**: enable Brotli/gzip and HTTP/2 (or HTTP/3) to reduce connection overhead for many concurrent clients.
- **Cache keys**: vary on the proposal ID / ledger sequence, not on cookies, for public read endpoints.

## Benchmarks and Recommended Thresholds

Instruction count budgets cover on-chain cost, but they do not tell us how the RPC layer behaves under a traffic spike (for example, during a high-profile vote). Load tests exercise the deployed testnet contracts end-to-end through the RPC endpoint using [k6](https://k6.io/).

The load test scenarios live in `tests/load/`:

- `tests/load/proposal_fetch.js` — proposal fetch flow
- `tests/load/vote_submit.js` — vote submission flow

The recorded baseline for contract execution performance is `tests/baselines/perf_contract_execution.json`. Compare every run against this baseline before changing pool sizes, cache TTLs or CDN settings.

### Recommended thresholds

| Metric | Threshold | Notes |
|--------|-----------|-------|
| p95 response time | < 2 s | Applies to both proposal fetch and vote submit flows |
| Error rate | < 1% | Includes RPC 429/5xx and transaction failures |
| Instruction count per operation | ≤ baseline + 10% | Enforced by CI (see [Instruction Count Baselines](#instruction-count-baselines)) |
| Per-transaction instruction limit | 100,000,000 | Soroban protocol limit |

These thresholds are starting points; validate them against actual testnet runs and adjust the pool size, cache TTLs and CDN rules until the SLOs hold with headroom.

## Load Testing

### SLO Thresholds

Every load test run is gated on the following service-level objectives:

| Metric | Threshold |
|--------|-----------|
| p95 response time | < 2 s |
| Error rate | < 1% |

The thresholds are defined once in `loadtest/config.js` and imported by each scenario, so the k6 `thresholds` block fails the run (non-zero exit code) if either SLO is breached.

### Scenarios

The k6 scripts live in `tests/load/`:

- `tests/load/proposal_fetch.js` — reads proposals via the RPC `getLedgerEntries` / simulation path, exercising the proposal fetch flow.
- `tests/load/vote_submit.js` — builds, simulates and submits `cast_vote` transactions, exercising the vote submit flow.

Shared configuration (RPC URL, contract IDs, funded test accounts, SLO thresholds and scenario stages) is defined alongside the scenarios, and the contract execution baseline is stored in `tests/baselines/perf_contract_execution.json`.

Each scenario is tagged (`flow:proposal_fetch`, `flow:vote_submit`) so results can be broken down per flow.

### Running Locally

Point the scripts at a testnet RPC endpoint and a set of funded test accounts:

```bash
export RPC_URL=https://soroban-testnet.stellar.org
export GOVERNANCE_CONTRACT_ID=<contract-id>
export TEST_ACCOUNTS=<secret-key-1>,<secret-key-2>
k6 run tests/load/proposal_fetch.js
k6 run tests/load/vote_submit.js
```

Results are written as a JSON summary (`--summary-export`) and as a k6 JSON stream, so they can be inspected or compared locally and against `tests/baselines/perf_contract_execution.json`.

### Scheduled CI Workflow

The `loadtest` job in `.github/workflows/loadtest.yml` runs the scenarios against testnet on a schedule (nightly via `cron`) and can also be triggered manually with `workflow_dispatch`. The job:

1. Installs k6
2. Runs each scenario with `--summary-export` and `--out json`
3. Uploads the result files as CI artefacts
4. Compares the run against the previous baseline and fails on regression

### Artefacts and Baseline Comparison

Each run uploads its result files as a workflow artefact named `loadtest-results-<run-id>`, retained per the repository's artefact retention policy. The latest successful run's summary is also committed/published as the baseline (`tests/baselines/perf_contract_execution.json`).

A comparison step diffs the current run against the baseline:

- p95 response time must not regress beyond the SLO (and beyond a small tolerance versus the previous run)
- error rate must remain under 1%
- any breach fails the workflow, surfacing RPC bottlenecks before they reach production

## Concurrent Vote Load Test

`loadtest/vote-submit.js` includes a concurrency scenario that submits **50 concurrent `cast_vote` transactions** in the same ledger window to verify that Soroban's per-ledger resource limits do not cause silent failures when many voters act at once.

### What It Measures

| Metric | Description |
|--------|-------------|
| Success rate | Percentage of the 50 submitted transactions that reach `SUCCESS` on-chain |
| Confirmation latency | Time from submission to the transaction appearing in a closed ledger (p50 / p95 / max) |
| Failure breakdown | Counts per failure mode (see below) |

The scenario records a custom k6 metric (`vote_submit_success_rate`) and a trend (`vote_confirm_latency_ms`), and the run fails if the success rate drops below 99% or p95 confirmation latency exceeds the SLO.

### Expected Throughput Per Ledger

Soroban enforces per-ledger limits on CPU instructions, read/write footprint and ledger entry sizes. Each `cast_vote` costs roughly **5,000,000 instructions** (see the baseline table above), so the instruction budget alone allows many votes per ledger. In practice the binding constraints are:

- **Ledger close time**: Stellar closes a ledger roughly every 5 seconds, so throughput is bounded by how many transactions the network includes per ledger.
- **Footprint / write set**: each vote writes a vote record and updates proposal totals, so the number of distinct entries touched per ledger grows linearly with concurrent voters.
- **Transaction set size**: the ledger's transaction set has a maximum size; once full, additional transactions are queued for the next ledger rather than failing.

Expected behaviour for the 50-voter scenario:

- **Typical**: all 50 transactions are included within 1–2 ledgers (~5–10 s), success rate 100%.
- **Contended**: if the ledger transaction set fills, the excess transactions are deferred to the next ledger; confirmation latency rises but the success rate stays at 100%.
- **Resource-limited**: if the per-ledger footprint or instruction budget is exhausted, transactions are rejected with a resource-limit error rather than silently dropped — these are counted in the failure breakdown.

### Failure Modes

| Failure mode | Symptom | Handling |
|--------------|---------|----------|
| `txTooLate` / `txTooEarly` | Transaction's time bounds expired before inclusion | Rebuild with fresh time bounds and resubmit |
| `txBadSeq` | Sequence number already consumed (duplicate or racing submission) | Refresh account sequence and rebuild |
| `txInsufficientFee` | Fee below the current network base fee (surge pricing) | Resubmit with a higher fee via fee-bump |
| Resource limit exceeded | Per-ledger CPU/footprint limit hit | Retry in a later ledger; spread submissions across ledgers |
| `txNoAccount` / unfunded | Test account not funded or not created | Fail fast; check `TEST_ACCOUNTS` setup |

### Fee-Bump Retry Strategy

Failed submissions are retried using a **fee-bump transaction** rather than resubmitting the original:

1. The inner transaction (the signed `cast_vote`) is wrapped in a fee-bump transaction signed by a separate fee-source account.
2. The fee-bump fee is set to `max(baseFee * 2, previousFee * 1.5)` to outbid surge pricing.
3. Retries use exponential backoff (starting at 1 ledger, capped at 5 ledgers) and a maximum of 3 attempts.
4. If all attempts fail, the transaction is recorded in the failure breakdown and the scenario continues; the success-rate threshold determines whether the run passes.

This mirrors the strategy recommended for production clients: keep the voter's signature on the inner transaction and let a funded fee-source account absorb fee spikes, so a surge in voting activity does not cause votes to be dropped.
=======
