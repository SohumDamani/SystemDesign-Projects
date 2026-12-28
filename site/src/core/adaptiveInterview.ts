import { parseHuman } from './format';

export const PRACTICE_SKILLS = [
  { id: 'capacity', title: 'Capacity estimation', lesson: 'estimation' },
  { id: 'cache', title: 'Cache behavior', lesson: 'cache' },
  { id: 'load', title: 'Load and overload', lesson: 'load-balancer' },
  { id: 'delivery', title: 'Retries and duplicate work', lesson: 'resilience' },
  { id: 'replication', title: 'Quorums and failover', lesson: 'replication' },
  { id: 'sharding', title: 'Shards and hot keys', lesson: 'sharding' },
] as const;

export type PracticeSkill = (typeof PRACTICE_SKILLS)[number]['id'];
export interface SkillProgress {
  level: number;
  verified: number;
  streak: number;
  attempts: number;
  lastContext?: number;
}
export interface PracticeTask {
  prompt: string;
  hint: string;
  explanation: string;
  unit?: string;
  expected?: number;
  choices?: { id: string; text: string }[];
  correctId?: string;
}
export interface PracticeAttempt {
  id: string;
  skill: PracticeSkill;
  level: number;
  variant: number;
  answer: string;
  reasoning: string;
  usedHint: boolean;
  correct: boolean;
  at: number;
}
export interface PracticePending {
  id: string;
  skill: PracticeSkill;
  level: number;
  variant: number;
  answer: string;
  reasoning: string;
  usedHint: boolean;
  result?: PracticeAttempt;
}
export interface PracticeStore {
  version: 1;
  progress: Partial<Record<PracticeSkill, SkillProgress>>;
  pending: PracticePending | null;
  history: PracticeAttempt[];
}
export const EMPTY_PRACTICE: PracticeStore = { version: 1, progress: {}, pending: null, history: [] };
export const CONTEXTS = ['a chat service', 'an online store', 'a booking service', 'a news feed'];

export function skillProgress(store: PracticeStore, skill: PracticeSkill): SkillProgress {
  return store.progress[skill] ?? { level: 1, verified: 0, streak: 0, attempts: 0 };
}

