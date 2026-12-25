import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';
import encoding from 'k6/encoding';

// ---------------------------------------------------------------------------
// Configuration via environment variables
// ---------------------------------------------------------------------------
const RPC_URL = __ENV.RPC_URL || 'https://soroban-testnet.stellar.org';
const NETWORK_PASSPHRASE =
  __ENV.NETWORK_PASSPHRASE || 'Test SDF Network ; September 2015';
const CONTRACT_ID = __ENV.CONTRACT_ID || '';
const VOTE_FUNCTION = __ENV.VOTE_FUNCTION || 'vote';
const PROPOSAL_ID = __ENV.PROPOSAL_ID || '1';
const VOTE_OPTION = __ENV.VOTE_OPTION || '1';

// Test accounts are supplied as a JSON array of { secret, publicKey } objects.
// Example: TEST_ACCOUNTS='[{"secret":"S...","publicKey":"G..."}]'
const TEST_ACCOUNTS = parseAccounts(__ENV.TEST_ACCOUNTS);

// Load profile is configurable so the same script can be reused for
// smoke tests and full scheduled load runs.
const VUS = parseInt(__ENV.VUS || '50', 10);
const DURATION = __ENV.DURATION || '1m';
// Number of concurrent vote submissions to fire in the burst scenario.
const CONCURRENT_VOTES = parseInt(__ENV.CONCURRENT_VOTES || '50', 10);
// How long to poll for confirmation of each submitted transaction.
const CONFIRM_TIMEOUT_MS = parseInt(__ENV.CONFIRM_TIMEOUT_MS || '30000', 10);
const CONFIRM_POLL_MS = parseInt(__ENV.CONFIRM_POLL_MS || '1000', 10);
// Fee-bump retry strategy for failed transactions (see header docs).
const MAX_RETRIES = parseInt(__ENV.MAX_RETRIES || '2', 10);
const FEE_BUMP_MULTIPLIER = parseFloat(__ENV.FEE_BUMP_MULTIPLIER || '2');
const BASE_FEE = __ENV.BASE_FEE || '100';
=======

function parseAccounts(raw) {
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      throw new Error('TEST_ACCOUNTS must be a JSON array');
    }
    return parsed;
  } catch (err) {
    throw new Error(`Failed to parse TEST_ACCOUNTS: ${err.message}`);
  }
}

// ---------------------------------------------------------------------------
// Custom metrics
// ---------------------------------------------------------------------------
const voteSubmitDuration = new Trend('vote_submit_duration', true);
const voteSubmitSuccess = new Rate('vote_submit_success');
// Confirmation latency: time from sendTransaction to a confirmed ledger entry.
const voteConfirmLatency = new Trend('vote_confirm_latency', true);
const voteConfirmSuccess = new Rate('vote_confirm_success');
// Number of fee-bump retries attempted for failed submissions.
const voteRetryCount = new Trend('vote_retry_count');
=======

