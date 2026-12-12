# Getting Falcon its ERS access key

Falcon reads `card-swipe` only through ERS, with the key of an approved **CONSUMER** registration. Without one it
runs, says "no ERS key" and reads nothing.

1. Open ERS (kind: `make port-forward` in the ERS repo, http://localhost:8198) and sign in.
2. **Request access**: application `falcon`, event `card-swipe`, a version (v1 is what EDS's generator writes; v2
   adds `holderName` and `cardNetwork`), direction **CONSUMER**, the fields Falcon shows
   (`cardNumber`, `merchant`, `amount`, `currency`, plus any others you want to see) and a purpose.
3. An ERS **admin approves** it.
4. On the registration, **issue the key**. ERS shows it once (`ers_…`); it stores only a hash.
5. Give it to Falcon:
   - kind: `make ers-key` (asks for it without echoing, saves the Secret `falcon-ers-key`, restarts Falcon)
   - local: `ERS_KEY=ers_… make backend`

ERS then keeps a consumer group `ers.falcon.<registration id>` and hands each event out once. Falcon in kind and a
local Falcon with the same key share that stream (each event goes to one of them), and both write to the same
database, so nothing is missed.

## What Falcon does with the fields

- Fields the registration marks **sensitive** are masked before they are stored: numbers keep their last 4 digits
  (`•••• 1111`), text keeps the initials (`A. V. •••`). `FALCON_MASK_SENSITIVE=false` turns this off.
- The dashboard uses `merchant`, `amount` and `currency` when they are part of the registration; without them those
  panels stay empty.

## When it stops

| ERS answer | Meaning | What to do |
|---|---|---|
| 401 | The key is unknown, replaced or revoked | Issue a new key in ERS, then `make ers-key` |
| 403 | The key is not a CONSUMER registration | Request a CONSUMER registration |
| 503 | ERS's consumer for the registration is not running (just approved, or Kafka is down) | Wait; Falcon retries every 5 s |
