# Local Soroban Node Testing

This guide explains how to run CosmosVote contract integration tests against a local Soroban node.

---

## Prerequisites

- Docker and Docker Compose
- Rust 1.75+ with `wasm32-unknown-unknown` target
- (Optional) Stellar CLI for manual contract invocations

---

## Scripts

| Script | Purpose |
|--------|---------|
| `scripts/local_node_start.sh` | Start the local Soroban node (optionally waits until ready) |
| `scripts/local_node_stop.sh` | Stop and remove the local node container |
| `scripts/test_integration_local.sh` | Full end-to-end: start node → build → test → teardown |
| `scripts/load_test_votes.sh` | Concurrent vote load test (50 simultaneous vote submissions) |

---

## Quick Start

```bash
# Run full integration suite (start node, test, teardown)
./scripts/test_integration_local.sh

# Keep the node running after tests (useful for manual inspection)
./scripts/test_integration_local.sh --no-teardown

# Manual node lifecycle
./scripts/local_node_start.sh --wait    # blocks until RPC is ready
./scripts/local_node_stop.sh
```

---

## How It Works

1. `local_node_start.sh` brings up `stellar/quickstart` in `--local` mode with Soroban RPC enabled (port 8000).
2. `test_integration_local.sh` exports `STELLAR_RPC_URL` and `STELLAR_NETWORK_PASSPHRASE` so the soroban-sdk testutils can connect.
3. WASM binaries are compiled and all tests tagged `#[cfg(feature = "testutils")]` are executed.
4. On exit (success or failure), the node is stopped automatically via a `trap`.

---

## Environment Variables

| Variable | Value |
|----------|-------|
| `STELLAR_RPC_URL` | `http://localhost:8000/soroban/rpc` |
| `STELLAR_NETWORK_PASSPHRASE` | `Standalone Network ; February 2021` |

These are set automatically by `test_integration_local.sh`. Override them if your local node runs on a different port.

---

## Running Individual Test Suites

```bash
# After starting the node manually:
./scripts/local_node_start.sh --wait

# Governance contract tests only
cargo test -p cosmosvote-governance --features testutils -- --nocapture

# Token contract tests only
cargo test -p cosmosvote-token --features testutils -- --nocapture

# Property-based tests
cargo test prop_ --all --features testutils

# Stop when done
./scripts/local_node_stop.sh
```

---

## Concurrent Vote Load Test

Soroban enforces per-ledger resource limits (CPU instructions, read/write footprint, and
transaction count). When many voters submit in the same ledger, transactions can be
rejected or silently dropped. `scripts/load_test_votes.sh` exercises this path by
submitting **50 concurrent vote transactions** against the governance contract and
reporting success rate and confirmation latency.

### Test Account Setup

The load test needs 50 funded test accounts (one per concurrent voter) plus a single
funder account. On a local `quickstart` node, accounts are created and funded via the
friendbot endpoint:

```bash
# Start the node first
./scripts/local_node_start.sh --wait

# Create and fund 50 voter accounts (done automatically by the load test script,
# or manually for a single account):
curl "http://localhost:8000/friendbot?addr=<STELLAR_ADDRESS>"
```

The script generates deterministic keypairs (`LOADTEST_VOTER_1` … `LOADTEST_VOTER_50`),
funds each via friendbot, and writes the resulting secrets to a temporary file that is
removed on exit. Override the account count with `LOADTEST_VOTERS` (default `50`).

### Running the Load Test

```bash
# Full run: start node, deploy contract, submit 50 concurrent votes, report, teardown
./scripts/load_test_votes.sh

# Against an already-running node, keeping it up afterwards
./scripts/load_test_votes.sh --no-teardown

# Tune concurrency and submission window
LOADTEST_VOTERS=50 LOADTEST_WINDOW_MS=500 ./scripts/load_test_votes.sh
```

The script performs the following steps:

1. Deploys the governance contract and creates a proposal to vote on.
2. Builds 50 signed `vote` transactions, each with its own source account.
3. Submits all 50 within a short window (`LOADTEST_WINDOW_MS`, default 500 ms) so they
   compete for the same ledger(s).
4. Polls `getTransaction` for each hash until it is confirmed or the timeout
   (`LOADTEST_TIMEOUT_S`, default 30 s) elapses.
5. Prints a summary table and exits non-zero if the success rate is below
   `LOADTEST_MIN_SUCCESS_RATE` (default `0.95`).

### Interpreting Results

| Metric | Meaning | Healthy value |
|--------|---------|---------------|
| **Success rate** | Confirmed transactions ÷ submitted transactions | ≥ 95% (≥ 48/50) |
| **Confirmation latency** | Time from submission to `getTransaction` returning `SUCCESS`, reported as p50 / p95 / max | p95 < 10 s on a local node |
| **Ledger spread** | Number of distinct ledgers the 50 votes landed in | 1–3 ledgers |
| **Throughput per ledger** | Confirmed votes ÷ ledgers used | Documented below |

**Expected throughput per ledger.** A local `quickstart` node uses a 5 s ledger close
time and default Soroban limits. With a single-vote-per-account workload, the governance
contract's `vote` entry point is lightweight (one read + one write of the proposal and
voter record), so the practical ceiling is dominated by the ledger's transaction count
limit rather than CPU. Expect roughly **20–50 vote transactions per ledger** on a local
node; 50 concurrent votes therefore typically confirm across **1–3 ledgers** (i.e. within
5–15 s). If you observe far fewer confirmations per ledger, check the node's
`MAX_TRANSACTIONS_PER_LEDGER` / Soroban resource settings.

### Failure Modes

- **`txBadSeq` / sequence number conflicts** — each voter must use a distinct source
  account. Reusing one account for multiple concurrent votes will fail; the script
  asserts unique source accounts before submitting.
- **`txInsufficientFee` / fee too low** — under contention, transactions may be dropped
  from the queue. The script logs these and, when `LOADTEST_FEE_BUMP=1` is set, retries
  failed transactions using a fee-bump transaction (outer fee = 2× the inner max fee)
  signed by the funder account. Fee-bump retries are reported separately so they do not
  inflate the first-attempt success rate.
- **`txSorobanInvalid` / resource limit exceeded** — indicates the per-ledger Soroban
  resource budget was exhausted. Reduce `LOADTEST_VOTERS` or spread submissions across
  more ledgers (`LOADTEST_WINDOW_MS` larger than the ledger close time).
- **Silent failures (no confirmation)** — transactions that never appear in
  `getTransaction` results within the timeout are counted as failures and listed with
  their hashes so they can be inspected via `stellar tx` or the RPC `getTransaction`
  endpoint.

---

## Teardown

The `test_integration_local.sh` script always tears down the node on exit (unless `--no-teardown` is passed). To manually stop:

```bash
./scripts/local_node_stop.sh
# or directly:
docker compose down stellar-node
```
