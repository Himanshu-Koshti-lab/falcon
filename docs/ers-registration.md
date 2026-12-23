# Getting Falcon its ERS access key

Falcon reads the swipes EDS approved, `card-swipe-approved` on topic `card-swipes-approved`, **straight from Kafka**.
ERS decides whether it may: Falcon needs the key of an approved **CONSUMER** registration with delivery
**Kafka direct**. Without one it runs, says "no ERS key" and reads nothing.

1. Open ERS (kind: `make port-forward` in the ERS repo, http://localhost:8198) and sign in.
2. **Request access**: application `falcon-application`, event `card-swipe-approved` v1, *It will* **Consume**,
   *Through* **Kafka direct**, the fields Falcon shows (`swipeId`, `cardLast4`, `merchant`, `merchantCategory`, `amount`,
   `currency`, plus any others you want to see) and a purpose. Keep `swipeId`: Falcon stores each swipe once by it.
3. An ERS **admin approves** it.
4. On the registration, **issue the key**. ERS shows it once (`ers_…`); it stores only a hash.
5. Give it to Falcon:
   - kind: save it as `ERS_KEY` in Vault Manager (application `falcon`, dev), then
     `kubectl -n product-dev rollout restart deploy/falcon` ([vault.md](vault.md))
   - local: `ERS_KEY=ers_… FALCON_KAFKA_BROKERS=localhost:19092 make backend` (the Kafka address ERS hands out in
     kind only works inside the cluster)

## How it reads

- At start-up and every minute Falcon calls ERS `GET /api/v1/registration`. The answer names the Kafka bootstrap
  servers, the topic, the consumer group (`ers.falcon-application.<registration id>`) and the approved fields. ERS
  is never called per event.
- Falcon reads the topic with KafkaJS in that group. Each batch is cut down to the approved fields, sensitive ones
  masked, stored, and **only then committed**. ERS shows the group's members and lag on the registration.
- Falcon in kind and a local Falcon with the same key are two members of the same group: each partition goes to
  one of them, and both write to the same database.

## What Falcon does with the fields

- Only the approved fields are stored; anything else in the record is dropped.
- Fields the registration marks **sensitive** are masked before they are stored: numbers keep their last 4 digits
  (`•••• 1111`), text keeps the initials (`A. V. •••`). `FALCON_MASK_SENSITIVE=false` turns this off.
- The dashboard uses `cardLast4` (or `cardNumber`), `merchant`, `amount` and `currency` when they are part of the
  registration; without them those panels stay empty. It shows only the event Falcon is registered for now.
- The Spending view groups swipes by `merchantCategory` (the MCC). Without that field every swipe is
  *Uncategorized* and the view says so: request access again with it.

## Nothing is lost

- **Database down:** the batch is retried (1 s doubling to 30 s) without committing; the sidebar says *waiting for
  database*. Kafka keeps the records, so they are all stored once the database is back.
- **Falcon restarts or crashes:** what was not committed is read again; the events table is unique on the Kafka
  position and on `swipeId`, so nothing is stored twice.

## When it stops

| State | Meaning | What to do |
|---|---|---|
| revoked in ERS | ERS answered 401: the key is unknown, replaced or the registration revoked. Falcon left the group | Request access again, issue a key, update `ERS_KEY` in Vault Manager and restart Falcon |
| error: … DIRECT CONSUMER | The key is for an ERS-API or producer registration | Request a CONSUMER registration through Kafka direct |
| error: ERS unreachable | ERS did not answer | Nothing: Falcon keeps reading with the last approval and asks again |
