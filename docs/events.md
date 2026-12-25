# On-Chain Event Schema

Both CosmosVote contracts emit Soroban events on every state transition. This document is the authoritative reference for off-chain indexers, explorers, and frontend consumers.

> **Maintenance requirement:** Whenever a new event is added to `contracts/governance/src/events.rs` (or the treasury/token contracts), this document **must** be updated in the same pull request. See `CONTRIBUTING.md` for the enforcement policy.

## Encoding

Soroban events are published via `env.events().publish(topics, data)`.

- **Topics** — a tuple of `Symbol` values, always `(contract_tag, event_tag)`.
- **Data** — a tuple (or scalar) of typed values encoded as XDR `ScVal`.
- **Addresses** — `ScVal::Address` (Stellar `G…` or contract `C…` strkey).
- **Integers** — `i128` encoded as `ScVal::I128`, `u64` as `ScVal::U64`, `u32` as `ScVal::U32`.
- **Strings** — `ScVal::String`.
- **Optionals** — `ScVal::Void` for `None`, otherwise the inner value encoded as usual (e.g. `Some("text")` → `ScVal::String`, `Some(123)` → `ScVal::U32`).
- **Booleans** — `ScVal::Bool`.
- **Enums** — `ScVal::Vec` with a single `ScVal::Symbol` discriminant (e.g., `["Yes"]`).

### XDR notation used below

XDR examples are written in the compact `ScVal` constructor notation used by the
Stellar SDKs (`scvSymbol`, `scvU64`, `scvI128`, `scvAddress`, `scvString`,
`scvBool`, `scvVec`, `scvVoid`). `scvI128` takes a `(hi, lo)` pair of `i64`/`u64`
halves; for values that fit in 64 bits the high half is `0`.

---

## Governance Contract

Contract tag: **`gov`**

### `initialized`

Emitted once when the governance contract is first set up (`initialize`).

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"gov"` |
| event_tag | 1 | Symbol | `"init"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| admin | 0 | Address | Initial admin address |
| token | 1 | Address | Governance token contract address |

```text
topics: [scvSymbol("gov"), scvSymbol("init")]
data:   [scvAddress(GABC...ADMIN), scvAddress(CABC...TOKEN)]
```

```json
{
  "topics": ["gov", "init"],
  "data": ["GABC...ADMIN", "CABC...TOKEN"]
}
```

---

### `proposal_created`

Emitted when a new proposal is submitted (`create_proposal`).

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"gov"` |
| event_tag | 1 | Symbol | `"created"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| id | 0 | u64 | Monotonically increasing proposal ID |
| proposer | 1 | Address | Address that created the proposal |
| title | 2 | String | Proposal title (1–128 chars) |
| quorum | 3 | i128 | Minimum votes required for validity |
| end_time | 4 | u64 | Unix timestamp when voting closes |

```text
topics: [scvSymbol("gov"), scvSymbol("created")]
data:   [scvU64(1), scvAddress(GABC...PROPOSER), scvString("Increase treasury allocation"),
         scvI128(0, 1000000), scvU64(1748700000)]
```

```json
{
  "topics": ["gov", "created"],
  "data": [1, "GABC...PROPOSER", "Increase treasury allocation", 1000000, 1748700000]
}
```

---

### `vote_cast`

Emitted each time an address casts a vote (`vote`).

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"gov"` |
| event_tag | 1 | Symbol | `"voted"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| proposal_id | 0 | u64 | Target proposal ID |
| voter | 1 | Address | Voter's address |
| vote | 2 | Enum | `"Yes"` \| `"No"` \| `"Abstain"` |
| weight | 3 | i128 | Token balance used as vote weight |

```text
topics: [scvSymbol("gov"), scvSymbol("voted")]
data:   [scvU64(1), scvAddress(GABC...VOTER), scvVec([scvSymbol("Yes")]), scvI128(0, 5000000)]
```

```json
{
  "topics": ["gov", "voted"],
  "data": [1, "GABC...VOTER", ["Yes"], 5000000]
}
```

---

### `proposal_finalized`

Emitted when a proposal's voting period ends and its outcome is recorded (`finalize_proposal`).

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"gov"` |
| event_tag | 1 | Symbol | `"final"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| proposal_id | 0 | u64 | Finalized proposal ID |
| state | 1 | Enum | `"Passed"` \| `"Rejected"` |

