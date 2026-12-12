import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractRemoteCalendarSessions,
  normalizeDeepLink,
} from '../../components/CrossAppCalendarDrawer.tsx';
import { normalizeCrossAppNote, parsePeerNoteContext } from '../cloudSync.ts';

describe('BiegaTak CrossAppCalendarDrawer & cloudSync context_json', () => {
  it('extracts sessions from real sztab, fieldwork, and cruxlab cloud state shapes with canonical non-301 links', () => {
    const extracted = extractRemoteCalendarSessions({
      sztab: {
        state: {
          activeProposalId: 'prop-sz-1',
          activePlan: {
            sessions: [
              {
                id: 'sz-bt-1',
                sport: 'biegatak',
                date: '2026-12-08',
                durationMin: 50,
                title: 'SZTAB Tempo Run',
                deepLink: '/biegatak/?coach=1',
              },
            ],
          },
          sessions: [
            {
              id: 'sz-fallback-ignored',
              sport: 'biegatak',
              date: '2026-12-09',
              title: 'Should not override activePlan',
            },
          ],
        },
      },
      fieldwork: {
        state: {
          adaptive: {
            pendingSztabProposal: {
              proposalId: 'prop-fw-1',
              decisions: {
                '2026-12-09|fingerboard': 'accepted',
                '2026-12-09|runner_strength': 'rejected',
              },
              sessions: [
                {
                  id: 'fw-am-1',
                  trackId: 'fingerboard',
                  date: '2026-12-09',
                  minutes: 40,
                  title: 'Fingerboard Max Hang',
                  planId: 'climb',
                },
                {
                  id: 'fw-pm-1',
                  trackId: 'runner_strength',
                  date: '2026-12-09',
                  minutes: 30,
                  title: 'Runner Eccentrics',
                  planId: 'run',
                },
              ],
            },
            orchestratedPlan: {
              sessions: [
                {
                  id: 'fw-orch-1',
                  trackId: 'handstands',
                  date: '2026-12-10',
                  minutes: 25,
                  title: 'Handstands',
                  planId: 'hands',
                },
              ],
            },
          },
        },
      },
      cruxlab: {
        state: {
          pendingSztabProposal: {
            proposalId: 'prop-cx-1',
            weekStartDate: '2026-12-07',
            sessions: [
              {
                id: 'cx-pend-1',
                sessionDate: '2026-12-11',
                targetDurationMin: 75,
                title: 'Limit Bouldering',
                targetRpe: 8,
                estimatedFingerLoad: 64,
                acceptanceStatus: 'pending',
              },
            ],
          },
          activePlan: {
            weeks: [
              {
                weekNumber: 1,
                startDate: '2026-12-07',
                sessions: [
                  {
                    id: 'cx-week-1',
                    dayOfWeek: 6, // Sunday 2026-12-13
                    targetDurationMin: 90,
                    title: 'Endurance ARC',
                    orchestratedMeta: { orchestratedBy: 'sztab' },
                  },
                ],
              },
            ],
          },
        },
      },
    });

    assert.equal(extracted.some((s) => s.id === 'sz-fallback-ignored'), false);

    const szBt = extracted.find((s) => s.id === 'sz-bt-1');
    assert.ok(szBt);
    assert.equal(szBt.deepLink, '/biegatak/dist/index.html#/coach?plan=2026-12-08');

    const fwAm = extracted.find((s) => s.id === 'fw-am-1');
    const fwPm = extracted.find((s) => s.id === 'fw-pm-1');
    assert.equal(fwAm?.acceptanceStatus, 'accepted');
    assert.equal(fwPm?.acceptanceStatus, 'rejected');
    assert.equal(fwAm?.deepLink, '/strength/index.html');

    const fwOrch = extracted.find((s) => s.id === 'fw-orch-1');
    assert.equal(fwOrch?.acceptanceStatus, 'accepted');

    const cxPend = extracted.find((s) => s.id === 'cx-pend-1');
    assert.equal(cxPend?.acceptanceStatus, 'pending');
    assert.equal(cxPend?.deepLink, '/cruxlab/dist/index.html#plan');

    const cxWeek = extracted.find((s) => s.id === 'cx-week-1');
    assert.equal(cxWeek?.date, '2026-12-13');
    assert.equal(cxWeek?.acceptanceStatus, 'accepted');
    assert.equal(cxWeek?.deepLink, '/cruxlab/dist/index.html#plan');
  });

  it('normalizes legacy 301 links to canonical non-301 URLs', () => {
    assert.equal(
      normalizeDeepLink('/biegatak/?plan=2026-12-08', 'biegatak'),
      '/biegatak/dist/index.html#/coach?plan=2026-12-08',
    );
    assert.equal(normalizeDeepLink('/biegatak/?coach=1', 'biegatak'), '/biegatak/dist/index.html#/coach');
    assert.equal(normalizeDeepLink('/strength/', 'fieldwork'), '/strength/index.html');
    assert.equal(normalizeDeepLink('/cruxlab/', 'cruxlab'), '/cruxlab/dist/index.html#plan');
    assert.equal(normalizeDeepLink('/cruxlab/#coach', 'cruxlab'), '/cruxlab/dist/index.html#coach');
    assert.equal(normalizeDeepLink('/sztab/', 'biegatak'), '/sztab/dist/index.html');
  });

  it('handles context_json string and object in cloudSync note helpers when context is absent', () => {
    const strNote: Record<string, any> = {
      id: 'note-1',
      context_json: JSON.stringify({ kind: 'plan_acceptance', proposalId: 'p-bt' }),
    };
    assert.deepEqual(parsePeerNoteContext(strNote), {
      kind: 'plan_acceptance',
      proposalId: 'p-bt',
    });
    const normalized = normalizeCrossAppNote(strNote);
    assert.deepEqual(normalized.context, { kind: 'plan_acceptance', proposalId: 'p-bt' });
    assert.deepEqual(normalized.context_json, { kind: 'plan_acceptance', proposalId: 'p-bt' });

    assert.deepEqual(
      parsePeerNoteContext({ context_json: { kind: 'fatigue_warning', priority: 'high' } }),
      { kind: 'fatigue_warning', priority: 'high' },
    );
    assert.equal(parsePeerNoteContext({ context_json: '{bad json' }), null);
  });
});
