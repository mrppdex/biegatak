import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot,
  Calendar,
  ChevronDown,
  Dumbbell,
  Flag,
  Loader2,
  Plus,
  Send,
  Settings,
  Sparkles,
  Square,
  Sunrise,
  Trash2,
  Wrench,
} from 'lucide-react';
import { api } from '../../lib/api';
import { cloudSync } from '../../lib/cloudSync';
import { loadRuntimeConfig } from '../../lib/runtimeConfig';
import {
  detectDurableMemoryCandidate,
  setSnapshotOrchestratedPlan,
} from '../../data/snapshotCoach';
import { isMcpCoachPlan, stampPlanAsAthleteOverride } from '../../lib/runningPlanUtils';
import type { UnitSystem } from '../../types/intervals';
import type {
  CoachActionRecord,
  CoachDashboardResponse,
  CoachMessage,
  CoachRoutineKey,
  CoachThread,
  CoachToolTraceItem,
} from '../../types/coach';
import { CoachActionCard } from './CoachActionCard';
import { CoachBriefingRail, type RailTab } from './CoachBriefingRail';
import { CoachMarkdown } from './CoachMarkdown';
import { CoachPlanBanner } from '../CoachPlanBanner';

interface CoachViewProps {
  units?: UnitSystem;
  initialRunId?: string | null;
  initialPlanDate?: string | null;
  configVersion?: number;
  onClearInitialRun?: () => void;
  onClearInitialPlan?: () => void;
  onOpenSettings: () => void;
  onSelectRun3D: (activityId: string) => void;
}

const ROUTINE_BUTTONS: Array<{
  key: CoachRoutineKey;
  label: string;
  icon: typeof Sunrise;
}> = [
  { key: 'briefing', label: 'Day-Before Briefing', icon: Sunrise },
  { key: 'debrief', label: 'Debrief Latest Run', icon: Flag },
  { key: 'weekly', label: 'Weekly Review', icon: Calendar },
  { key: 'interference', label: 'Strength & Climbing Audit', icon: Dumbbell },
  { key: 'block3', label: 'Draft Next Block + 5K TT', icon: Sparkles },
];