```text
topics: [scvSymbol("gov"), scvSymbol("final")]
data:   [scvU64(1), scvVec([scvSymbol("Passed")])]
```

```json
{
  "topics": ["gov", "final"],
  "data": [1, ["Passed"]]
}
```

---

### `proposal_executed`

Emitted when a passed proposal is executed by the admin (`execute_proposal`).

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"gov"` |
| event_tag | 1 | Symbol | `"exec"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| proposal_id | 0 | u64 | Executed proposal ID |
| admin | 1 | Address | Admin that triggered execution |

```text
topics: [scvSymbol("gov"), scvSymbol("exec")]
data:   [scvU64(1), scvAddress(GABC...ADMIN)]
```

```json
{
  "topics": ["gov", "exec"],
  "data": [1, "GABC...ADMIN"]
}
```

---

### `proposal_cancelled`

Emitted when the admin cancels an active proposal (`cancel_proposal`).

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"gov"` |
| event_tag | 1 | Symbol | `"cancel"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| proposal_id | 0 | u64 | Cancelled proposal ID |
| admin | 1 | Address | Admin that cancelled |
| voter_count | 2 | u32 | Number of votes cast at time of cancellation |
| reason | 3 | Option\<String\> | Cancellation reason; `None` encodes as `ScVal::Void`, `Some(s)` as `ScVal::String` |

The `reason` field is always present in the payload. When no reason was supplied
to `cancel()`, it is encoded as `ScVal::Void` (JSON `null`). Off-chain indexers
should treat `null` as "no reason provided".

```text
topics: [scvSymbol("gov"), scvSymbol("cancel")]
data:   [scvU64(1), scvAddress(GABC...ADMIN), scvU32(42), scvString("Duplicate proposal")]
```

```json
{
  "topics": ["gov", "cancel"],
  "data": [1, "GABC...ADMIN", 42, "Duplicate proposal"]
}
```

```text
topics: [scvSymbol("gov"), scvSymbol("cancel")]
data:   [scvU64(2), scvAddress(GABC...ADMIN), scvU32(0), scvVoid()]
```

```json
{
  "topics": ["gov", "cancel"],
  "data": [2, "GABC...ADMIN", 0, null]
}
```

---

### `proposal_extended`

Emitted when the admin extends the voting deadline of an active proposal
(`extend_proposal`). The payload records both the previous and the new
`end_time` so indexers can reconstruct the full timeline of a proposal.

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"gov"` |
| event_tag | 1 | Symbol | `"extend"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| proposal_id | 0 | u64 | Extended proposal ID |
| old_end_time | 1 | u64 | Previous voting deadline (Unix timestamp) |
| new_end_time | 2 | u64 | New voting deadline (Unix timestamp) |

```text
topics: [scvSymbol("gov"), scvSymbol("extend")]
data:   [scvU64(1), scvU64(1748700000), scvU64(1749300000)]
```

```json
{
  "topics": ["gov", "extend"],
  "data": [1, 1748700000, 1749300000]
}
```

---

### `quorum_updated`

Emitted when the quorum threshold for a proposal is changed (`set_quorum`).

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"gov"` |
| event_tag | 1 | Symbol | `"quorum"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| proposal_id | 0 | u64 | Affected proposal ID |
| old_quorum | 1 | i128 | Previous quorum value |
| new_quorum | 2 | i128 | Updated quorum value |

```text
topics: [scvSymbol("gov"), scvSymbol("quorum")]
data:   [scvU64(1), scvI128(0, 1000000), scvI128(0, 2000000)]
```

```json
{
  "topics": ["gov", "quorum"],
  "data": [1, 1000000, 2000000]
}
```

---

### `restrict_admin_vote_updated`

Emitted when the admin changes the `restrict_admin_vote` policy via
`set_restrict_admin_vote(admin, value)`. The flag controls whether the admin
address is permitted to cast votes.

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"gov"` |
| event_tag | 1 | Symbol | `"restrict"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| admin | 0 | Address | Admin that updated the flag |
| old_value | 1 | bool | Previous value of `restrict_admin_vote` |
| new_value | 2 | bool | New value of `restrict_admin_vote` |