/** Finite, authored reasoning cases. Numbers, context, and option order vary independently. */
export function practiceTask(skill: PracticeSkill, level: number, variant: number): PracticeTask {
  const context = CONTEXTS[variant % CONTEXTS.length];
  const n = 2 + Math.floor(variant / CONTEXTS.length);
  const requests = 120 * n;
  const numeric = (prompt: string, expected: number, unit: string, hint: string, explanation: string): PracticeTask =>
    ({ prompt: `You are designing ${context}. ${prompt}`, expected, unit, hint, explanation });
  const choice = (prompt: string, correct: string, wrong: string[], hint: string, explanation: string): PracticeTask => {
    const options = [{ id: 'a', text: correct }, ...wrong.map((text, index) => ({ id: String.fromCharCode(98 + index), text }))];
    // IDs identify the conclusion, not its displayed position.
    const offset = (variant + level) % options.length;
    return {
      prompt: `You are designing ${context}. ${prompt}`,
      correctId: 'a', choices: [...options.slice(offset), ...options.slice(0, offset)], hint, explanation,
    };
  };

  switch (skill) {
    case 'capacity':
      if (level === 1) return numeric(
        `${86400 * n} requests arrive each day, spread evenly. What is the average request rate?`,
        n, 'requests per second', 'There are 86,400 seconds in a day.',
        `${86400 * n} ÷ 86,400 = ${n} requests per second. An average is only a starting point for sizing.`);
      if (level === 2) return numeric(
        `The average rate is ${requests} requests per second. Peak traffic is ${n} times the average. What peak rate must you plan for?`,
        requests * n, 'requests per second', 'Multiply the average rate by the peak multiplier.',
        `${requests} × ${n} = ${requests * n} requests per second. Use the peak when sizing capacity for bursts.`);
      if (level === 3) return numeric(
        `Keep ${n * 1000000} new records per day for 30 days. Each record is 500 bytes. Ignoring indexes and replicas, how many decimal GB are needed?`,
        n * 15, 'GB', 'Multiply records per day × days × bytes per record. One decimal GB is one billion bytes.',
        `${n * 1000000} × 30 × 500 ÷ 1,000,000,000 = ${n * 15} GB. Replication and indexes would add space.`);
      if (level === 4) return numeric(
        `Peak traffic is ${requests * 10} requests per second. Each server can sustain 400 requests per second, but your target is at most 60% utilization. How many servers are needed? Round up.`,
        Math.ceil(requests * 10 / 240), 'servers', 'Usable capacity per server is 400 × 0.6.',
        `Each server is budgeted for 240 requests per second. Round ${requests * 10} ÷ 240 up to ${Math.ceil(requests * 10 / 240)} servers.`);
      return numeric(
        `Peak traffic is ${requests * 10} requests per second, split evenly across two regions. A region must handle the entire load when the other fails. Each server has 300 requests per second of usable capacity. What minimum server count is needed in each region?`,
        Math.ceil(requests * 10 / 300), 'servers per region', 'Size each surviving region for the full peak, not half the peak.',
        `Each region must sustain ${requests * 10} requests per second alone. Round that rate divided by 300 up to ${Math.ceil(requests * 10 / 300)} servers per region.`);
    case 'cache':
      if (level <= 2) {
        const hit = level === 1 ? 50 : 80;
        return numeric(
          `${requests * 10} reads arrive per second. The cache serves ${hit}% of them. Each miss makes exactly one database read. What is the database read rate?`,
          requests * 10 * (100 - hit) / 100, 'database reads per second',
          'Only misses reach the database. Miss share = 100% minus hit share.',
          `${requests * 10} × ${100 - hit}% = ${requests * 10 * (100 - hit) / 100} database reads per second.`);
      }
      if (level === 3) return numeric(
        `${n * 20} concurrent requests miss on the same key before a refill finishes. Single-flight coalescing shares the one in-progress fetch. How many database reads are needed for this key?`,
        1, 'database reads', 'All waiting requests can share the first fetch.',
        'One request starts the database read. The others await that same result. This depends on coalescing all these requests under the same key.');
      if (level === 4) return choice(
        `The cache fails. Database capacity is ${requests} reads per second, but incoming traffic is ${requests * 4}. Which response protects the database?`,
        'Bound fallback traffic, shed excess load, and recover the cache.',
        ['Send every request to the database immediately.', 'Retry cache reads forever without a timeout.'],
        'The database cannot absorb all cache traffic.',
        'Bounded fallback prevents a cache outage from becoming a database outage. Some requests may be rejected or degraded during recovery.');
      return choice(
        'Inventory writes are confirmed by the primary database. A user must see their own latest write, but cache invalidation can be delayed. Which read path meets that requirement?',
        'Route that user’s read to the primary or a replica confirmed to contain their write.',
        ['Always serve the cached value until its TTL expires.', 'Pick a random replica and assume it is current.'],
        'The requirement concerns the version seen after a write.',
        'A primary read or a verified replication position gives read-your-writes behavior. TTL alone allows stale data.');
    case 'load':
      if (level === 1) return numeric(
        `Round robin splits ${requests * 3} requests per second evenly across three servers. The slowest server handles ${requests / 2} per second. How quickly does that server’s queue grow?`,
        requests / 2, 'requests per second of backlog', 'Queue growth = arrivals to that server minus its service capacity.',
        `That server receives ${requests} per second and serves ${requests / 2}. Its queue grows by ${requests / 2} per second, even if the other servers have spare capacity.`);
      if (level === 2) return numeric(
        `There are ${requests * 5} requests waiting. New arrivals stop and workers serve ${requests} requests per second in total. How long does the queue take to drain?`,
        5, 'seconds', 'Divide the number waiting by the total service rate.',
        `${requests * 5} ÷ ${requests} = 5 seconds, assuming the stated service rate stays constant.`);
      if (level === 3) return numeric(
        `A queue contains ${requests * 10} requests. New traffic is ${requests} per second and workers serve ${requests * 2} per second. How long does the backlog take to drain?`,
        10, 'seconds', 'The queue drains at service capacity minus new arrivals.',
        `Spare capacity is ${requests * 2} − ${requests} = ${requests} per second. ${requests * 10} ÷ ${requests} = 10 seconds.`);
      if (level === 4) return choice(
        'One server is much slower than the others. Requests differ in duration. Which routing signal can respond to this imbalance?',
        'Use active work or observed load, and exclude unhealthy servers.',
        ['Keep equal round-robin allocation regardless of load.', 'Route all new traffic to the slowest server to keep it busy.'],
        'Equal request counts do not imply equal work.',
        'Routing by active work or observed load can avoid the overloaded server. Health checks prevent routing to failed instances.');
      return choice(
        'Incoming traffic exceeds total capacity for a sustained period. The service has strict latency limits and no extra capacity is immediately available. What is a defensible response?',
        'Bound queue size, reject excess work, and preserve service for admitted requests.',
        ['Grow the queue without limit to avoid rejecting any request.', 'Retry every rejected request immediately several times.'],
        'Waiting indefinitely violates the latency requirement.',
        'Bounded admission controls latency and resource use under overload. Rejecting or degrading requests is an explicit availability tradeoff.');
    case 'delivery':
      if (level === 1) return choice(
        'A payment request times out. The first request may already have charged the customer. What should a retry reuse?',
        'The same operation’s idempotency key, checked against a durable result.',
        ['A new idempotency key for each retry.', 'No key, because timeouts mean the charge failed.'],
        'A timeout tells you that the caller lacks an answer, not that the operation failed.',
        'A durable idempotency record lets a retry retrieve the first outcome instead of creating another charge.');
      if (level === 2) return numeric(
        `${requests} original requests per second each make exactly two extra retries. What total request rate reaches the dependency?`,
        requests * 3, 'requests per second', 'Count the original attempt as well as both retries.',
        `${requests} × (1 + 2) = ${requests * 3} requests per second. Retries multiply dependency load.`);
      if (level === 3) return choice(
        'A worker performs a side effect, then crashes before acknowledging its queue message. The queue delivers it again. What handles this case?',
        'Make the side effect idempotent or atomically record the operation with its effect.',
        ['Assume the queue never redelivers a message.', 'Acknowledge before doing any work, accepting silent loss.'],
        'Consider what is durable at the instant of the crash.',
        'A redelivered message can repeat completed work. Durable deduplication must be coordinated with the side effect to close the crash gap.');
      if (level === 4) return choice(
        'Many clients retry together after a shared outage. Which combination reduces synchronized retry spikes?',
        'Bounded retries with exponential backoff, jitter, and an overall retry budget.',
        ['Unlimited immediate retries.', 'Give every client the same fixed retry interval forever.'],
        'Spreading retry times matters as well as limiting retry volume.',
        'Backoff lowers frequency, jitter spreads retries, and a budget caps their extra load. Timeouts and retry limits bound user waiting.');
      return choice(
        'A transfer spans two independent services. One reports success and the other times out. There is no cross-service transaction. What recovery design addresses the uncertain outcome?',
        'Persist operation state, retry idempotently, and reconcile or compensate from recorded outcomes.',
        ['Assume the timeout means nothing happened and start a new transfer.', 'Delete the operation record and ask the user to try again.'],
        'Both a repeated side effect and an unfinished operation need a recoverable record.',
        'A durable workflow tracks partial completion and uncertain outcomes. Idempotency, reconciliation, and domain-specific compensation handle retries without inventing a single atomic transaction.');
    case 'replication': {
      const nodes = 2 * n + 1;
      if (level === 1) return numeric(
        `A majority-based cluster has ${nodes} voters. How many votes form a majority?`,
        n + 1, 'votes', 'A majority is strictly more than half.',
        `floor(${nodes} ÷ 2) + 1 = ${n + 1} votes.`);
      if (level === 2) return numeric(
        `A healthy majority-based cluster starts with ${nodes} voters. What maximum number can fail while the remaining voters still form a majority?`,
        n, 'failed voters', 'Subtract the required majority from the original voter count.',
        `${nodes} − ${n + 1} = ${n} voters can fail. Network reachability and a viable leader also matter.`);
      if (level === 3) return choice(
        'A user writes through the leader, then reads from a lagging asynchronous replica. The application must show their own latest update. What should change?',
        'Read from the leader or wait for a replica to reach the user’s write position.',
        ['Keep using any replica and assume replication has finished.', 'Add more lagging replicas without changing read routing.'],
        'Adding copies does not establish how current a particular copy is.',
        'Routing by a known write position or using the leader enforces read-your-writes. A random follower can still be behind.');
      if (level === 4) return numeric(
        `A store has N=${nodes} replicas and acknowledges writes after W=${n + 1} copies. What minimum read quorum R guarantees R + W > N? This asks only about quorum overlap.`,
        n + 1, 'replicas', 'Rearrange the strict inequality, then choose the smallest integer.',
        `R > ${nodes} − ${n + 1}, so R = ${n + 1}. Overlap alone does not prove linearizability under concurrent writes and failures.`);
      return choice(
        'A network partition separates a consensus cluster into a majority and a minority. Which write policy preserves the single committed history?',
        'Allow only the current majority with a valid leader to commit writes.',
        ['Let both sides commit independently with the same authority.', 'Let the minority accept writes because it has fewer nodes to coordinate.'],
        'Two sides must not independently claim authority for conflicting committed writes.',
        'Majority-based consensus prevents a minority from committing new conflicting history. Minority users can lose write availability until connectivity returns.');
    }
    case 'sharding':
      if (level === 1) return numeric(
        `${requests * 8} writes per second are perfectly evenly distributed across 8 shards. What rate does each shard receive?`,
        requests, 'writes per second', 'Divide the total rate by the number of shards.',
        `${requests * 8} ÷ 8 = ${requests} writes per second per shard. The assumption of even distribution must be checked in real traffic.`);
      if (level === 2) return choice(
        'Keys increase with time and all new writes target the newest key range. Which option spreads these writes across existing shards?',
        'Hash a sufficiently diverse key, accepting that range scans may fan out.',
        ['Keep putting all new timestamps in the same final range.', 'Double the number of read replicas without changing write placement.'],
        'The bottleneck is where writes are routed.',
        'Hashing diverse keys spreads writes across shards. Range locality is weakened, so some range queries contact multiple shards.');
      if (level === 3) return numeric(
        `One user creates 40% of ${requests * 10} writes per second. Sharding uses only user ID, so all of this user’s writes land together. What minimum rate must that shard absorb from this user alone?`,
        requests * 4, 'writes per second', 'A hot user stays on one shard when user ID is the only shard key.',
        `${requests * 10} × 40% = ${requests * 4} writes per second. Adding shards does not split that user automatically.`);
      if (level === 4) return choice(
        'Every read fetches one conversation’s ordered messages. Which starting shard key keeps that access pattern local?',
        'Conversation ID, with a separate plan for exceptionally hot conversations.',
        ['A random shard for every individual message.', 'The current date alone, regardless of conversation.'],
        'Choose a key that groups the rows a request reads together.',
        'Conversation ID gives locality for the main query. A very hot conversation can still require bucketing or a different routing strategy.');
      return choice(
        'You must move data to a new shard layout while reads and writes continue. What makes the migration recoverable?',
        'Version routing, backfill and catch up writes, verify consistency, then cut over with a rollback plan.',
        ['Switch routing instantly and assume every row has already moved.', 'Delete old copies before checking the new layout.'],
        'Traffic during backfill can otherwise leave the new layout behind.',
        'A migration needs a way to capture ongoing changes, verify the destination, coordinate routing, and recover from a bad cutover.');
  }
}

