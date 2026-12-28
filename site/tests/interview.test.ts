import { describe, expect, it } from 'vitest';
import {
  EMPTY_INTERVIEWS, INTERVIEW_DIMENSIONS, finishInterview, interviewFeedback,
  makeInterview, nextInterviewPrompt, readInterviews,
} from '../src/core/interview';

describe('interview progression', () => {
  it('makes repeat questions harder and rotates constraints at the highest level', () => {
    expect(makeInterview('chat', 0).level).toBe(1);
    expect(makeInterview('chat', 1).level).toBe(2);
    expect(makeInterview('chat', 99).level).toBe(5);
    expect(makeInterview('chat', 5).constraint).not.toBe(makeInterview('chat', 6).constraint);
  });

  it('asks one targeted follow-up, then advances', () => {
    const session = makeInterview('chat', 0);
    const first = nextInterviewPrompt(session)!;
    expect(first.category).toBe(0);
    session.turns.push({ ...first, answer: 'I will start coding.' });
    const probe = nextInterviewPrompt(session)!;
    expect(probe.followUp).toBe(true);
    expect(probe.category).toBe(0);
    session.turns.push({ ...probe, answer: 'I am unsure.' });
    expect(nextInterviewPrompt(session)?.category).toBe(1);
  });

  it('lets candidates skip instead of trapping them in a follow-up', () => {
    const session = makeInterview('chat', 0);
    session.turns.push({ ...nextInterviewPrompt(session)!, answer: '', skipped: true });
    expect(nextInterviewPrompt(session)?.category).toBe(1);
  });

  it('ends after the final round and reports missing answers', () => {
    const session = makeInterview('chat', 0);
    for (let category = 0; category < INTERVIEW_DIMENSIONS.length; category++) {
      session.turns.push({ category, prompt: 'Question', answer: '', skipped: true });
    }
    expect(nextInterviewPrompt(session)).toBeNull();
    expect(interviewFeedback(session).every((item) => item.status === 'Not answered')).toBe(true);
  });

  it('shows evidence for coverage without grading technical correctness', () => {
    const session = makeInterview('chat', 0);
    session.turns.push({ category: 2, prompt: 'Trace a request', answer: 'A database stores messages.' });
    const result = interviewFeedback(session)[2];
    expect(result.status).toBe('Mention found');
    expect(result.evidence).toBe('A database stores messages.');
  });

  it('increments only the attempted question and does not double-count a retry', () => {
    const session = makeInterview('chat', 0);
    session.turns.push({ category: 0, prompt: 'Question', answer: 'Which users do we serve?' });
    const finished = finishInterview(EMPTY_INTERVIEWS, session);
    expect(finished.attempts.chat).toBe(1);
    expect(finished.attempts.cache).toBeUndefined();
    expect(finishInterview(finished, session).attempts.chat).toBe(1);
    expect(finishInterview(EMPTY_INTERVIEWS, makeInterview('chat', 0)).attempts.chat).toBe(0);
  });

  it('recovers from corrupted saved data', () => {
    const storage = globalThis.localStorage;
    try {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => '{invalid' } });
      expect(readInterviews('test')).toEqual(EMPTY_INTERVIEWS);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
    }
  });
});