```text
topics: [scvSymbol("gov"), scvSymbol("restrict")]
data:   [scvAddress(GABC...ADMIN), scvBool(false), scvBool(true)]
```

```json
{
  "topics": ["gov", "restrict"],
  "data": ["GABC...ADMIN", false, true]
}
```

---

### `voting_token_updated`

Emitted when the admin points the governance contract at a new governance
token contract (`set_voting_token`).

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"gov"` |
| event_tag | 1 | Symbol | `"token"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| old_token | 0 | Address | Previous governance token contract |
| new_token | 1 | Address | New governance token contract |
| admin | 2 | Address | Admin that performed the update |

```text
topics: [scvSymbol("gov"), scvSymbol("token")]
data:   [scvAddress(CABC...OLD), scvAddress(CABC...NEW), scvAddress(GABC...ADMIN)]
```

```json
{
  "topics": ["gov", "token"],
  "data": ["CABC...OLD", "CABC...NEW", "GABC...ADMIN"]
}
```

---

### `admin_transfer_proposed`

Emitted when the current admin nominates a pending admin via `propose_admin`
(the first step of the two-step admin transfer). The payload includes the
ledger timestamp so off-chain monitors can order transfers without relying on
ledger sequence alone.

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"gov"` |
| event_tag | 1 | Symbol | `"propose"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| current_admin | 0 | Address | Existing admin initiating the transfer |
| pending_admin | 1 | Address | Nominated successor |
| timestamp | 2 | u64 | Ledger timestamp when the transfer was initiated |

```text
topics: [scvSymbol("gov"), scvSymbol("propose")]
data:   [scvAddress(GABC...OLD), scvAddress(GABC...NEW), scvU64(1700000000)]
```

```json
{
  "topics": ["gov", "propose"],
  "data": ["GABC...OLD", "GABC...NEW", 1700000000]
}
```

---

### `admin_transfer_accepted`

Emitted when the pending admin calls `accept_admin` and the transfer completes
(the second and final step of the two-step admin transfer).

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"gov"` |
| event_tag | 1 | Symbol | `"accept"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| previous_admin | 0 | Address | Former admin |
| new_admin | 1 | Address | New admin that accepted |
| timestamp | 2 | u64 | Ledger timestamp when the transfer was accepted |

```text
topics: [scvSymbol("gov"), scvSymbol("accept")]
data:   [scvAddress(GABC...OLD), scvAddress(GABC...NEW), scvU64(1700003600)]
```

```json
{
  "topics": ["gov", "accept"],
  "data": ["GABC...OLD", "GABC...NEW", 1700003600]
}
```

---

### `admin_transferred` (direct)

Emitted on an immediate (single-step) admin transfer (`transfer_admin`).

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"gov"` |
| event_tag | 1 | Symbol | `"admin"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| old_admin | 0 | Address | Previous admin |
| new_admin | 1 | Address | New admin |

```text
topics: [scvSymbol("gov"), scvSymbol("admin")]
data:   [scvAddress(GABC...OLD), scvAddress(GABC...NEW)]
```

```json
{
  "topics": ["gov", "admin"],
  "data": ["GABC...OLD", "GABC...NEW"]
}
```

---

### `ContractPaused`

Emitted when the admin pauses the contract (`pause`). The payload is the
`ContractPaused { admin }` struct, encoded as a single-field tuple.

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"gov"` |
| event_tag | 1 | Symbol | `"paused"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| admin | 0 | Address | Admin that paused the contract |

```text
topics: [scvSymbol("gov"), scvSymbol("paused")]
data:   [scvAddress(GABC...ADMIN)]
```

```json
{
  "topics": ["gov", "paused"],
  "data": ["GABC...ADMIN"]
}
```

---

### `ContractUnpaused`

Emitted when the admin resumes the contract (`unpause`). The payload is the
`ContractUnpaused { admin }` struct, encoded as a single-field tuple.

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"gov"` |
| event_tag | 1 | Symbol | `"unpause"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| admin | 0 | Address | Admin that unpaused the contract |

```text
topics: [scvSymbol("gov"), scvSymbol("unpause")]
data:   [scvAddress(GABC...ADMIN)]
```

```json
{
  "topics": ["gov", "unpause"],
  "data": ["GABC...ADMIN"]
}
```

