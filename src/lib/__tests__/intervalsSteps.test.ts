import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractEventTargetSummary,
  formatIntervalsTarget,
  formatIntervalsWorkoutSteps,
} from '../intervalsSteps.ts';

describe('Intervals.icu workout step & target formatting', () => {
  it('formats object hr, pace, power, and zone targets without [object Object]', () => {
    assert.equal(
      formatIntervalsTarget({ start: 72, end: 86, units: '%lthr' }, 'hr'),
      '72–86% LTHR',
    );
    assert.equal(
      formatIntervalsTarget({ start: 244, end: 256, units: 'secs/km' }, 'pace'),
      '4:04–4:16/km',
    );
    assert.equal(
      formatIntervalsTarget({ value: 2, units: 'hr_zone' }, 'hr'),
      'HR Z2',
    );
    assert.equal(
      formatIntervalsTarget({ start: 95, end: 105, units: '%pace' }, 'pace', {
        thresholdPaceMps: 4.0, // 4:10/km
      }),
      '3:58–4:23/km',
    );
  });

  it('formats nested reps repeat blocks and derives clean labels', () => {
    const rawSteps = [
      {
        duration: 2700,
        hr: { start: 72, end: 86, units: '%lthr' },
        warmup: true,
      },
      {
        reps: 6,
        steps: [
          { text: 'Stride', duration: 20, pace: { start: 210, end: 225, units: 'secs/km' } },
          { text: 'Easy jog', duration: 60, hr: { start: 65, end: 78, units: '%lthr' } },
        ],
      },
      {
        duration: 180,
        hr: { start: 68, end: 80, units: '%lthr' },
        cooldown: true,
      },
    ];

    const steps = formatIntervalsWorkoutSteps(rawSteps);
    assert.equal(steps.length, 3);
    assert.equal(steps[0].label, 'Warmup');
    assert.equal(steps[0].durationText, '45m');
    assert.equal(steps[0].targetText, '72–86% LTHR');

    assert.ok(steps[1].label.startsWith('6× ('));
    assert.ok(steps[1].label.includes('20s Stride @ 3:30–3:45/km'));
    assert.equal(steps[1].durationText, '8m');
    assert.equal(steps[1].targetText, '3:30–3:45/km');

    assert.equal(steps[2].label, 'Cooldown');
    assert.equal(steps[2].durationText, '3m');
    assert.equal(steps[2].targetText, '68–80% LTHR');

    const serialized = JSON.stringify(steps);
    assert.equal(serialized.includes('[object Object]'), false);

    const summary = extractEventTargetSummary({ target: { start: 72, end: 86, units: '%lthr' } }, steps);
    assert.equal(summary, '72–86% LTHR');
  });
});
