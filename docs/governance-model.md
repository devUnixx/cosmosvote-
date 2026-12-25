# Governance Model

Full reference for CosmosVote's proposal lifecycle, voting rules, and participation guide.

> See [`lifecycle.md`](./lifecycle.md) for the concise state-transition table.

---

## Proposal States

| State | Description |
|-------|-------------|
| **Active** | Voting is open. Anyone holding tokens may cast exactly one vote. |
| **Passed** | Voting period ended, quorum met, and Yes votes outnumber No votes. |
| **Rejected** | Voting period ended, but quorum was not met or Yes ≤ No. |
| **Cancelled** | Admin terminated the proposal before finalization. |
| **Executed** | Admin confirmed on-chain execution of a Passed proposal. |

### State Transition Rules

```
Active ──[finalise(), quorum met AND yes > no]──► Passed ──[execute()]──► Executed
Active ──[finalise(), quorum not met OR yes ≤ no]──► Rejected
Active ──[cancel()]──► Cancelled
```

- `finalise()` — permissionless; callable by anyone after the voting period ends.
- `execute()` / `cancel()` — admin-only.
- States are terminal (no re-opening a Rejected or Cancelled proposal).

---

## Quorum

Quorum is the **minimum total votes** (Yes + No + Abstain) required for a proposal to be eligible to pass.

```
total_votes = votes_yes + votes_no + votes_abstain
quorum_met  = total_votes >= proposal.quorum
```

- Quorum is set per proposal at creation time and is immutable.
- A proposal that meets quorum but has Yes ≤ No is still **Rejected**.
- A proposal that fails quorum is **always Rejected**, regardless of the yes/no split.

### Choosing a Quorum Value

| Scenario | Suggested Quorum |
|----------|-----------------|
| Minor parameter update | 5–10% of circulating supply |
| Major protocol change | 20–33% of circulating supply |
| Emergency action | Defined by admin governance policy |

---

## Vote Types & Abstain Handling

| Vote | Counts toward quorum | Counts toward outcome |
|------|---------------------|----------------------|
| Yes | ✓ | ✓ (for passing) |
| No | ✓ | ✓ (against passing) |
| Abstain | ✓ | ✗ |

**Abstain** signals participation without taking a position. It helps proposals reach quorum without influencing the Yes/No outcome — useful when a voter acknowledges the proposal but has no preference.

---

## Finalization

Anyone may call `finalise()` once `env.ledger().timestamp() >= proposal.end_time`.

```
Pass  if quorum_met AND votes_yes > votes_no
Reject otherwise (includes ties: votes_yes == votes_no)
```

There is no automatic finalization — an explicit call is required. This is intentional: it avoids automatic on-chain computation and gives participants time to verify results before state transition.

---

## Multi-Choice Tie-Breaking

Binary (Yes/No) proposals **reject on a tie**: `votes_yes == votes_no` is treated as a rejection.

Multi-choice proposals resolve ties deterministically instead:

- Each choice is identified by its zero-based **index** in the proposal's choice list.
- When two or more choices share the **highest** vote total, the choice with the **lowest index** wins.
- The rule is applied only when a tie actually occurs at the top; a unique top choice wins without any tie-breaking.
- When the rule is applied, the contract emits a `TieBreaking` event so the outcome is auditable on-chain.

```
// Multi-choice outcome
top_votes = max(votes[i] for i in choices)
winners   = [i for i in choices if votes[i] == top_votes]

if len(winners) > 1:
    emit TieBreaking(proposal_id, winners, chosen = min(winners))
    outcome = min(winners)      // lowest index wins
else:
    outcome = winners[0]
```

### Example

```
Choices:  [0: "Option A", 1: "Option B", 2: "Option C"]
Votes:    [0: 1_200,      1: 1_200,      2: 400]

Top total is 1_200, shared by indices 0 and 1.
Lowest index wins → "Option A" is selected.
TieBreaking event emitted with the tied indices and the chosen index.
```

---

## Guide for Proposal Creators

### Prerequisites

- Hold at least `min_proposal_balance` governance tokens (set at contract initialization).
- Respect the `proposal_cooldown` — you cannot create a new proposal until the cooldown since your last proposal has elapsed.

### Creating a Proposal

```rust
create_proposal(
    env,
    proposer,          // your address (must sign)
    title,             // 1–128 characters
    description,       // 1–1024 characters
    quorum,            // minimum total votes required (> 0, ≤ total supply)
    duration,          // voting window in seconds (60s – 2,592,000s / 30 days)
)
```

### Best Practices

1. **Set a realistic quorum.** Too high and the proposal can never pass; too low and a small minority decides.
2. **Write a clear description.** The description is stored on-chain permanently — be precise about what change is being proposed and why.
3. **Announce before submitting.** Off-chain discussion (Discord, forums) before on-chain submission improves turnout.
4. **Monitor the voting period.** Encourage token holders to vote before `end_time`.

### Example

```
Title:       "Increase min_proposal_balance to 10,000 VOTE"
Description: "Current 1,000 VOTE minimum allows spam proposals. Raising to
              10,000 VOTE aligns with community governance guidelines.
              See forum post: https://..."
Quorum:      5_000_000   // 5M tokens
Duration:    604_800     // 7 days
```

---

## Guide for Voters

### Checking a Proposal

```rust
// Off-chain via RPC:
get_proposal(env, proposal_id) -> Proposal
```

Key fields to review: `title`, `description`, `quorum`, `end_time`, current `votes_yes / votes_no / votes_abstain`.