---

### `proposal_cooldown_updated`

Emitted when the admin changes the proposal cooldown period (`set_proposal_cooldown`).

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"gov"` |
| event_tag | 1 | Symbol | `"cooldown"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| admin | 0 | Address | Admin that updated the cooldown |
| old_value | 1 | u64 | Previous cooldown (in ledgers) |
| new_value | 2 | u64 | Updated cooldown (in ledgers) |

```text
topics: [scvSymbol("gov"), scvSymbol("cooldown")]
data:   [scvAddress(GABC...ADMIN), scvU64(100), scvU64(250)]
```

```json
{
  "topics": ["gov", "cooldown"],
  "data": ["GABC...ADMIN", 100, 250]
}
```

---

## Treasury Contract

Contract tag: **`treasury`**

### `disbursed`

Emitted on every `disburse` call, recording the funds sent to a recipient.

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"treasury"` |
| event_tag | 1 | Symbol | `"disbursed"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| recipient | 0 | Address | Address receiving the disbursement |
| amount | 1 | i128 | Amount disbursed |
| asset | 2 | Enum | Asset disbursed (e.g. `"Native"` \| `"Token"`) |
| proposal_id | 3 | u64 | Proposal that authorized the disbursement |

```text
topics: [scvSymbol("treasury"), scvSymbol("disbursed")]
data:   [scvAddress(GABC...RECIPIENT), scvI128(0, 500000),
         scvVec([scvSymbol("Native")]), scvU64(7)]
```

```json
{
  "topics": ["treasury", "disbursed"],
  "data": ["GABC...RECIPIENT", 500000, ["Native"], 7]
}
```

---

## Token Contract

Contract tag: **`token`**

### `initialized`

Emitted once when the token contract is deployed and configured (`initialize`).

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"token"` |
| event_tag | 1 | Symbol | `"init"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| admin | 0 | Address | Admin / initial supply recipient |
| supply | 1 | i128 | Total tokens minted at init |

```text
topics: [scvSymbol("token"), scvSymbol("init")]
data:   [scvAddress(GABC...ADMIN), scvI128(0, 1000000000)]
```

```json
{
  "topics": ["token", "init"],
  "data": ["GABC...ADMIN", 1000000000]
}
```

---

### `transfer`

Emitted on every token transfer (including `transfer_from`).

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"token"` |
| event_tag | 1 | Symbol | `"xfer"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| from | 0 | Address | Sender |
| to | 1 | Address | Recipient |
| amount | 2 | i128 | Token amount transferred |

```text
topics: [scvSymbol("token"), scvSymbol("xfer")]
data:   [scvAddress(GABC...FROM), scvAddress(GABC...TO), scvI128(0, 500000)]
```

```json
{
  "topics": ["token", "xfer"],
  "data": ["GABC...FROM", "GABC...TO", 500000]
}
```

---

### `approval`

Emitted when a spender allowance is set via `approve(owner, spender, amount, expiry_ledger)`.

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"token"` |
| event_tag | 1 | Symbol | `"approve"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| owner | 0 | Address | Token owner granting allowance |
| spender | 1 | Address | Approved spender |
| amount | 2 | i128 | Approved amount |
| expiry_ledger | 3 | Option\<u32\> | Ledger sequence at which the allowance expires; `None` encodes as `ScVal::Void`, `Some(n)` as `ScVal::U32` |

The `expiry_ledger` field is always present in the payload. When no expiry was
supplied, it is encoded as `ScVal::Void` (JSON `null`), meaning the allowance
does not expire. Once `env.ledger().sequence()` reaches `expiry_ledger`, the
allowance is treated as zero by `transfer_from`.

```text
topics: [scvSymbol("token"), scvSymbol("approve")]
data:   [scvAddress(GABC...OWNER), scvAddress(GABC...SPENDER),
         scvI128(0, 100000), scvU32(1234567)]
```

```json
{
  "topics": ["token", "approve"],
  "data": ["GABC...OWNER", "GABC...SPENDER", 100000, 1234567]
}
```

```text
topics: [scvSymbol("token"), scvSymbol("approve")]
data:   [scvAddress(GABC...OWNER), scvAddress(GABC...SPENDER),
         scvI128(0, 100000), scvVoid()]
```