// ---------------------------------------------------------------------------
// k6 options: SLO thresholds per issue #491
//   - p95 response time < 2s
//   - error rate < 1%
// ---------------------------------------------------------------------------
//
// Expected throughput per ledger (Soroban resource limits):
//   - Stellar ledgers close roughly every 5 seconds.
//   - A single ledger can include a bounded number of Soroban operations
//     (default max 1 tx per ledger for Soroban in many networks, and a
//     per-ledger CPU/read/write resource budget). With 50 simultaneous vote
//     submissions, expect them to be spread across ~10-25 ledgers
//     (~50-125s wall clock) rather than all landing in one ledger.
//   - Practical sustained throughput is therefore ~1-10 votes/ledger
//     depending on network config; the burst scenario below measures how
//     many of the 50 concurrent submissions succeed and how long each takes
//     to confirm.
//
// Failure modes and fee-bump strategy:
//   - `txTooLate` / `txBadSeq`: sequence number collision when many txs are
//     built from the same account. Mitigation: use one account per VU
//     (TEST_ACCOUNTS should contain >= CONCURRENT_VOTES entries) or
//     pre-allocate distinct sequence numbers.
//   - `txInsufficientFee` / `txFeeBumpInnerFailed`: fee too low for the
//     current ledger surge. Mitigation: retry with a fee-bump transaction
//     whose fee is multiplied by FEE_BUMP_MULTIPLIER (default 2x) up to
//     MAX_RETRIES times.
//   - `txSorobanInvalid` / resource limit exceeded: the ledger's Soroban
//     resource budget was exhausted. Mitigation: back off and retry in a
//     later ledger; if it persists, reduce CONCURRENT_VOTES.
//   - Silent failures: sendTransaction may return a hash but the tx never
//     confirms. Mitigation: poll getTransaction until CONFIRM_TIMEOUT_MS
//     and record vote_confirm_success=false on timeout.
//
export const options = {
  scenarios: {
    // Burst scenario: fire CONCURRENT_VOTES (default 50) vote submissions
    // concurrently, one iteration per VU, to exercise per-ledger limits.
    vote_submit_burst: {
      executor: 'shared-iterations',
      vus: CONCURRENT_VOTES,
      iterations: CONCURRENT_VOTES,
      maxDuration: DURATION,
      gracefulStop: '10s',
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<2000'],
    http_req_failed: ['rate<0.01'],
    vote_submit_duration: ['p(95)<2000'],
    vote_submit_success: ['rate>0.99'],
    vote_confirm_success: ['rate>0.99'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function rpcCall(method, params) {
  const payload = JSON.stringify({
    jsonrpc: '2.0',
    id: Date.now(),
    method,
    params,
  });
  return http.post(RPC_URL, payload, {
    headers: { 'Content-Type': 'application/json' },
    tags: { rpc_method: method },
  });
}

function accountForVu() {
  if (TEST_ACCOUNTS.length === 0) {
    return null;
  }
  return TEST_ACCOUNTS[__VU % TEST_ACCOUNTS.length];
}

// Build a minimal Soroban invoke transaction envelope. In a real load test
// the transaction is prepared and signed off-band; here we construct the
// request shape expected by the RPC and rely on the testnet to validate it.
function buildInvokeTransaction(account, fee) {
  const now = Math.floor(Date.now() / 1000);
  return {
    source_account: account.publicKey,
    fee: String(fee || BASE_FEE),
    seq_num: String(now),
    cond: { time: { min_time: '0', max_time: '0' } },
    memo: { type: 'none' },
    operations: [
      {
        type: 'invoke_host_function',
        function: VOTE_FUNCTION,
        contract_id: CONTRACT_ID,
        args: [
          { type: 'u64', value: PROPOSAL_ID },
          { type: 'u32', value: VOTE_OPTION },
        ],
      },
    ],
    signatures: [],
    network_passphrase: NETWORK_PASSPHRASE,
  };
}

// Poll getTransaction until the tx is confirmed (SUCCESS/FAILED) or the
// confirmation timeout elapses. Returns { confirmed, status, latencyMs }.
function waitForConfirmation(txHash, startMs) {
  const deadline = startMs + CONFIRM_TIMEOUT_MS;
  let status = 'NOT_FOUND';
  while (Date.now() < deadline) {
    const res = rpcCall('getTransaction', { hash: txHash });
    if (res.status === 200) {
      try {
        const body = res.json();
        if (body.result && body.result.status) {
          status = body.result.status;
          if (status === 'SUCCESS' || status === 'FAILED') {
            return {
              confirmed: status === 'SUCCESS',
              status,
              latencyMs: Date.now() - startMs,
            };
          }
        }
      } catch (e) {
        // ignore parse errors and keep polling
      }
    }
    sleep(CONFIRM_POLL_MS / 1000);
  }
  return { confirmed: false, status, latencyMs: Date.now() - startMs };
}

// Submit a transaction with a fee-bump retry strategy. Each retry multiplies
// the fee by FEE_BUMP_MULTIPLIER to escape surge pricing / resource limits.
function submitWithRetries(account) {
  let fee = parseInt(BASE_FEE, 10);
  let lastRes = null;
  let retries = 0;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const tx = buildInvokeTransaction(account, fee);
    const start = Date.now();
    const res = rpcCall('sendTransaction', {
      transaction: encoding.b64encode(JSON.stringify(tx)),
    });
    voteSubmitDuration.add(Date.now() - start);
    lastRes = res;

    const ok = check(res, {
      'sendTransaction status is 200': (r) => r.status === 200,
      'sendTransaction has no rpc error': (r) => {
        if (r.status !== 200) {
          return false;
        }
        try {
          const body = r.json();
          return !body.error;
        } catch (e) {
          return false;
        }
      },
    });

    if (ok) {
      voteSubmitSuccess.add(true);
      voteRetryCount.add(retries);
      return { res, retries };
    }

    retries++;
    fee = Math.floor(fee * FEE_BUMP_MULTIPLIER);
    // Back off briefly before the fee-bumped retry.
    sleep(0.5);
  }
  voteSubmitSuccess.add(false);
  voteRetryCount.add(retries);
  return { res: lastRes, retries };
}

// ---------------------------------------------------------------------------
// Default VU function: submit a vote
// ---------------------------------------------------------------------------
export default function () {
  const account = accountForVu();
  if (!account) {
    throw new Error('No TEST_ACCOUNTS configured for vote submit load test');
  }

  const start = Date.now();
  const { res } = submitWithRetries(account);

  // Extract the transaction hash from the sendTransaction response and poll
  // for confirmation to measure end-to-end confirmation latency.
  let txHash = null;
  if (res && res.status === 200) {
    try {
      const body = res.json();
      txHash = body.result && body.result.hash;
    } catch (e) {
      txHash = null;
    }
  }

  if (txHash) {
    const confirmation = waitForConfirmation(txHash, start);
    voteConfirmLatency.add(confirmation.latencyMs);
    voteConfirmSuccess.add(confirmation.confirmed);
  } else {
    voteConfirmSuccess.add(false);
  }
}

// ---------------------------------------------------------------------------
// JSON summary export for CI artefact storage and run-over-run comparison.
// The workflow invokes k6 with --summary-export pointing at a file path.
// ---------------------------------------------------------------------------
export function handleSummary(data) {
  const summary = {
    generated_at: new Date().toISOString(),
    target: {
      rpc_url: RPC_URL,
      contract_id: CONTRACT_ID,
      network_passphrase: NETWORK_PASSPHRASE,
      proposal_id: PROPOSAL_ID,
      vote_option: VOTE_OPTION,
    },
    load_profile: {
      vus: VUS,
      duration: DURATION,
      concurrent_votes: CONCURRENT_VOTES,
      confirm_timeout_ms: CONFIRM_TIMEOUT_MS,
      max_retries: MAX_RETRIES,
      fee_bump_multiplier: FEE_BUMP_MULTIPLIER,
    },
    metrics: data.metrics,
    thresholds: data.root_group
      ? Object.fromEntries(
          Object.entries(data.metrics)
            .filter(([, m]) => m.thresholds)
            .map(([name, m]) => [name, m.thresholds]),
        )
      : {},
  };

  const out = {};
  out['stdout'] = JSON.stringify(summary, null, 2) + '\n';
  if (__ENV.SUMMARY_EXPORT) {
    out[__ENV.SUMMARY_EXPORT] = JSON.stringify(summary, null, 2);
  }
  return out;
}