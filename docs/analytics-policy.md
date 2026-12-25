# Analytics & Privacy Policy

## Overview

CosmosVote includes an **opt-in**, privacy-preserving analytics module to understand how the application is used. Analytics are **disabled by default** and collect no personally identifiable information (PII).

## What Is Collected

| Field | Description |
|-------|-------------|
| `name` | Event name (e.g. `proposal_viewed`, `vote_cast`) |
| `ts` | Unix timestamp (milliseconds) of the event |
| `sessionId` | Anonymous UUID generated at page load; not persisted across sessions |
| `props` | Optional non-identifying metadata (e.g. proposal ID as a number) |

### Tracked Events

| Event | When fired |
|-------|-----------|
| `proposal_viewed` | User views a proposal detail page |
| `vote_cast` | User submits a vote |
| `wallet_connected` | User connects a wallet |
| `wallet_disconnected` | User disconnects a wallet |

## What Is NOT Collected

- Wallet addresses or public keys
- IP addresses
- Names, emails, or any personal identifiers
- Browser fingerprints
- Cross-session tracking identifiers

## Data Retention

Events are batched in memory and `localStorage` (as a write-ahead buffer) and flushed either every 30 seconds, when the batch reaches 10 events, or when the page is hidden.

- **No persistent server storage is required.** Operators may choose to store aggregated, anonymized counts only.
- The `localStorage` key `_analytics_queue` is cleared after each successful flush.
- If no `VITE_ANALYTICS_ENDPOINT` is configured, events are only logged to the browser console in development mode and never leave the client.

## How to Opt Out

A **cookie consent banner** appears on first visit. You can:

- Click **Reject** to disable all analytics — no events will be sent.
- Click **Accept** to allow anonymous analytics collection.

Your choice is saved in `localStorage` under the key `analytics_consent` and persists across sessions. You can change your preference at any time by clearing site data or using the banner if it reappears.

Analytics are also **disabled by default** at the operator level. To confirm they remain off, ensure your `.env` file does not set `VITE_ANALYTICS_ENABLED=true`:

```env
# analytics disabled (default)
VITE_ANALYTICS_ENABLED=false
```

To enable analytics, set both variables:

```env
VITE_ANALYTICS_ENABLED=true
VITE_ANALYTICS_ENDPOINT=https://your-analytics-endpoint.example.com/events
```

## Governance Analytics Metrics

The `GovernanceAnalytics` component (`frontend/src/components/GovernanceAnalytics.tsx`) computes all governance metrics **client-side** from the proposal and vote data returned by the chain. No metric is computed or stored server-side, so anyone can reproduce the numbers below from the raw on-chain data.

### Variable definitions

| Symbol | Meaning |
|--------|---------|
| `P` | Set of all proposals returned by the governance query |
| `V(p)` | Set of votes cast on proposal `p` |
| `w(v)` | Voting weight of vote `v` (stake amount, in the chain's base denomination) |
| `S(p)` | Total staked supply eligible to vote on proposal `p` (from the staking module) |
| `Q(p)` | Quorum threshold for proposal `p`, expressed as a fraction of `S(p)` (e.g. `0.334` for 33.4%) |
| `status(p)` | Proposal status: `active`, `passed`, `rejected`, or `other` |

### Metric formulas

| Metric | Formula | Notes |
|--------|---------|-------|
| **Total proposals** | `count(P)` | Every proposal returned by the query, regardless of status. |
| **Active proposals** | `count({ p ∈ P : status(p) = active })` | |
| **Passed proposals** | `count({ p ∈ P : status(p) = passed })` | |
| **Rejected proposals** | `count({ p ∈ P : status(p) = rejected })` | |
| **Pass rate** | `passed / (passed + rejected)` | Expressed as a percentage. Active and other-status proposals are excluded from both numerator and denominator. |
| **Per-proposal turnout** | `turnout(p) = (Σ_{v ∈ V(p)} w(v)) / S(p)` | Expressed as a percentage. |
| **Average quorum participation** | `avgTurnout = (Σ_{p ∈ P} turnout(p)) / count(P)` | Unweighted mean over all proposals; each proposal contributes equally regardless of its supply. |
| **Top voters** | For each voter address `a`: `cumWeight(a) = Σ_{p ∈ P} Σ_{v ∈ V(p), voter(v) = a} w(v)` | Voters ranked by `cumWeight` descending; ties broken by address ascending for deterministic ordering. |

### Rounding behavior

- All percentages are computed in full floating-point precision and rounded **only for display**.
- Percentages are displayed to **one decimal place** (e.g. `66.7%`).
- Voting weights are displayed as whole base-denomination units using standard rounding (half-up).
- The pass rate and average quorum participation are derived from the unrounded counts/turnouts, never from the already-rounded display values, so displayed figures may differ from a manual calculation on rounded inputs by at most one unit in the last displayed digit.

### Edge cases

| Case | Behavior |
|------|----------|
| **Zero quorum** (`Q(p) = 0`) | Quorum is treated as already met; the proposal is never marked as failing quorum. Turnout is still reported as `Σ w(v) / S(p)`. |
| **Zero total supply** (`S(p) = 0`) | Division-by-zero guard: `turnout(p)` is reported as `0%` (not `NaN` or `Infinity`). |
| **All-abstain proposal** | Abstain votes count toward turnout (they are votes with weight) but not toward yes/no tallies. A proposal with only abstain votes has `turnout(p) > 0` and a pass rate contribution determined by its final `status(p)`. |
| **Zero-vote proposal** (`V(p) = ∅`) | `turnout(p) = 0%`. It still counts toward `count(P)` and therefore lowers the average quorum participation. |
| **No passed or rejected proposals** (`passed + rejected = 0`) | Division-by-zero guard: pass rate is displayed as `—` (not `0%`, not `NaN`). |
| **No proposals at all** (`count(P) = 0`) | All counts are `0`, pass rate and average quorum participation are displayed as `—`, and the top-voters list is empty. |
| **Voter with zero-weight votes** | Included in `V(p)` but contributes `0` to `cumWeight`; such voters are omitted from the top-voters list. |

### Change control

**Any change to a metric formula, its rounding, or its edge-case handling must be accompanied by an update to this section in the same pull request.** Reviewers should treat a mismatch between the component code and this document as a blocking issue.

## Implementation

See [`frontend/src/analytics.ts`](../frontend/src/analytics.ts). The module uses no third-party SDKs and makes no outbound requests unless `VITE_ANALYTICS_ENABLED=true` and `VITE_ANALYTICS_ENDPOINT` is set.