### Casting a Vote

```rust
cast_vote(
    env,
    voter,        // your address (must sign)
    proposal_id,
    Vote::Yes     // or Vote::No or Vote::Abstain
)
```

- Each address may vote **exactly once** per proposal.
- Vote weight equals your **token balance at the time of voting**.
- Votes are **immutable** — you cannot change your vote after casting.

### When to Use Each Vote

| Situation | Recommended vote |
|-----------|-----------------|
| You support the change | Yes |
| You oppose the change | No |
| You want to help reach quorum but have no preference | Abstain |
| You have a conflict of interest | Abstain |

### Example Voting Session

```
Proposal ID: 42  —  "Upgrade Protocol v2"
Quorum:      5,000,000 VOTE
End time:    2026-07-01T00:00:00Z
Current:     Yes: 3.1M  No: 0.8M  Abstain: 0.6M  (total: 4.5M)

Your balance: 700,000 VOTE

cast_vote(env, your_address, 42, Vote::Yes)
  → New total: 5.2M (quorum met), Yes: 3.8M

After end_time, anyone calls finalise():
  5.2M >= 5M (quorum met) AND 3.8M > 0.8M → Passed
```

---

## Circuit Breaker: Vote Concentration Auto-Pause

CosmosVote includes an optional circuit breaker that automatically pauses the contract when a single voter's weight represents an anomalously large fraction of the total token supply.

### Configuration

The circuit breaker is configured at contract initialization via `concentration_threshold_bps`:

| Value | Behaviour |
|-------|-----------|
| `0` | Circuit breaker **disabled** — no concentration check is performed |
| `5000` | Triggers when voter weight > 50% of total supply |
| `3000` | Triggers when voter weight > 30% of total supply |
| `1` – `9999` | Any basis-point threshold > 0 enables the circuit breaker |

### Trigger Condition

In `cast_vote`, after determining the voter's weight:

```
if concentration_threshold_bps > 0:
    if voter_weight * 10_000 > threshold_bps * total_supply:
        emit concentration_alert event
        pause contract
        return Err(ContractPaused)
```

The check is strictly greater-than (`>`). A voter holding exactly the threshold fraction can still vote.

### Behaviour When Triggered

1. A `concentration_alert` event is emitted with `(proposal_id, voter, voter_weight, total_supply, threshold_bps)`.
2. The contract is **automatically paused** — `cast_vote`, `create_proposal`, and `finalise` are blocked for all participants until admin review.
3. The triggering vote is **not recorded** — the voter's cast is rejected with `ContractPaused`.
4. The admin must call `unpause()` explicitly after reviewing the situation.

### Pause Behaviour

| Operation | Blocked when paused |
|-----------|---------------------|
| `cast_vote` | ✓ |
| `create_proposal` | ✓ |
| `finalise` | ✓ |
| `execute`, `cancel` | ✗ (admin can still finalize terminal actions) |
| `unpause` | ✗ (admin unblocks the contract) |

### Example

```
total_supply = 1,000,000,000 VOTE
concentration_threshold_bps = 5000  (50%)

Voter A holds 600,000,000 VOTE (60% of supply)
Voter A calls cast_vote(...)

  → 600_000_000 * 10_000 = 6_000_000_000_000
  → 5000 * 1_000_000_000 = 5_000_000_000_000
  → 6T > 5T → TRIGGERED

  concentration_alert emitted
  contract auto-paused
  cast_vote returns Err(ContractPaused)

Admin reviews, calls unpause() to resume normal voting.
```

### Disabling the Circuit Breaker

Set `concentration_threshold_bps = 0` at initialization. No concentration check is performed and no auto-pause occurs regardless of voter weight.

---

## Voter Cap: `MAX_VOTER_COUNT`

Each proposal accepts votes from at most `MAX_VOTER_COUNT = 10_000` distinct voters. The cap counts **unique voters** (addresses), not vote weight, and applies per proposal.

### Behaviour at the Cap

| Situation | Result |
|-----------|--------|
| New voter votes while `voter_count < 10_000` (e.g. the 10,000th voter, count 9999 → 10000) | Vote is recorded; `voter_count` increments |
| New voter votes while `voter_count == 10_000` | Rejected with `Err(MaxVotersReached)`; no vote is recorded |
| Existing voter re-votes | Rejected with the usual duplicate-vote error (each address votes once) |

- Reaching the cap does **not** close the proposal: it stays **Active** until `end_time`, and `finalise()` remains callable as normal.
- The rejected vote does not modify `votes_yes`, `votes_no`, `votes_abstain`, or `voter_count`.
- The cap is a safety bound on per-proposal storage growth; it is independent of quorum and of the concentration circuit breaker.

### Finalization After the Cap

`finalise()` uses **only the votes recorded before the cap was reached** — the 10,000 accepted votes. Any vote attempt that returned `MaxVotersReached` is ignored when computing quorum and the Yes/No outcome:

```
total_votes = votes_yes + votes_no + votes_abstain   // from accepted votes only
Pass  if total_votes >= proposal.quorum AND votes_yes > votes_no
Reject otherwise
```

A proposal that reached the voter cap can therefore still Pass or be Rejected based on the votes already recorded; no new votes are needed (or accepted) to finalise it.

---

## Related Docs

- [`lifecycle.md`](./lifecycle.md) — state machine quick reference
- [`storage.md`](./storage.md) — on-chain data structures
- [`errors.md`](./errors.md) — error codes and meanings
- [`README.md`](../README.md) — contract function signatures