export function nextPractice(store: PracticeStore, preferred?: PracticeSkill): PracticeStore {
  const skill = preferred ?? store.pending?.skill ?? PRACTICE_SKILLS[0].id;
  let target = skill;
  if (!preferred && skillProgress(store, skill).verified === 5) {
    target = PRACTICE_SKILLS.find((item) => skillProgress(store, item.id).verified < 5)?.id ?? skill;
  }
  const progress = skillProgress(store, target);
  return { ...store, pending: {
    id: crypto.randomUUID(), skill: target, level: progress.level, variant: progress.attempts,
    answer: '', reasoning: '', usedHint: false,
  } };
}

export function checkPractice(store: PracticeStore, now = Date.now()): PracticeStore {
  const pending = store.pending;
  if (!pending || pending.result) return store;
  const task = practiceTask(pending.skill, pending.level, pending.variant);
  const value = parseHuman(pending.answer);
  const correct = task.choices ? pending.answer === task.correctId
    : value !== null && task.expected !== undefined && Math.abs(value - task.expected) < 0.000001;
  const prior = skillProgress(store, pending.skill);
  const context = pending.variant % CONTEXTS.length;
  const independent = correct && !pending.usedHint;
  const streak = independent && prior.lastContext !== context ? prior.streak + 1 : 0;
  const passedLevel = streak >= 2;
  const level = correct ? Math.min(5, prior.level + (passedLevel ? 1 : 0)) : Math.max(1, prior.level - 1);
  const verified = passedLevel ? Math.max(prior.verified, pending.level)
    : correct ? prior.verified : Math.min(prior.verified, pending.level - 1);
  const result: PracticeAttempt = {
    ...pending, correct, at: now,
  };
  return {
    ...store,
    progress: { ...store.progress, [pending.skill]: {
      level, verified, streak: passedLevel ? 0 : streak, attempts: prior.attempts + 1,
      lastContext: independent ? context : undefined,
    } },
    pending: { ...pending, result },
    history: [result, ...store.history].slice(0, 50),
  };
}

