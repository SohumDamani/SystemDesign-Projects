import { CATALOG } from '../topics/catalog';

export const INTERVIEW_QUESTIONS = CATALOG.filter((entry) => entry.title.startsWith('Design'));

export const INTERVIEW_SOURCES = [
  { name: 'Microsoft technical interview guidance', url: 'https://careers.microsoft.com/v2/global/en/hiring-tips/technical-interviewing' },
  { name: 'Atlassian engineering interview guide', url: 'https://www.atlassian.com/company/careers/resources/interviewing/engineering' },
  { name: 'System Design Primer', url: 'https://github.com/donnemartin/system-design-primer#system-design-interview-questions-with-solutions' },
];

const CONSTRAINTS = [
  'Start with a single region serving 10,000 daily active users. Prioritize a clear end-to-end design.',
  'The product now has one million daily active users and a peak traffic rate ten times the average. Keep the busiest read path under 200 ms.',
  'Ten million daily active users depend on this system. One server or database replica can fail at any moment. Explain the impact of stale reads and repeated requests.',
  'Serve users in three regions. One region becomes unavailable during peak traffic. Explain which operations remain available and how data converges after recovery.',
  'Plan a tenfold traffic increase while reducing cost per request by 30%. Migrate from the old design without downtime and define rollback conditions.',
];

export interface InterviewTurn {
  category: number;
  prompt: string;
  answer: string;
  followUp?: boolean;
  skipped?: boolean;
}

export interface InterviewSession {
  id: string;
  questionId: string;
  level: number;
  constraint: string;
  startedAt: number;
  remaining: number;
  deadline: number | null;
  finishedAt?: number;
  timedOut?: boolean;
  turns: InterviewTurn[];
  draft: string;
}

export interface InterviewStore {
  attempts: Record<string, number>;
  active: InterviewSession | null;
  history: InterviewSession[];
}

export const EMPTY_INTERVIEWS: InterviewStore = { attempts: {}, active: null, history: [] };

// These are conversation prompts and coverage checks, never a correctness or hiring score.
export const INTERVIEW_DIMENSIONS = [
  {
    title: 'Clarify the problem',
    prompt: 'What would you ask me before designing this system? State your assumptions, core user actions, and the scope you would agree on.',
    hint: 'Ask about users, actions, expected traffic, and which quality matters most.',
    probe: 'Before we move on, name the most important user action and one requirement you would ask me to confirm.',
    pattern: /\b(users?|requirements?|scope|assumptions?|features?|latency|availability|consistency)\b/i,
    action: 'Write down a concrete user action and two clarifying questions. Explain how the answers change your design.',
  },
  {
    title: 'Estimate demand',
    prompt: 'Estimate average and peak requests per second, plus one storage or bandwidth requirement. State your assumptions and show how you arrived at the numbers.',
    hint: 'Requests per day = active users × actions per user. Divide by 86,400 for an average per second.',
    probe: 'Give me one numerical estimate with units and explain the assumptions behind it. How much peak headroom would you allow?',
    pattern: /\b(qps|rps|requests? per second|req\/s|storage|bandwidth|bytes?|gb|tb)\b/i,
    action: 'Calculate one estimate with units, then use it to justify a capacity decision. Check the arithmetic in the lesson estimator.',
  },
  {
    title: 'Walk through the design',
    prompt: 'Walk me through the main request from client to response. Define the main API, stored data, and components. You can use ASCII boxes and arrows in your answer.',
    hint: 'Follow one real request. Explain what each component stores or does.',
    probe: 'Trace one concrete request from the client through your services and data store, then back to the caller.',
    pattern: /\b(api|endpoint|database|store|server|queue|cache|client|service)\b/i,
    action: 'Draw the components and trace one request. Specify an API and the data it reads or writes.',
  },
  {
    title: 'Defend a decision',
    prompt: 'Choose the hardest design decision so far. Compare two options, commit to one, and explain the cost of your choice.',
    hint: 'Connect a decision to a requirement. Say what gets worse as well as what improves.',
    probe: 'What is the strongest alternative to your choice, and under what condition would you switch to it?',
    pattern: /\b(tradeoffs?|trade-offs?|because|however|whereas|versus|cost|alternative|instead|but)\b/i,
    action: 'Compare two options against the same requirement. Name the downside of the option you prefer.',
  },
  {
    title: 'Respond to a failure',
    prompt: 'A dependency fails during peak traffic. Explain what users experience, how you detect the problem, and how you recover without making it worse.',
    hint: 'Think about timeouts, repeated requests, recovery, and a signal you can monitor.',
    probe: 'Which observable signal triggers recovery, and how do you prevent retries or failover from losing or duplicating work?',
    pattern: /\b(failover|retry|retries|timeout|replica|recovery|recover|idempoten\w*|monitor|alert|backoff|circuit)\b/i,
    action: 'Describe a specific failure, its user impact, a detection signal, and a recovery plan.',
  },
  {
    title: 'Wrap up',
    prompt: 'Summarize your design, its biggest remaining bottleneck, and the next change you would make. Tell me what metric would show that change worked.',
    hint: 'Keep the summary short. Name one limitation and one measurable improvement.',
    probe: 'Choose one bottleneck and a measurable success criterion for fixing it.',
    pattern: /\b(bottleneck|metric|monitor|measure|latency|throughput|cost|capacity|percentile|p99|p95)\b/i,
    action: 'Finish with the main design choice, its limitation, and one metric you would use to validate an improvement.',
  },
];

