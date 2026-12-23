import type { AboutContent } from './About'

export const ABOUT: AboutContent = {
  app: 'Falcon',
  tagline: 'the card-swipe consumer at the end of the chain',
  intro:
    'EDS validates every swipe and publishes the approved ones; Falcon reads them straight from Kafka with the access ERS granted, keeps only the fields it was approved for (sensitive ones masked), stores each swipe once in its own database, and commits to Kafka only after storing. It is also a worked example of how a downstream app joins the chain.',
  diagramTitle: 'How swipes reach Falcon',
  nodes: [
    { id: 'eds', col: 0, row: 1, title: 'EDS', sub: 'approves swipes', tone: 'violet' },
    { id: 'kafka', col: 1, row: 1, title: 'Kafka', sub: 'card-swipes-approved', tone: 'sky' },
    { id: 'falcon', col: 2, row: 1, title: 'Falcon', sub: 'KafkaJS consumer', tone: 'accent' },
    { id: 'ers', col: 2, row: 0, title: 'ERS', sub: 'registration + key', tone: 'warn' },
    { id: 'db', col: 1, row: 2, title: 'PostgreSQL', sub: 'swipes (PGaas)', tone: 'muted' },
    { id: 'you', col: 2, row: 2, title: 'You', sub: 'password or Heimdall', tone: 'ok' },
  ],
  steps: [
    { from: 'eds', to: 'kafka', label: 'publishes approved', detail: 'card-swipe-approved v1' },
    { from: 'falcon', to: 'ers', label: 'topic, group, fields?', detail: 'GET /api/v1/registration, 1/min' },
    { from: 'kafka', to: 'falcon', lane: -1, label: 'reads in ERS’s group', detail: 'ers.falcon-application.<id>' },
    { from: 'falcon', to: 'db', lane: -1, route: 'vv', label: 'stores each swipe once', detail: 'approved fields, masked', at: { x: 640, y: 282, anchor: 'end' } },
    { from: 'falcon', to: 'kafka', lane: 1, label: 'commits after storing', detail: 'a crash loses nothing' },
    { from: 'you', to: 'falcon', lane: 1, label: 'sign in, see swipes', detail: 'dashboard, spending, events' },
  ],
  stepsTitle: 'Run Falcon (or your own consumer) in four steps',
  cards: [
    {
      title: 'Request access in ERS',
      body: 'Application `falcon-application`, event `card-swipe-approved` v1, Consume, through Kafka direct, with the fields to show: `swipeId`, `cardLast4`, `merchant`, `merchantCategory`, `amount`, `currency`.',
      note: 'Keep `swipeId`: Falcon stores each swipe once by it.',
    },
    {
      title: 'Get it approved and issue the key',
      body: 'An ERS admin approves; then issue the key on the registration. ERS shows it once (`ers_…`) and keeps only a hash.',
    },
    {
      title: 'Give the key to Falcon',
      body: 'Without a key Falcon runs, says "no ERS key" and reads nothing.',
      code: '# kind: save it as ERS_KEY in Vault Manager (application falcon, dev), then\nkubectl -n product-dev rollout restart deploy/falcon\n\n# local:\nERS_KEY=ers_… FALCON_KAFKA_BROKERS=localhost:19092 make backend',
    },
    {
      title: 'Sign in',
      body: 'With a Falcon password (username or email) or Sign in with Heimdall. The dashboard shows swipes over time, top merchants, amounts, producers and every swipe.',
    },
  ],
  codeTitle: 'Build your own consumer like Falcon',
  stacks: [
    {
      name: 'Ask ERS first',
      hint: 'At start-up and every minute; stop reading on `401`.',
      code: "const reg = await fetch(`${ERS_URL}/api/v1/registration`, {\n  headers: { Authorization: `Bearer ${process.env.ERS_KEY}` } }).then((r) => r.json())\n// reg.bootstrapServers, reg.topic, reg.consumerGroup, reg.fields",
    },
    {
      name: 'Read, store, then commit',
      hint: 'KafkaJS in the group ERS names, committing only after the database transaction:',
      code: "const consumer = kafka.consumer({ groupId: reg.consumerGroup })\nawait consumer.subscribe({ topic: reg.topic })\nawait consumer.run({ autoCommit: false, eachBatch: async ({ batch }) => {\n  const rows = batch.messages.map((m) => pick(JSON.parse(m.value), reg.fields))\n  await db.insertIgnoringDuplicates(rows)          // by swipeId\n  await consumer.commitOffsets([{ topic: batch.topic, partition: batch.partition,\n    offset: String(Number(batch.lastOffset()) + 1) }])\n} })",
    },
  ],
  talks: [
    ['EDS → Kafka', '`card-swipe-approved` v1 on `card-swipes-approved`', 'per approved swipe', 'EDS’s own ERS producer registration'],
    ['Falcon → ERS', '`GET /api/v1/registration`', 'at start-up and every minute, never per event', '`Authorization: Bearer ers_…`'],
    ['Falcon → Kafka', 'reads in `ers.falcon-application.<id>`, commits after storing', 'continuously', 'approval honoured by Falcon; unapproved fields dropped'],
    ['Falcon → PostgreSQL', 'one row per swipe, only approved fields', 'per batch', 'its own database from PGaas; sensitive fields masked'],
    ['You → Falcon', 'sign in, dashboards', 'any time', 'Falcon password or Sign in with Heimdall'],
  ],
  foot: 'Falcon in kind and a local Falcon with the same key are two members of one group: each partition goes to one of them. Details: `docs/ers-registration.md` · `docs/heimdall.md`.',
}
