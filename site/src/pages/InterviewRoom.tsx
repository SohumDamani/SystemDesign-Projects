import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useProgress } from '../core/progress';
import { setMeta } from '../core/meta';
import type { Topic } from '../core/types';
import { VoiceAnswer } from '../ui/VoiceAnswer';
import { AdaptivePractice } from '../ui/AdaptivePractice';
import {
  INTERVIEW_DIMENSIONS, INTERVIEW_QUESTIONS, INTERVIEW_SOURCES, finishInterview,
  interviewFeedback, makeInterview, nextInterviewPrompt, readInterviews, type InterviewSession,
} from '../core/interview';
import './interview-room.css';

const modules = import.meta.glob<{ default: Topic }>('../topics/*/index.{ts,tsx}');

function clock(seconds: number) {
  return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`;
}

export function InterviewRoom() {
  const { user } = useProgress();
  const profile = user?.accountKey ?? user?.name ?? 'guest';
  return <Room key={profile} storageKey={`sdl:interviews:${profile}`} />;
}

function Room({ storageKey }: { storageKey: string }) {
  const [store, setStore] = useState(() => readInterviews(storageKey));
  const [questionId, setQuestionId] = useState(INTERVIEW_QUESTIONS[0].id);
  const [review, setReview] = useState<InterviewSession | null>(null);
  const [topic, setTopic] = useState<Topic | null>(null);
  const [saveError, setSaveError] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const [mode, setMode] = useState<'adaptive' | 'mock'>(() => readInterviews(storageKey).active ? 'mock' : 'adaptive');
  const [mockLevel, setMockLevel] = useState(1);
  const input = useRef<HTMLTextAreaElement>(null);
  const session = store.active;
  const currentId = session?.questionId ?? review?.questionId ?? questionId;
  const question = INTERVIEW_QUESTIONS.find((entry) => entry.id === currentId)!;
  const next = session && nextInterviewPrompt(session);
  const attempts = store.attempts[questionId] ?? 0;
  const round = next ? next.category : 5;
  const deepQuestion = topic?.interview[(session?.level ?? 1) - 1] ?? topic?.interview[0];
  const prompt = next && next.category === 3 && !next.followUp && deepQuestion
    ? `${next.prompt} Interviewer follow-up: ${deepQuestion.q}`
    : next?.prompt;

  useEffect(() => { setMeta('Interview Room'); }, []);

  useEffect(() => {
    let live = true;
    setTopic(null);
    setLoadError(false);
    const load = modules[`../topics/${currentId}/index.ts`] ?? modules[`../topics/${currentId}/index.tsx`];
    load().then((result) => { if (live) setTopic(result.default); })
      .catch(() => { if (live) setLoadError(true); });
    return () => { live = false; };
  }, [currentId]);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(store));
      setSaveError(false);
    } catch { setSaveError(true); }
  }, [store, storageKey]);

  useEffect(() => {
    if (!session?.deadline) return;
    const tick = () => setStore((current) => {
      const active = current.active;
      if (!active?.deadline) return current;
      const remaining = Math.max(0, Math.ceil((active.deadline - Date.now()) / 1000));
      return { ...current, active: { ...active, remaining, deadline: remaining ? active.deadline : null, timedOut: remaining === 0 } };
    });
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [session?.id, session?.deadline]);

  function submit(skipped = false) {
    if (voiceActive) return;
    if (!session || !next || !prompt) return;
    if (!skipped && !session.draft.trim()) return;
    const updated = {
      ...session, draft: '',
      turns: [...session.turns, { ...next, prompt, answer: skipped ? '' : session.draft.trim(), skipped }],
    };
    setShowHint(false);
    if (!nextInterviewPrompt(updated)) {
      const finished = { ...updated, finishedAt: Date.now() };
      setStore((current) => finishInterview(current, finished));
      setReview(finished);
    } else setStore((current) => ({ ...current, active: updated }));
    input.current?.focus();
  }

  function endSession() {
    if (voiceActive) return;
    if (!session) return;
    if (!window.confirm('Finish this interview and open your feedback?')) return;
    // Keep a draft in the transcript when the candidate ends a round early.
    const turns = session.draft.trim() && next && prompt
      ? [...session.turns, { ...next, prompt, answer: session.draft.trim() }] : session.turns;
    const finished = { ...session, turns, draft: '', finishedAt: Date.now() };
    setStore((current) => finishInterview(current, finished));
    setReview(finished);
  }

  return (
    <div className="page interview-room">
      <header>
        <p className="eyebrow">PRACTICE A DESIGN CONVERSATION</p>
        <h1>Interview Room</h1>
        <p className="lede">Explain your design, respond to follow-ups, and review what to work on next.</p>
        <p className="small muted">Adaptive practice checks scenario conclusions and adjusts one skill at a time. Full mock interviews let you rehearse a complete design conversation and review topic coverage.</p>
      </header>
      <div className="seg" role="group" aria-label="Interview practice mode">
        <button aria-pressed={mode === 'adaptive'} disabled={voiceActive || Boolean(session)} onClick={() => setMode('adaptive')}>Adaptive practice</button>
        <button aria-pressed={mode === 'mock'} disabled={voiceActive} onClick={() => setMode('mock')}>Full mock interview</button>
      </div>
      {mode === 'adaptive' && <AdaptivePractice key={storageKey} storageKey={`${storageKey}:adaptive-v1`} />}
      {saveError && <p className="field-error" role="alert">Your browser could not save this session. Keep this page open or copy your answers before leaving.</p>}
      {loadError && <p role="alert">The lesson guidance could not load. <button onClick={() => location.reload()}>Reload</button></p>}

      {mode === 'mock' && !session && !review && (
        <>
          <section className="interview-card" aria-label="Set up interview">
            <h2>Choose a question</h2>
            <label htmlFor="interview-question">System to design</label>
            <select id="interview-question" value={questionId} onChange={(event) => setQuestionId(event.target.value)}>
              {INTERVIEW_QUESTIONS.map((entry) => <option key={entry.id} value={entry.id}>{entry.title}</option>)}
            </select>
            <label htmlFor="mock-level">Mock interview difficulty</label>
            <select id="mock-level" value={mockLevel} onChange={(event) => setMockLevel(Number(event.target.value))}>
              {[1, 2, 3, 4, 5].map((level) => <option key={level} value={level}>Level {level}</option>)}
            </select>
            <p>{attempts} completed {attempts === 1 ? 'attempt' : 'attempts'} on this question. Choose a difficulty for this full rehearsal, or use Adaptive practice to adjust difficulty from checked scenario answers.</p>
            <button className="btn" disabled={!topic} onClick={() => {
              setStore((current) => ({ ...current, active: makeInterview(questionId, mockLevel - 1) }));
              setShowHint(false);
            }}>Start interview</button>
            <p className="muted small">Your draft, interview history, and difficulty are saved for this profile in this browser. The timer keeps counting while the tab is closed unless you pause it.</p>
          </section>
          <section className="interview-card">
            <h2>Recent interviews</h2>
            {store.history.length === 0 ? <p>Your feedback and transcripts will appear here after your first round.</p> : (
              <ul className="interview-history">
                {store.history.map((past) => <li key={past.id}>
                  <button onClick={() => setReview(past)}>
                    {INTERVIEW_QUESTIONS.find((entry) => entry.id === past.questionId)?.title} · Level {past.level}
                    <span className="muted small"> · {new Date(past.finishedAt ?? past.startedAt).toLocaleDateString()}</span>
                  </button>
                </li>)}
              </ul>
            )}
          </section>
        </>
      )}

      {mode === 'mock' && session && (
        <section className="interview-card" aria-label="Interview session">
          <div className="row interview-session-head">
            <h2>{question.title}</h2>
            <span className="level">Level {session.level}</span>
            <span role="timer" aria-label="Interview time remaining">{clock(session.remaining)}</span>
            <button disabled={session.remaining === 0} onClick={() => setStore((current) => ({
              ...current, active: current.active && { ...current.active, deadline: current.active.deadline ? null : Date.now() + current.active.remaining * 1000 },
            }))}>{session.deadline ? 'Pause timer' : 'Resume timer'}</button>
          </div>
          {session.timedOut && <p role="status">Time is up. You can finish for feedback or continue untimed.</p>}
          <p className="interview-brief">{session.constraint}</p>
          <details className="interview-scope"><summary>Ask the interviewer to clarify the product scope</summary>
            <p>{question.tagline}</p>
            <ul>{topic?.functional.map((requirement) => <li key={requirement}>{requirement}</li>)}</ul>
            <p>Use the scale and constraints in this round’s brief. State other assumptions aloud and in your answer.</p>
          </details>
          <p className="small muted">Round {round + 1} of {INTERVIEW_DIMENSIONS.length} · {INTERVIEW_DIMENSIONS[round].title}</p>
          <div className="interviewer-message" aria-live="polite"><b>Interviewer</b><p>{prompt}</p></div>
          <form onSubmit={(event) => { event.preventDefault(); submit(); }}>
            <label htmlFor="interview-answer">Your response</label>
            <p className="small muted" id="answer-help">Talk through your answer, then capture the reasoning here. Include your assumptions and why you chose each component.</p>
            <VoiceAnswer key={session.id} onActivityChange={setVoiceActive} onTranscript={(text) => {
              setStore((current) => ({
                ...current,
                active: current.active && {
                  ...current.active,
                  draft: [current.active.draft, text].filter(Boolean).join(' ').slice(0, 15000),
                },
              }));
            }} />
            <textarea ref={input} id="interview-answer" disabled={voiceActive} aria-describedby="answer-help" rows={9} maxLength={15000} value={session.draft} onChange={(event) => {
              const draft = event.target.value;
              setStore((current) => ({ ...current, active: current.active && { ...current.active, draft } }));
            }} />
            <div className="row">
              <button className="btn" type="submit" disabled={voiceActive || !session.draft.trim()}>Send response</button>
              <button type="button" disabled={voiceActive} onClick={() => submit(true)}>I’m stuck, move on</button>
              <button type="button" onClick={() => setShowHint(!showHint)} aria-expanded={showHint}>Need a hint?</button>
              <button type="button" disabled={voiceActive} onClick={endSession}>Finish and get feedback</button>
            </div>
          </form>
          {showHint && <p className="interview-hint">{INTERVIEW_DIMENSIONS[round].hint}</p>}
          {session.turns.length > 0 && <details className="interview-transcript"><summary>Conversation so far</summary>
            {session.turns.map((turn, index) => <div key={index}><p><b>Interviewer</b> {turn.prompt}</p><p><b>You</b> {turn.skipped ? 'Skipped this question.' : turn.answer}</p></div>)}
          </details>}
        </section>
      )}

      {mode === 'mock' && review && (
        <section className="interview-card" aria-labelledby="feedback-title">
          <h2 id="feedback-title">Your interview feedback</h2>
          <p>{question.title} · Level {review.level} · {review.turns.filter((turn) => !turn.skipped).length} responses</p>
          <p>These checks look for topic mentions in your answers. A match can include a mistaken or incomplete explanation. Use the evidence below to review your reasoning.</p>
          <div className="interview-feedback">
            {interviewFeedback(review).map((feedback) => <article key={feedback.title}>
              <h3>{feedback.title}</h3>
              <span className="small">{feedback.status}</span>
              {feedback.evidence && <blockquote>{feedback.evidence}</blockquote>}
              <p>{feedback.action}</p>
            </article>)}
          </div>
          <details><summary>Review the lesson’s interview guidance</summary>
            {topic?.interview.map((item) => <div key={item.q}><h3>{item.q}</h3><p>{item.a}</p></div>)}
          </details>
          <details className="interview-transcript"><summary>Full interview transcript</summary>
            <p>{review.constraint}</p>
            {review.turns.map((turn, index) => <div key={index}><p><b>Interviewer</b> {turn.prompt}</p><p><b>You</b> {turn.skipped ? 'Skipped this question.' : turn.answer}</p></div>)}
          </details>
          <div className="row">
            <button className="btn" onClick={() => { setQuestionId(review.questionId); setReview(null); }}>Practice again</button>
            <Link to={`/learn/${review.questionId}`}>Review this lesson</Link>
          </div>
        </section>
      )}
      <details className="interview-sources"><summary>How this practice is structured</summary>
        <p>Full mock rounds cover clarification, estimation, design, tradeoffs, failure handling, and a wrap-up. Adaptive practice uses authored, checked scenarios and a separate five-level progression for each skill. These exercise milestones are this site’s own practice rules. Company interview formats vary.</p>
        <ul>{INTERVIEW_SOURCES.map((source) => <li key={source.url}><a href={source.url} target="_blank" rel="noreferrer">{source.name}</a></li>)}</ul>
      </details>
    </div>
  );
}