export function CoachView({
  units = 'metric',
  initialRunId,
  initialPlanDate,
  configVersion = 0,
  onClearInitialRun,
  onClearInitialPlan,
  onOpenSettings,
  onSelectRun3D,
}: CoachViewProps) {
  const [dashboard, setDashboard] = useState<CoachDashboardResponse | null>(null);
  const [threads, setThreads] = useState<CoachThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<CoachMessage[]>([]);
  const [actionsById, setActionsById] = useState<Record<string, CoachActionRecord>>({});
  const [input, setInput] = useState('');

  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [liveTools, setLiveTools] = useState<CoachToolTraceItem[]>([]);
  const [activeToolName, setActiveToolName] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [mobilePane, setMobilePane] = useState<'chat' | 'briefing'>('chat');
  const [requestedRailTab, setRequestedRailTab] = useState<RailTab | null>(null);
  const [pendingMemory, setPendingMemory] = useState<{ category: string; fact: string } | null>(null);
  const [editingMemory, setEditingMemory] = useState(false);
  const [memoryDraft, setMemoryDraft] = useState('');
  const [savingMemoryCandidate, setSavingMemoryCandidate] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const feedEndRef = useRef<HTMLDivElement>(null);
  const streamBufferRef = useRef('');
  const streamRafRef = useRef<number | null>(null);
  const triggeredInitialRunRef = useRef<string | null>(null);
  const triggeredInitialPlanRef = useRef<string | null>(null);

  const loadDashboardAndThreads = useCallback(async () => {
    const [dashRes, thrRes] = await Promise.all([
      api.getCoachDashboard(),
      api.getCoachThreads(),
    ]);
    setDashboard(dashRes);
    setThreads(thrRes.threads);
    const map: Record<string, CoachActionRecord> = {};
    for (const a of dashRes.pendingActions) map[a.id] = a;
    setActionsById((prev) => ({ ...prev, ...map }));
    return thrRes.threads;
  }, []);

  const loadThreadMessages = useCallback(async (threadId: string) => {
    const res = await api.getCoachMessages(threadId);
    setMessages(res.messages);
    const map: Record<string, CoachActionRecord> = {};
    for (const a of res.actions) map[a.id] = a;
    setActionsById((prev) => ({ ...prev, ...map }));
  }, []);

  useEffect(() => {
    let cancelled = false;
    setStreamError(null);
    loadDashboardAndThreads()
      .then((thrs) => {
        if (cancelled) return;
        if (thrs.length > 0 && !activeThreadId && !initialRunId && !initialPlanDate) {
          setActiveThreadId(thrs[0].id);
          loadThreadMessages(thrs[0].id).catch((err: any) => {
            if (!cancelled) setStreamError(err?.message || 'Failed to load coaching thread');
          });
        }
      })
      .catch((err: any) => {
        if (!cancelled) setStreamError(err?.message || 'Failed to load coach dashboard');
      });
    return () => {
      cancelled = true;
    };
  }, [configVersion]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (streamRafRef.current !== null) {
        cancelAnimationFrame(streamRafRef.current);
        streamRafRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const feed = feedRef.current;
    if (!feed) return;
    if (streaming) {
      const distFromBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight;
      if (distFromBottom < 140) {
        feed.scrollTop = feed.scrollHeight;
      }
    } else {
      feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, streamText, liveTools, streaming]);

  const sendTurn = useCallback(
    async (opts: { message?: string; routine?: CoachRoutineKey; runId?: string; forceNewThread?: boolean }) => {
      if (streaming) return;
      setStreamError(null);
      setStreaming(true);
      streamBufferRef.current = '';
      if (streamRafRef.current !== null) {
        cancelAnimationFrame(streamRafRef.current);
        streamRafRef.current = null;
      }
      setStreamText('');
      setLiveTools([]);
      setActiveToolName(null);

      const flushStreamBuffer = () => {
        if (streamRafRef.current !== null) {
          cancelAnimationFrame(streamRafRef.current);
          streamRafRef.current = null;
        }
        setStreamText(streamBufferRef.current);
      };

      const targetThreadId = opts.forceNewThread ? undefined : activeThreadId || undefined;
      if (opts.message) {
        const candidate = detectDurableMemoryCandidate(opts.message);
        if (candidate) {
          setPendingMemory(candidate);
          setEditingMemory(false);
          setMemoryDraft(candidate.fact);
        }
      }

      const optimisticText =
        opts.message ||
        (opts.routine === 'debrief' && opts.runId
          ? `Run scientific post-run debrief for ${opts.runId}`
          : ROUTINE_BUTTONS.find((b) => b.key === opts.routine)?.label || 'Coaching request');

      const optimisticMsg: CoachMessage = {
        id: Date.now(),
        threadId: targetThreadId || 'pending',
        role: 'user',
        content: optimisticText,
        toolTrace: [],
        actionIds: [],
        model: null,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => (opts.forceNewThread ? [optimisticMsg] : [...prev, optimisticMsg]));

      const controller = new AbortController();
      abortRef.current = controller;
      let resolvedThreadId = targetThreadId;

      try {
        await api.streamCoachChat(
          {
            threadId: targetThreadId,
            message: opts.message,
            routine: opts.routine,
            runId: opts.runId,
          },
          (event, data) => {
            if (event === 'thread_created') {
              resolvedThreadId = data.id;
              setActiveThreadId(data.id);
              setThreads((prev) => [data, ...prev]);
            } else if (event === 'tool_start') {
              setActiveToolName(data.name);
            } else if (event === 'tool_done') {
              setActiveToolName(null);
              setLiveTools((prev) => [...prev, data]);
              if (data.action) {
                setActionsById((prev) => ({ ...prev, [data.action.id]: data.action }));
              }
            } else if (event === 'delta') {
              streamBufferRef.current += data.text || '';
              if (streamRafRef.current === null) {
                streamRafRef.current = requestAnimationFrame(() => {
                  streamRafRef.current = null;
                  setStreamText(streamBufferRef.current);
                });
              }
            } else if (event === 'error') {
              flushStreamBuffer();
              setStreamError(data.error || 'Coach error');
            } else if (event === 'done') {
              flushStreamBuffer();
              resolvedThreadId = data.threadId;
            }
          },
          controller.signal
        );

        if (resolvedThreadId) {
          await loadThreadMessages(resolvedThreadId);
        }
        await loadDashboardAndThreads();
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          setStreamError(err?.message || 'Failed to reach AI coach.');
        }
      } finally {
        if (streamRafRef.current !== null) {
          cancelAnimationFrame(streamRafRef.current);
          streamRafRef.current = null;
        }
        streamBufferRef.current = '';
        setStreaming(false);
        setStreamText('');
        setLiveTools([]);
        setActiveToolName(null);
        abortRef.current = null;
      }
    },
    [activeThreadId, streaming, loadDashboardAndThreads, loadThreadMessages]
  );

  // Trigger targeted run debrief when deep-linked from RunView (#/coach?run=iXXXX)
  useEffect(() => {
    if (
      initialRunId &&
      dashboard?.configured &&
      triggeredInitialRunRef.current !== initialRunId
    ) {
      triggeredInitialRunRef.current = initialRunId;
      sendTurn({ routine: 'debrief', runId: initialRunId, forceNewThread: true });
      onClearInitialRun?.();
    }
  }, [initialRunId, dashboard?.configured, sendTurn, onClearInitialRun]);

  // Trigger Pattern Lab forecast-guided planning when deep-linked (#/coach?plan=YYYY-MM-DD)
  useEffect(() => {
    if (
      initialPlanDate &&
      dashboard?.configured &&
      triggeredInitialPlanRef.current !== initialPlanDate
    ) {
      triggeredInitialPlanRef.current = initialPlanDate;
      sendTurn({
        message: `Run a pre-run planning analysis for ${initialPlanDate}: call \`get_today_run_forecast\` (date="${initialPlanDate}"), \`get_readiness_and_wellness\`, \`get_planned_schedule\`, \`get_weather_forecast\`, and \`get_shoe_ledger\`. Use Pattern Lab's predicted Flow Index, phenotype odds, Shapley drivers, and any active CART rules to advise how I should execute or adjust ${initialPlanDate}'s run (and stage a \`propose_workout_action\` card if an adjustment is warranted).`,
        forceNewThread: true,
      });
      onClearInitialPlan?.();
    }
  }, [initialPlanDate, dashboard?.configured, sendTurn, onClearInitialPlan]);

  const handleNewThread = () => {
    setActiveThreadId(null);
    setMessages([]);
    setStreamError(null);
  };

  const handleSelectThread = async (id: string) => {
    setActiveThreadId(id);
    setStreamError(null);
    try {
      await loadThreadMessages(id);
    } catch (err: any) {
      setStreamError(err?.message || 'Failed to load coaching thread');
    }
  };

  const handleDeleteThread = async () => {
    if (!activeThreadId) return;
    setStreamError(null);
    try {
      await api.deleteCoachThread(activeThreadId);
      const remaining = threads.filter((t) => t.id !== activeThreadId);
      setThreads(remaining);
      if (remaining.length > 0) {
        setActiveThreadId(remaining[0].id);
        await loadThreadMessages(remaining[0].id);
      } else {
        setActiveThreadId(null);
        setMessages([]);
      }
    } catch (err: any) {
      setStreamError(err?.message || 'Failed to delete coaching thread');
    }
  };

  const handleApproveAction = async (id: string) => {
    const activePlan = dashboard?.orchestratedPlan;
    const mcpActive = isMcpCoachPlan(activePlan);
    if (
      mcpActive &&
      typeof window !== 'undefined' &&
      typeof window.confirm === 'function' &&
      !window.confirm(
        'An active MCP Coach Plan is present. Approving this local workout change will mark the plan as a local athlete override. Continue?',
      )
    ) {
      return;
    }
    try {
      const res = await api.approveCoachAction(id);
      setActionsById((prev) => ({ ...prev, [id]: res.action }));
      if (mcpActive && activePlan) {
        const stamped = stampPlanAsAthleteOverride(activePlan);
        if (stamped) setSnapshotOrchestratedPlan(stamped);
      }
      await loadDashboardAndThreads();
    } catch (err: any) {
      setStreamError(err?.message || 'Failed to approve coach action');
      throw err;
    }
  };

  const handleRejectAction = async (id: string) => {
    try {
      const res = await api.rejectCoachAction(id);
      setActionsById((prev) => ({ ...prev, [id]: res.action }));
    } catch (err: any) {
      setStreamError(err?.message || 'Failed to dismiss coach action');
      throw err;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    const isTouch = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
    if (isTouch) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (input.trim() && !streaming) {
        const text = input.trim();
        setInput('');
        sendTurn({ message: text });
      }
    }
  };

  return (
    <div className="coach-layout">
      {/* Mobile Pane Switcher (visible <= 1080px) */}
      <div className="coach-mobile-switcher" role="tablist" aria-label="Coach workspace panes">
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === 'chat'}
          className={`btn ${mobilePane === 'chat' ? 'btn-primary' : ''}`}
          onClick={() => setMobilePane('chat')}
        >
          <Bot size={14} aria-hidden="true" />
          <span>Coach Chat</span>
          {streaming && (
            <span
              className="spin"
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                border: '1.5px solid #fff',
                borderTopColor: 'transparent',
                display: 'inline-block',
              }}
            />
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === 'briefing'}
          className={`btn ${mobilePane === 'briefing' ? 'btn-primary' : ''}`}
          onClick={() => setMobilePane('briefing')}
        >
          <span>Briefing &amp; Data</span>
          {dashboard?.readiness?.verdict && (
            <span
              className={`pill ${
                dashboard.readiness.verdict === 'GREEN'
                  ? 'pill-hit'
                  : dashboard.readiness.verdict === 'AMBER'
                  ? 'pill-warn'
                  : 'pill-hot'
              }`}
              style={{ fontSize: '0.6rem', padding: '0.1rem 0.4rem' }}
            >
              {dashboard.readiness.verdict}
            </span>
          )}
        </button>
      </div>

      <section className={`coach-main card ${mobilePane !== 'chat' ? 'coach-pane-hidden-mobile' : ''}`}>
        {/* Top Coach Header & Thread Switcher */}
        <div className="coach-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
            <span className="coach-avatar">
              <Bot size={16} />
            </span>
            <div>
              <div className="card-eyebrow">Gemini Scientific Running Coach</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <select
                  aria-label="Coaching threads"
                  className="coach-thread-select"
                  value={activeThreadId || ''}
                  onChange={(e) => {
                    if (e.target.value) handleSelectThread(e.target.value);
                    else handleNewThread();
                  }}
                >
                  <option value="">+ New Coaching Session</option>
                  {threads.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title} ({t.updatedAt.slice(0, 10)})
                    </option>
                  ))}
                </select>
                {activeThreadId && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ height: 28, padding: '0 6px' }}
                    onClick={handleDeleteThread}
                    aria-label="Delete current thread"
                    title="Delete current thread"
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
            {dashboard?.activeModel && (
              <button
                type="button"
                className="pill pill-cool"
                onClick={onOpenSettings}
                title="Switch AI provider or model in Settings"
                style={{ cursor: 'pointer' }}
              >
                {dashboard.activeProvider === 'agy'
                  ? 'Google AI Ultra'
                  : dashboard.activeProvider === 'deepseek'
                  ? 'DeepSeek API'
                  : 'AI Studio'}{' '}
                · {dashboard.activeModel}
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setRequestedRailTab('abilities');
                setMobilePane('briefing');
              }}
              title="Edit current abilities, benchmark race, and dated goals"
            >
              Abilities &amp; Goals
            </button>
            <button type="button" className="btn" onClick={handleNewThread}>
              <Plus size={14} />
              New Chat
            </button>
          </div>
        </div>

        <CoachPlanBanner
          orchestratedPlan={dashboard?.orchestratedPlan}
          compact
        />

        {/* One-Click Scientific Routine Bar */}
        <div className="coach-routine-bar">
          {ROUTINE_BUTTONS.map((rb) => {
            const Icon = rb.icon;
            return (
              <button
                key={rb.key}
                type="button"
                className="coach-routine-btn"
                disabled={streaming}
                onClick={() => sendTurn({ routine: rb.key, forceNewThread: true })}
              >
                <Icon size={13} />
                <span>{rb.label}</span>
              </button>
            );
          })}
        </div>

        {/* Setup Banner if neither Google AI Ultra (agy), Gemini API key, nor DeepSeek API key is configured */}
        {dashboard && !dashboard.configured && (
          <div className="coach-setup-banner">
            <div>
              <strong>
                {loadRuntimeConfig().mode === 'snapshot'
                  ? 'Public Snapshot Coach Preview (Sample Threads Active)'
                  : 'Connect AI Coach (Google AI Ultra, AI Studio, or DeepSeek)'}
              </strong>
              <p style={{ margin: '0.25rem 0 0', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                {loadRuntimeConfig().mode === 'snapshot'
                  ? 'Browse pre-populated coaching debriefs, clickable [Run:] 3D replays, readiness telemetry, and memories below. To run live interactive chat against this snapshot, paste a browser-local Gemini or DeepSeek API key in Settings.'
                  : 'Your physiological telemetry, HRV readiness, Pattern Lab forecast, VDOT, weather, and shoe ledger are live on the right. Select an AI provider or paste a Gemini / DeepSeek API key in Settings to activate live chat.'}
              </p>
            </div>
            <button type="button" className="btn btn-primary" onClick={onOpenSettings}>
              <Settings size={14} />
              Configure AI Provider
            </button>
          </div>
        )}

        {/* Chat Feed */}
        <div ref={feedRef} className="coach-feed" aria-live="polite">
          {messages.length === 0 && !streaming && (
            <div className="coach-empty">
              <Sparkles size={26} color="var(--accent-blaze)" />
              <h2 className="serif" style={{ margin: '0.4rem 0 0.25rem', fontSize: '1.55rem', fontWeight: 400 }}>
                Ready to Guide Your Training, {dashboard?.profile.athleteName || 'Runner'}
              </h2>
              <p style={{ margin: 0, maxWidth: 520, fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                Ask anything about your readiness, Daniels VDOT pacing, HR-capped workouts, strength/climbing interference from Pattern Lab, or click a scientific routine above. Any calendar edits require your explicit approval.
              </p>
            </div>
          )}

          {messages.map((m) => (
            <div key={m.id} className={`coach-msg coach-msg-${m.role}`}>
              <div className="coach-msg-meta">
                <span className="mono">{m.role === 'user' ? 'You' : 'Running Coach'}</span>
                {m.model && <span className="mono" style={{ opacity: 0.65 }}>{m.model}</span>}
              </div>

              {m.role === 'assistant' && m.toolTrace && m.toolTrace.length > 0 && (
                <details className="coach-tools-drawer">
                  <summary>
                    <Wrench size={12} />
                    <span>Inspected {m.toolTrace.length} telemetry source{m.toolTrace.length > 1 ? 's' : ''}</span>
                    <ChevronDown size={12} />
                  </summary>
                  <ul>
                    {m.toolTrace.map((t, i) => (
                      <li key={i}>
                        <code>{t.name}</code>: {t.summary}
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              {m.role === 'user' ? (
                <div className="coach-user-bubble">{m.content}</div>
              ) : (
                <CoachMarkdown text={m.content} onSelectRun3D={onSelectRun3D} />
              )}

              {m.actionIds &&
                m.actionIds.map((aid) =>
                  actionsById[aid] ? (
                    <CoachActionCard
                      key={aid}
                      action={actionsById[aid]}
                      onApprove={handleApproveAction}
                      onReject={handleRejectAction}
                    />
                  ) : null
                )}
            </div>
          ))}

          {streaming && (
            <div className="coach-msg coach-msg-assistant">
              <div className="coach-msg-meta">
                <span className="mono">Running Coach</span>
                <span className="mono" style={{ color: 'var(--accent-blaze)' }}>thinking…</span>
              </div>
              {(activeToolName || liveTools.length > 0) && (
                <div className="coach-live-tools">
                  {liveTools.map((t, idx) => (
                    <span key={idx} className="pill pill-neutral">
                      ✓ {t.summary}
                    </span>
                  ))}
                  {activeToolName && (
                    <span className="pill pill-cool">
                      <Loader2 size={11} className="spin" /> {activeToolName}…
                    </span>
                  )}
                </div>
              )}
              {streamText && <CoachMarkdown text={streamText} onSelectRun3D={onSelectRun3D} />}
            </div>
          )}

          {streamError && (
            <div className="coach-error-box mono" role="alert">
              {streamError}
            </div>
          )}
          <div ref={feedEndRef} />
        </div>

        {pendingMemory && (
          <div
            className="coach-memory-prompt"
            role="status"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '0.45rem',
              padding: '0.55rem 0.75rem',
              margin: '0 0.75rem 0.45rem',
              borderRadius: 10,
              border: '1px solid rgba(56, 189, 248, 0.35)',
              background: 'rgba(56, 189, 248, 0.08)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                <span className="pill pill-cool" style={{ fontSize: '0.68rem' }}>
                  Save to Memory?
                </span>
                <span className="pill pill-neutral mono" style={{ fontSize: '0.64rem' }}>
                  {pendingMemory.category}
                </span>
                {!editingMemory && (
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    “{pendingMemory.fact}”
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ height: 24, padding: '0 0.55rem', fontSize: '0.7rem' }}
                  disabled={savingMemoryCandidate}
                  onClick={async () => {
                    const factToSave = (editingMemory ? memoryDraft : pendingMemory.fact).trim();
                    if (!factToSave) return;
                    setSavingMemoryCandidate(true);
                    try {
                      await api.addCoachMemory(pendingMemory.category, factToSave);
                      cloudSync.scheduleSync();
                      setPendingMemory(null);
                      setEditingMemory(false);
                      await loadDashboardAndThreads();
                    } finally {
                      setSavingMemoryCandidate(false);
                    }
                  }}
                >
                  Memorize
                </button>
                {!editingMemory && (
                  <button
                    type="button"
                    className="btn"
                    style={{ height: 24, padding: '0 0.55rem', fontSize: '0.7rem' }}
                    onClick={() => {
                      setMemoryDraft(pendingMemory.fact);
                      setEditingMemory(true);
                    }}
                  >
                    Edit
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ height: 24, padding: '0 0.5rem', fontSize: '0.7rem' }}
                  onClick={() => {
                    setPendingMemory(null);
                    setEditingMemory(false);
                  }}
                >
                  Dismiss
                </button>
              </div>
            </div>
            {editingMemory && (
              <input
                type="text"
                className="coach-input-sm"
                value={memoryDraft}
                onChange={(e) => setMemoryDraft(e.target.value)}
                aria-label="Edit memory fact"
              />
            )}
          </div>
        )}

        {/* Composer */}
        <form
          className="coach-composer"
          onSubmit={(e) => {
            e.preventDefault();
            if (input.trim() && !streaming) {
              const text = input.trim();
              setInput('');
              sendTurn({ message: text });
            }
          }}
        >
          <textarea
            rows={2}
            aria-label="Message Running Coach"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              dashboard?.configured
                ? 'Ask your coach about HRV readiness, next-block workouts, Pattern Lab drivers, or race pacing…'
                : 'Local Coach active (add DeepSeek or Gemini key in Settings for full AI)…'
            }
            disabled={streaming}
          />
          {streaming ? (
            <button
              type="button"
              className="btn"
              onClick={() => abortRef.current?.abort()}
              title="Stop generating"
            >
              <Square size={14} />
              Stop
            </button>
          ) : (
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!input.trim()}
            >
              <Send size={14} />
              Send
            </button>
          )}
        </form>
      </section>

      <CoachBriefingRail
        className={mobilePane !== 'briefing' ? 'coach-pane-hidden-mobile' : ''}
        units={units}
        dashboard={dashboard}
        requestedTab={requestedRailTab}
        onTabHandled={() => setRequestedRailTab(null)}
        onProfileUpdated={async () => {
          await loadDashboardAndThreads();
        }}
        onAskPrompt={(prompt) => {
          setMobilePane('chat');
          sendTurn({ message: prompt });
        }}
        onAddMemory={async (cat, fact) => {
          await api.addCoachMemory(cat, fact);
          await loadDashboardAndThreads();
        }}
        onDeleteMemory={async (id) => {
          await api.deleteCoachMemory(id);
          await loadDashboardAndThreads();
        }}
      />
    </div>
  );
}