export function readPractice(key: string): PracticeStore {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (value?.version !== 1 || !value.progress || typeof value.progress !== 'object' || !Array.isArray(value.history)) return EMPTY_PRACTICE;
    const validSkill = (id: unknown) => PRACTICE_SKILLS.some((skill) => skill.id === id);
    const progress: PracticeStore['progress'] = {};
    for (const skill of PRACTICE_SKILLS) {
      const entry = value.progress[skill.id];
      if (entry && Number.isInteger(entry.level) && entry.level >= 1 && entry.level <= 5
        && Number.isInteger(entry.verified) && entry.verified >= 0 && entry.verified <= 5
        && Number.isInteger(entry.streak) && entry.streak >= 0 && entry.streak <= 1
        && Number.isInteger(entry.attempts) && entry.attempts >= 0 && entry.attempts <= 1000000) progress[skill.id] = entry;
    }
    const validAttempt = (entry: PracticePending) => entry && validSkill(entry.skill) && typeof entry.id === 'string'
      && Number.isInteger(entry.level) && entry.level >= 1 && entry.level <= 5
      && Number.isInteger(entry.variant) && entry.variant >= 0 && entry.variant <= 1000000
      && typeof entry.answer === 'string' && typeof entry.reasoning === 'string' && typeof entry.usedHint === 'boolean';
    const pending = validAttempt(value.pending) && (!value.pending.result
      || validAttempt(value.pending.result) && typeof value.pending.result.correct === 'boolean')
      ? value.pending : null;
    return { version: 1, progress, pending, history: value.history.filter((entry: PracticeAttempt) => validAttempt(entry) && typeof entry.correct === 'boolean').slice(0, 50) };
  } catch { return EMPTY_PRACTICE; }
}
