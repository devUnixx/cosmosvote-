# Contract State Inspection

_Relates to issue [#383](https://github.com/mercyJJ/cosmosvote/issues/383)._

---

## Overview

The `scripts/inspect-state.js` CLI tool lets developers query live CosmosVote
contract storage during testing and troubleshooting. It uses the Stellar CLI
(`stellar contract invoke`) to call read-only contract functions and prints
results in a readable table or raw JSON.

This document also documents how to read each contract storage key type
directly, using either the Stellar CLI or raw Soroban RPC calls, together with
the JSON schema you should expect for each key.

---

## Prerequisites

- Node.js 20+
- [Stellar CLI](https://developers.stellar.org/docs/tools/stellar-cli) installed and on `PATH`
- A running Soroban RPC endpoint (local, testnet, or mainnet)

---

## Setup

```bash
# From the repo root
cp .env.example .env
# Edit .env and set:
#   STELLAR_RPC_URL=https://soroban-testnet.stellar.org
#   GOVERNANCE_CONTRACT_ID=<your-contract-id>
```

Or pass values directly via flags (see below).

### Network and contract placeholders

Every example in this document uses the following shell variables so the same
commands work against **testnet** and a **local node**. Export them once per
shell session:

```bash
# --- Testnet ---
export RPC_URL="https://soroban-testnet.stellar.org"
export NETWORK="testnet"
export CONTRACT_ID="<your-contract-id>"

# --- Local node (e.g. `stellar container start local`) ---
# export RPC_URL="http://localhost:8000/soroban/rpc"
# export NETWORK="local"
# export CONTRACT_ID="<your-local-contract-id>"
```

The Stellar CLI examples pass `--rpc-url "$RPC_URL" --network "$NETWORK"` so
they resolve the correct network passphrase for either target. The Soroban RPC
examples use `$RPC_URL` directly and are network-agnostic.

---

## Storage key types

Contract storage is keyed by a `ScVal` map/vector. The sections below cover
each key type, its derivation, how to read it with the Stellar CLI and with
Soroban RPC, and the JSON schema of the returned value.

### 1. Governance config

**Key derivation:** singleton entry stored under the symbol key `Config`
(`ScVal::Symbol("Config")`). Read via the `get_config` view function.

**Stellar CLI:**

```bash
stellar contract invoke \
  --id "$CONTRACT_ID" \
  --rpc-url "$RPC_URL" \
  --network "$NETWORK" \
  -- get_config
```

**Soroban RPC (`getLedgerEntries`):**

```bash
curl -s "$RPC_URL" \
  -H 'Content-Type: application/json' \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "getLedgerEntries",
    "params": {
      "keys": ["<base64-xdr-ledger-key-for-Config>"]
    }
  }'
```

**JSON output schema:**

```json
{
  "admin": "G...",
  "voting_token": "G...",
  "paused": false,
  "proposal_count": 7,
  "min_proposal_balance": "0",
  "proposal_cooldown": 0,
  "restrict_admin_vote": false
}
```

| Field | Type | Description |
|-------|------|-------------|
| `admin` | string (address) | Contract admin address |
| `voting_token` | string (address) | Governance token contract |
| `paused` | boolean | Whether governance actions are paused |
| `proposal_count` | integer | Total proposals ever created |
| `min_proposal_balance` | string (i128) | Minimum token balance to propose |
| `proposal_cooldown` | integer (u64) | Seconds between proposals per account |
| `restrict_admin_vote` | boolean | Whether admin is barred from voting |

---

### 2. Proposal by ID

**Key derivation:** `ScVal::Vec([Symbol("Proposal"), U32(id)])`. Read via the
`get_proposal` view function.

**Stellar CLI:**

```bash
stellar contract invoke \
  --id "$CONTRACT_ID" \
  --rpc-url "$RPC_URL" \
  --network "$NETWORK" \
  -- get_proposal --id 3
```

**Soroban RPC (`getLedgerEntries`):**

```bash
curl -s "$RPC_URL" \
  -H 'Content-Type: application/json' \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "getLedgerEntries",
    "params": {
      "keys": ["<base64-xdr-ledger-key-for-Proposal-3>"]
    }
  }'
```

**JSON output schema:**

```json
{
  "id": 3,
  "title": "Increase quorum floor to 5%",
  "description": "Raise the minimum quorum from 1% to 5%...",
  "proposer": "G...",
  "state": "Active",
  "quorum": "5000000",
  "start_time": 1751000000,
  "end_time": 1751003600,
  "votes_yes": "3200000",
  "votes_no": "1100000",
  "votes_abstain": "500000",
  "voter_count": 12
}
```

| Field | Type | Description |
|-------|------|-------------|
| `id` | integer (u32) | Proposal ID |
| `title` | string | Proposal title |
| `description` | string | Proposal body |
| `proposer` | string (address) | Address that created the proposal |
| `state` | string enum | `Pending` \| `Active` \| `Defeated` \| `Succeeded` \| `Executed` \| `Cancelled` |
| `quorum` | string (i128) | Required quorum at snapshot |
| `start_time` | integer (u64) | Unix timestamp voting opens |
| `end_time` | integer (u64) | Unix timestamp voting closes |
| `votes_yes` | string (i128) | Total yes weight |
| `votes_no` | string (i128) | Total no weight |
| `votes_abstain` | string (i128) | Total abstain weight |
| `voter_count` | integer (u32) | Number of distinct voters |

---

### 3. Vote records

**Key derivation:** `ScVal::Vec([Symbol("Vote"), U32(proposal_id), Address(voter)])`.
Read via the `get_vote` view function (or `get_votes` for tallies).

**Stellar CLI:**

```bash
# Single voter's record on proposal 7
stellar contract invoke \
  --id "$CONTRACT_ID" \
  --rpc-url "$RPC_URL" \
  --network "$NETWORK" \
  -- get_vote --proposal_id 7 --voter GABC...1234

# Aggregate tallies for proposal 7
stellar contract invoke \
  --id "$CONTRACT_ID" \
  --rpc-url "$RPC_URL" \
  --network "$NETWORK" \
  -- get_votes --proposal_id 7
```

**Soroban RPC (`getLedgerEntries`):**

```bash
curl -s "$RPC_URL" \
  -H 'Content-Type: application/json' \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "getLedgerEntries",
    "params": {
      "keys": ["<base64-xdr-ledger-key-for-Vote-7-voter>"]
    }
  }'
```

**JSON output schema (single vote record):**

```json
{
  "proposal_id": 7,
  "voter": "GABC...1234",
  "choice": "Yes",
  "weight": "250000",
  "ledger": 1234567
}
```

| Field | Type | Description |
|-------|------|-------------|
| `proposal_id` | integer (u32) | Proposal the vote belongs to |
| `voter` | string (address) | Voter address |
| `choice` | string enum | `Yes` \| `No` \| `Abstain` |
| `weight` | string (i128) | Voting weight recorded at cast time |
| `ledger` | integer (u32) | Ledger sequence the vote was recorded in |

**JSON output schema (tallies via `get_votes`):**

```json
{
  "yes": "3200000",
  "no": "1100000",
  "abstain": "500000"
}
```

---

### 4. Delegation state

**Key derivation:** `ScVal::Vec([Symbol("Delegation"), Address(delegator)])`.
Read via the `get_delegation` view function.

**Stellar CLI:**

```bash
stellar contract invoke \
  --id "$CONTRACT_ID" \
  --rpc-url "$RPC_URL" \
  --network "$NETWORK" \
  -- get_delegation --delegator GABC...1234
```

**Soroban RPC (`getLedgerEntries`):**

```bash
curl -s "$RPC_URL" \
  -H 'Content-Type: application/json' \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "getLedgerEntries",
    "params": {
      "keys": ["<base64-xdr-ledger-key-for-Delegation-delegator>"]
    }
  }'
```

**JSON output schema:**

```json
{
  "delegator": "GABC...1234",
  "delegatee": "GDEF...5678",
  "weight": "1000000",
  "active": true
}
```

| Field | Type | Description |
|-------|------|-------------|
| `delegator` | string (address) | Address that delegated its weight |
| `delegatee` | string (address) | Address receiving the delegated weight |
| `weight` | string (i128) | Delegated voting weight |
| `active` | boolean | Whether the delegation is currently active |

---

## Maintenance note

> **Whenever a new storage key type is added to the contract, this document
> MUST be updated in the same pull request.** Add a new subsection under
> [Storage key types](#storage-key-types) containing:
>
> 1. The key derivation (`ScVal` shape).
> 2. A Stellar CLI example using the `$RPC_URL` / `$NETWORK` / `$CONTRACT_ID`
>    placeholders.
> 3. A Soroban RPC `getLedgerEntries` example.
> 4. The JSON output schema and a field table.
>
> Also update the `Commands` table below if the new key is exposed through
> `scripts/inspect-state.js`.
=======

---

## Usage

```
node scripts/inspect-state.js [command] [options]
```

### Commands

| Command | Description |
|---------|-------------|
| `config` | Show admin settings (admin address, paused state, quorum floor, etc.) |
| `proposals [--limit N]` | List last N proposals (default: 10) |
| `proposal <id>` | Show a single proposal in detail |
| `votes <id>` | Show vote tallies (yes / no / abstain) for a proposal |
| `all` | Show config + all proposals |

### Options

| Flag | Description | Default |
|------|-------------|---------|
| `--rpc-url <url>` | Soroban RPC endpoint | `STELLAR_RPC_URL` env or testnet |
| `--contract-id <id>` | Governance contract address | `GOVERNANCE_CONTRACT_ID` env |
| `--network <testnet\|mainnet>` | Network shorthand (sets default RPC URL) | `testnet` |
| `--limit N` | Number of proposals to fetch | `10` |
| `--json` | Output raw JSON instead of formatted text | off |

---

## Examples

```bash
# Show admin settings
node scripts/inspect-state.js config

# List last 5 proposals
node scripts/inspect-state.js proposals --limit 5

# Inspect proposal #3
node scripts/inspect-state.js proposal 3

# Check votes on proposal #7
node scripts/inspect-state.js votes 7

# Dump everything as JSON (useful for scripting)
node scripts/inspect-state.js all --json > state.json

# Point at a specific RPC and contract
node scripts/inspect-state.js config \
  --rpc-url https://soroban-testnet.stellar.org \
  --contract-id GABCDEF...
```

---

## Sample Output

```
=== Admin Settings ===
  Admin address       : GABC...1234
  Voting token        : GDEF...5678
  Paused              : false
  Proposal count      : 7
  Active proposals    : 2
  Min proposal balance: 0
  Proposal cooldown   : 0s
  Restrict admin vote : false

=== Proposals (7) ===

  Proposal #6
    Title       : Increase quorum floor to 5%
    State       : Active
    Proposer    : GABC...1234
    Quorum      : 5000000
    Votes Yes   : 3200000  No: 1100000  Abstain: 500000  Total: 4800000
    Voters      : 12
    Start/End   : 1751000000 / 1751003600
    Description : Raise the minimum quorum from 1% to 5% to ensure wider…
```

---

## Troubleshooting

**`GOVERNANCE_CONTRACT_ID is not set`**
Set it in `.env` or pass `--contract-id <id>`.

**`RPC call failed`**
Check that `STELLAR_RPC_URL` points to a live RPC node and the contract is
deployed on that network.

**`stellar: command not found`**
Install the Stellar CLI: https://developers.stellar.org/docs/tools/stellar-cli

**`getLedgerEntries` returns `null` for a key**
The key does not exist in storage (e.g. no vote record for that voter, or no
delegation set). Confirm the contract ID and network match the deployment you
are inspecting.