```json
{
  "topics": ["token", "approve"],
  "data": ["GABC...OWNER", "GABC...SPENDER", 100000, null]
}
```

---

### `minted`

Emitted when the admin mints new tokens (`mint`).

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"token"` |
| event_tag | 1 | Symbol | `"mint"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| admin | 0 | Address | Admin that minted |
| to | 1 | Address | Recipient of minted tokens |
| amount | 2 | i128 | Amount minted |

```text
topics: [scvSymbol("token"), scvSymbol("mint")]
data:   [scvAddress(GABC...ADMIN), scvAddress(GABC...RECIPIENT), scvI128(0, 250000)]
```

```json
{
  "topics": ["token", "mint"],
  "data": ["GABC...ADMIN", "GABC...RECIPIENT", 250000]
}
```

---

### `burned`

Emitted when tokens are burned (by admin via `burn` or by owner via `burn_self`).

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"token"` |
| event_tag | 1 | Symbol | `"burn"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| admin | 0 | Address | Admin (or owner for `burn_self`) |
| from | 1 | Address | Account tokens are burned from |
| amount | 2 | i128 | Amount burned |

```text
topics: [scvSymbol("token"), scvSymbol("burn")]
data:   [scvAddress(GABC...ADMIN), scvAddress(GABC...FROM), scvI128(0, 100000)]
```

```json
{
  "topics": ["token", "burn"],
  "data": ["GABC...ADMIN", "GABC...FROM", 100000]
}
```

---

### `admin_transferred`

Emitted when the token admin is changed (`transfer_admin`).

| Field | Topic index | Type | Description |
|-------|-------------|------|-------------|
| contract_tag | 0 | Symbol | `"token"` |
| event_tag | 1 | Symbol | `"admin"` |

| Field | Data index | Type | Description |
|-------|------------|------|-------------|
| old_admin | 0 | Address | Previous admin |
| new_admin | 1 | Address | New admin |

```text
topics: [scvSymbol("token"), scvSymbol("admin")]
data:   [scvAddress(GABC...OLD), scvAddress(GABC...NEW)]
```

```json
{
  "topics": ["token", "admin"],
  "data": ["GABC...OLD", "GABC...NEW"]
}
```

---

## Quick Reference

| Contract | Event | Topics | Data fields |
|----------|-------|--------|-------------|
| gov | initialized | `gov`, `init` | admin, token |
| gov | proposal_created | `gov`, `created` | id, proposer, title, quorum, end_time |
| gov | vote_cast | `gov`, `voted` | proposal_id, voter, vote, weight |
| gov | proposal_finalized | `gov`, `final` | proposal_id, state |
| gov | proposal_executed | `gov`, `exec` | proposal_id, admin |
| gov | proposal_cancelled | `gov`, `cancel` | proposal_id, admin, voter_count, reason (Option\<String\>) |
| gov | proposal_extended | `gov`, `extend` | proposal_id, old_end_time, new_end_time |
| gov | quorum_updated | `gov`, `quorum` | proposal_id, old_quorum, new_quorum |
| gov | restrict_admin_vote_updated | `gov`, `restrict` | admin, old_value, new_value |
| gov | voting_token_updated | `gov`, `token` | old_token, new_token, admin |
| gov | admin_transfer_proposed | `gov`, `propose` | current_admin, pending_admin, timestamp |
| gov | admin_transfer_accepted | `gov`, `accept` | previous_admin, new_admin, timestamp |
| gov | admin_transferred | `gov`, `admin` | old_admin, new_admin |
| gov | paused | `gov`, `paused` | admin |
| gov | unpaused | `gov`, `unpause` | admin |
| gov | proposal_cooldown_updated | `gov`, `cooldown` | admin, old_value, new_value |
| treasury | disbursed | `treasury`, `disbursed` | recipient, amount, asset, proposal_id |
| token | initialized | `token`, `init` | admin, supply |
| token | transfer | `token`, `xfer` | from, to, amount |
| token | approval | `token`, `approve` | owner, spender, amount, expiry_ledger (Option\<u32\>) |
| token | minted | `token`, `mint` | admin, to, amount |
| token | burned | `token`, `burn` | admin, from, amount |
| token | admin_transferred | `token`, `admin` | old_admin, new_admin |