export function makeInterview(questionId: string, attempts: number, now = Date.now()): InterviewSession {
  const level = Math.min(5, attempts + 1);
  const remaining = (level === 1 ? 25 : level === 2 ? 35 : 45) * 60;
  const rotations = ['A traffic spike starts during a deployment.', 'A small group of users generates most of the traffic.', 'A slow dependency causes client requests to time out.'];
  const constraint = CONSTRAINTS[level - 1] + (attempts >= 5 ? ' Additional scenario. ' + rotations[(attempts - 5) % rotations.length] : '');
  return {
    id: crypto.randomUUID(), questionId, level, constraint, remaining,
    startedAt: now, deadline: now + remaining * 1000, turns: [], draft: '',
  };
}

export function nextInterviewPrompt(session: InterviewSession) {
  if (session.finishedAt) return null;
  const previous = session.turns.at(-1);
  if (!previous) return { category: 0, prompt: INTERVIEW_DIMENSIONS[0].prompt, followUp: false };
  const dimension = INTERVIEW_DIMENSIONS[previous.category];
  if (!previous.followUp && !previous.skipped && !dimension.pattern.test(previous.answer)) {
    return { category: previous.category, prompt: dimension.probe, followUp: true };
  }
  const category = previous.category + 1;
  if (category >= INTERVIEW_DIMENSIONS.length) return null;
  return { category, prompt: INTERVIEW_DIMENSIONS[category].prompt, followUp: false };
}

export function interviewFeedback(session: InterviewSession) {
  return INTERVIEW_DIMENSIONS.map((dimension, category) => {
    const turns = session.turns.filter((turn) => turn.category === category && !turn.skipped);
    const matched = turns.find((turn) => dimension.pattern.test(turn.answer));
    const evidence = matched?.answer.split(/(?<=[.!?\n])\s+/).find((sentence) => dimension.pattern.test(sentence));
    return {
      title: dimension.title,
      status: matched ? 'Mention found' : turns.length ? 'Needs review' : 'Not answered',
      evidence: evidence?.slice(0, 350),
      action: dimension.action,
    };
  });
}

export function finishInterview(store: InterviewStore, session: InterviewSession, now = Date.now()): InterviewStore {
  if (store.history.some((entry) => entry.id === session.id)) return { ...store, active: null };
  const finished = { ...session, deadline: null, finishedAt: now };
  const attempted = session.turns.some((turn) => turn.answer.trim().length > 0);
  return {
    active: null,
    attempts: { ...store.attempts, [session.questionId]: (store.attempts[session.questionId] ?? 0) + (attempted ? 1 : 0) },
    history: [finished, ...store.history].slice(0, 20),
  };
}

export function readInterviews(key: string): InterviewStore {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.history) || !parsed.attempts || typeof parsed.attempts !== 'object') return EMPTY_INTERVIEWS;
    const valid = (session: InterviewSession) => INTERVIEW_QUESTIONS.some((entry) => entry.id === session?.questionId)
      && Array.isArray(session.turns) && session.turns.every((turn) => Number.isInteger(turn.category) && turn.category >= 0 && turn.category < INTERVIEW_DIMENSIONS.length && typeof turn.answer === 'string' && typeof turn.prompt === 'string')
      && typeof session.draft === 'string' && Number.isFinite(session.remaining) && session.remaining >= 0
      && Number.isInteger(session.level) && session.level >= 1 && session.level <= 5
      && typeof session.id === 'string' && typeof session.constraint === 'string'
      && (session.deadline === null || Number.isFinite(session.deadline));
    const attempts: Record<string, number> = {};
    for (const [id, count] of Object.entries(parsed.attempts)) {
      if (typeof count === 'number' && Number.isInteger(count) && count >= 0) attempts[id] = count;
    }
    return { attempts, active: parsed.active && valid(parsed.active) ? parsed.active : null, history: parsed.history.filter(valid).slice(0, 20) };
  } catch {
    return EMPTY_INTERVIEWS;
  }
}
