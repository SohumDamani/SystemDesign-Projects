import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CONTEXTS, PRACTICE_SKILLS, checkPractice, nextPractice, practiceTask, readPractice, skillProgress,
} from '../core/adaptiveInterview';
import { VoiceAnswer } from './VoiceAnswer';

export function AdaptivePractice({ storageKey }: { storageKey: string }) {
  const [store, setStore] = useState(() => readPractice(storageKey));
  const [storageError, setStorageError] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const pending = store.pending;
  const skill = pending && PRACTICE_SKILLS.find((item) => item.id === pending.skill)!;
  const task = pending && practiceTask(pending.skill, pending.level, pending.variant);
  const progress = pending && skillProgress(store, pending.skill);
  const completed = PRACTICE_SKILLS.filter((item) => skillProgress(store, item.id).verified === 5).length;

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(store));
      setStorageError(false);
    } catch { setStorageError(true); }
  }, [store, storageKey]);

  function next() {
    setStore((current) => nextPractice(current));
  }

  return (
    <section className="adaptive-practice" aria-label="Adaptive interview practice">
      <section className="interview-card">
        <h2>Work on one skill at a time</h2>
        <p>Answer a scenario, explain your reasoning, then check your conclusion. Two correct answers without hints in different settings move that skill up a level. A miss leads to an explanation and an easier variation.</p>
        <p className="small muted">This free practice checks calculations and selected design decisions. Your written or spoken explanation is saved for reflection. It is not graded automatically. The milestones show progress through these exercises.</p>
        <p>{completed} of {PRACTICE_SKILLS.length} skill tracks have reached the final milestone.</p>
        <div className="practice-skills" role="group" aria-label="Practice skills">
          {PRACTICE_SKILLS.map((item) => {
            const status = skillProgress(store, item.id);
            return <button key={item.id} disabled={voiceActive} aria-pressed={pending?.skill === item.id} onClick={() => {
              if (pending && !pending.result && (pending.answer || pending.reasoning)
                && !window.confirm('Switch skills? The unfinished response will be replaced.')) return;
              setStore((current) => nextPractice(current, item.id));
            }}>
              <b>{item.title}</b>
              <span>{status.verified === 5 ? 'Final milestone reached' : `Level ${status.level} · ${status.verified}/5 milestones`}</span>
            </button>;
          })}
        </div>
        {!pending && <button className="btn" onClick={next}>Start adaptive practice</button>}
      </section>

      {storageError && <p className="field-error" role="alert">This browser could not save your practice. Copy your response before leaving the page.</p>}

      {pending && task && skill && progress && (
        <section className="interview-card" aria-labelledby="practice-task-heading">
          <p className="eyebrow">{skill.title} · Level {pending.level} · {CONTEXTS[pending.variant % CONTEXTS.length]}</p>
          <h2 id="practice-task-heading">Interviewer scenario</h2>
          <p className="interviewer-message">{task.prompt}</p>
          {!pending.result ? (
            <form onSubmit={(event) => {
              event.preventDefault();
              if (voiceActive || !pending.answer.trim()) return;
              setStore((current) => checkPractice(current));
            }}>
              <label htmlFor="practice-reasoning">Explain your reasoning</label>
              <VoiceAnswer key={pending.id} onActivityChange={setVoiceActive} onTranscript={(text) => {
                setStore((current) => ({ ...current, pending: current.pending && {
                  ...current.pending, reasoning: [current.pending.reasoning, text].filter(Boolean).join(' ').slice(0, 15000),
                } }));
              }} />
              <textarea id="practice-reasoning" rows={4} maxLength={15000} disabled={voiceActive} value={pending.reasoning} onChange={(event) => {
                const reasoning = event.target.value;
                setStore((current) => ({ ...current, pending: current.pending && { ...current.pending, reasoning } }));
              }} />
              {task.choices ? (
                <fieldset className="practice-options">
                  <legend>Choose the conclusion that fits the stated requirements</legend>
                  {task.choices.map((option) => <label key={option.id}>
                    <input type="radio" name="practice-conclusion" value={option.id} checked={pending.answer === option.id}
                      disabled={voiceActive} onChange={() => setStore((current) => ({
                        ...current, pending: current.pending && { ...current.pending, answer: option.id },
                      }))} />
                    {option.text}
                  </label>)}
                </fieldset>
              ) : (
                <>
                  <label htmlFor="practice-conclusion">Your conclusion ({task.unit})</label>
                  <input id="practice-conclusion" type="text" inputMode="decimal" placeholder="Enter a number, for example 2000 or 2k"
                    disabled={voiceActive} value={pending.answer} maxLength={50} onChange={(event) => {
                      const answer = event.target.value;
                      setStore((current) => ({ ...current, pending: current.pending && { ...current.pending, answer } }));
                    }} />
                  <p className="small muted">These scenarios have exact numerical conclusions. Round server counts up where requested. Units are shown above.</p>
                </>
              )}
              <div className="row practice-submit">
                <button type="submit" className="btn" disabled={voiceActive || !pending.answer.trim()}>Check my conclusion</button>
                <button type="button" disabled={voiceActive} onClick={() => setStore((current) => ({
                  ...current, pending: current.pending && { ...current.pending, usedHint: true },
                }))}>Give me a hint</button>
                <button type="button" disabled={voiceActive} onClick={() => setStore((current) => checkPractice({
                  ...current, pending: current.pending && { ...current.pending, answer: '', usedHint: true },
                }))}>I’m stuck, explain it</button>
              </div>
              {pending.usedHint && <p className="interview-hint">{task.hint} This supported attempt helps you practice. Advancement needs fresh answers without hints.</p>}
            </form>
          ) : (
            <div className="practice-feedback" role="status">
              <h3>{pending.result.correct ? 'Your conclusion fits this scenario' : 'Let’s work through this'}</h3>
              <p>{task.explanation}</p>
              {!pending.result.correct ? <p>The next variation stays on {skill.title.toLowerCase()} at level {progress.level}, with a fresh setting.</p>
                : pending.usedHint ? <p>You used support on this attempt. Try a fresh variation without a hint when you feel ready.</p>
                  : progress.verified === 5 ? <p>Final milestone reached. Your next question can focus on another skill.</p>
                    : progress.level > pending.level ? <p>You solved two different settings without hints. Next is level {progress.level} for this skill.</p>
                      : <p>Good. Try one more setting without hints before moving to the next level.</p>}
              <details><summary>Your response</summary>
                <p>Your conclusion was {task.choices?.find((option) => option.id === pending.answer)?.text ?? (pending.answer || 'Skipped')}.</p>
                <p className="practice-reasoning">{pending.reasoning || 'No reasoning was recorded.'}</p>
              </details>
              <div className="row practice-submit">
                <button className="btn" onClick={next}>{progress.verified === 5 && completed < PRACTICE_SKILLS.length ? 'Move to the next skill' : 'Try a fresh scenario'}</button>
                <Link to={`/learn/${skill.lesson}`}>Review this concept</Link>
              </div>
            </div>
          )}
        </section>
      )}
      {store.history.length > 0 && (
        <details className="interview-card"><summary>Your recent practice</summary>
          <ul className="interview-history">
            {store.history.slice(0, 12).map((attempt) => <li key={attempt.id}>
              {PRACTICE_SKILLS.find((item) => item.id === attempt.skill)?.title} · Level {attempt.level} · {attempt.correct ? attempt.usedHint ? 'Solved with support' : 'Solved without hints' : 'Needs another variation'}
            </li>)}
          </ul>
        </details>
      )}
    </section>
  );
}
