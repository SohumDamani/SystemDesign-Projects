import { describe, expect, it } from 'vitest';
import {
  EMPTY_PRACTICE, PRACTICE_SKILLS, checkPractice, nextPractice, practiceTask, skillProgress,
  type PracticeSkill, type PracticeStore,
} from '../src/core/adaptiveInterview';

function answer(store: PracticeStore, correct = true, usedHint = false) {
  const task = practiceTask(store.pending!.skill, store.pending!.level, store.pending!.variant);
  const response = correct ? task.correctId ?? String(task.expected) : 'incorrect';
  return checkPractice({ ...store, pending: { ...store.pending!, answer: response, usedHint } });
}

describe('adaptive scenario practice', () => {
  it('requires two independent contexts before raising difficulty', () => {
    const first = answer(nextPractice(EMPTY_PRACTICE, 'capacity'));
    expect(skillProgress(first, 'capacity').level).toBe(1);
    expect(skillProgress(first, 'capacity').streak).toBe(1);
    const second = answer(nextPractice(first));
    expect(skillProgress(second, 'capacity').level).toBe(2);
    expect(skillProgress(second, 'capacity').verified).toBe(1);
  });

  it('lowers difficulty on a miss and changes the scenario instead of restarting the interview', () => {
    let store = nextPractice(EMPTY_PRACTICE, 'cache');
    store = answer(store);
    store = answer(nextPractice(store));
    store = nextPractice(store);
    const variant = store.pending!.variant;
    store = answer(store, false);
    expect(skillProgress(store, 'cache').level).toBe(1);
    expect(skillProgress(store, 'cache').verified).toBe(1);
    store = nextPractice(store);
    expect(store.pending!.skill).toBe('cache');
    expect(store.pending!.variant).toBeGreaterThan(variant);
  });

  it('uses assisted answers for practice without granting a milestone', () => {
    const store = answer(nextPractice(EMPTY_PRACTICE, 'delivery'), true, true);
    expect(skillProgress(store, 'delivery').streak).toBe(0);
    expect(skillProgress(store, 'delivery').verified).toBe(0);
  });

  it('moves to another skill after the final milestone and preserves the rest of the progress', () => {
    let store = EMPTY_PRACTICE;
    for (let i = 0; i < 10; i++) store = answer(nextPractice(store));
    expect(skillProgress(store, 'capacity').verified).toBe(5);
    const next = nextPractice(store);
    expect(next.pending!.skill).toBe('cache');
    expect(skillProgress(next, 'capacity').verified).toBe(5);
  });

  it('does not count the same submitted response twice', () => {
    const store = answer(nextPractice(EMPTY_PRACTICE, 'capacity'));
    expect(checkPractice(store)).toBe(store);
    expect(store.history).toHaveLength(1);
  });

  it('checks exact counts instead of accepting a near miss on a quorum', () => {
    const store = nextPractice(EMPTY_PRACTICE, 'replication');
    const task = practiceTask('replication', 1, 200);
    const changed = checkPractice({
      ...store,
      pending: { ...store.pending!, variant: 200, answer: String(task.expected! - 1) },
    });
    expect(changed.pending!.result!.correct).toBe(false);
  });

  it('provides a well-formed answer and explanation at every supported level', () => {
    for (const skill of PRACTICE_SKILLS) {
      for (let level = 1; level <= 5; level++) {
        for (let variant = 0; variant < 16; variant++) {
          const task = practiceTask(skill.id, level, variant);
          expect(task.prompt.length).toBeGreaterThan(50);
          expect(task.explanation.trim()).not.toBe('');
          if (task.choices) {
            expect(task.choices.filter((choice) => choice.id === task.correctId)).toHaveLength(1);
          } else expect(Number.isFinite(task.expected)).toBe(true);
        }
      }
    }
  });

  it('varies option position and context across new attempts', () => {
    const indexes = new Set<number>();
    const prompts = new Set<string>();
    for (let variant = 0; variant < 4; variant++) {
      const task = practiceTask('delivery', 1, variant);
      indexes.add(task.choices!.findIndex((choice) => choice.id === task.correctId));
      prompts.add(task.prompt);
    }
    expect(indexes.size).toBeGreaterThan(1);
    expect(prompts.size).toBe(4);
  });

  it.each<PracticeSkill>(['capacity', 'cache', 'load', 'delivery', 'replication', 'sharding'])(
    '%s can reach the final milestone through fresh checked scenarios', (skill) => {
      let store = nextPractice(EMPTY_PRACTICE, skill);
      for (let i = 0; i < 10; i++) {
        store = answer(store);
        if (i < 9) store = nextPractice(store);
      }
      expect(skillProgress(store, skill).verified).toBe(5);
    },
  );
});
