import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api, LiveApiError } from './lib/api';
import { cloudSync, type CloudSyncStatus } from './lib/cloudSync';
import {
  evaluateRunningHandoffNotes,
  extractRecentLiveRunsForSync,
  isSnapshotOverviewData,
  normalizeRunActivityToLoadEvent,
} from './lib/crossAppCoach';
import {
  clearBackendSession,
  loadRuntimeConfig,
  resetToSnapshotMode,
  setLocalConfigUpdatedAt,
} from './lib/runtimeConfig';
import { loadViewConfig, saveViewConfig } from './lib/viewConfig';
import type { OverviewResponse, ViewConfig } from './types/intervals';
import type { AuthUser } from './types/auth';
import { TopBar } from './components/TopBar';
import { CrossAppCalendarDrawer } from './components/CrossAppCalendarDrawer';
import { SettingsDialog } from './components/SettingsDialog';
import { AuthDialog } from './components/AuthDialog';
import { IntervalsOnboardingCard } from './components/IntervalsOnboardingCard';
import { CommandCenter } from './components/CommandCenter/CommandCenter';

declare const __APP_VERSION__: string;
declare const __APP_GIT_DATE__: string | null;

const BUILD_APP_VERSION = typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__ ? __APP_VERSION__ : '1.0.0';
const BUILD_APP_GIT_DATE =
  typeof __APP_GIT_DATE__ !== 'undefined' &&
  typeof __APP_GIT_DATE__ === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(__APP_GIT_DATE__)
    ? __APP_GIT_DATE__
    : null;

const RunView = lazy(() => import('./components/RunView/RunView').then((m) => ({ default: m.RunView })));
const PatternLab = lazy(() => import('./components/PatternLab/PatternLab').then((m) => ({ default: m.PatternLab })));
const CoachView = lazy(() => import('./components/Coach/CoachView').then((m) => ({ default: m.CoachView })));
const AdminPanel = lazy(() => import('./components/Admin/AdminPanel').then((m) => ({ default: m.AdminPanel })));

function ViewLoadingFallback({ label }: { label: string }) {
  return (
    <div style={{ minHeight: '64dvh', display: 'grid', placeItems: 'center', padding: '1.5rem' }}>
      <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
        <RefreshCw size={26} className="spin" color="var(--accent-blaze)" aria-hidden="true" />
        <p className="mono" style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-muted)' }}>
          {label}
        </p>
      </div>
    </div>
  );
}

type RouteState =
  | { page: 'command'; runId: null }
  | { page: 'patterns'; runId: null }
  | { page: 'coach'; runId: null; initialRunId?: string | null; initialPlanDate?: string | null }
  | { page: 'admin'; runId: null }
  | { page: 'run'; runId: string };

function parseHash(): RouteState {
  const h = window.location.hash;
  const runMatch = h.match(/^#\/run\/([^/?#]+)/);
  if (runMatch) return { page: 'run', runId: decodeURIComponent(runMatch[1]) };
  if (h.startsWith('#/patterns')) return { page: 'patterns', runId: null };
  if (h.startsWith('#/admin')) return { page: 'admin', runId: null };
  if (h.startsWith('#/coach')) {
    const qIdx = h.indexOf('?');
    let initialRunId: string | null = null;
    let initialPlanDate: string | null = null;
    if (qIdx >= 0) {
      const qs = new URLSearchParams(h.slice(qIdx + 1));
      initialRunId = qs.get('run');
      initialPlanDate = qs.get('plan') || qs.get('planDate');
    }
    return { page: 'coach', runId: null, initialRunId, initialPlanDate };
  }
  if ((!h || h === '#' || h === '#/') && typeof window !== 'undefined' && window.location.search) {
    const qs = new URLSearchParams(window.location.search);
    if (qs.get('coach') === '1' || qs.has('planDate') || qs.has('plan')) {
      return {
        page: 'coach',
        runId: null,
        initialRunId: qs.get('run'),
        initialPlanDate: qs.get('planDate') || qs.get('plan'),
      };
    }
  }
  return { page: 'command', runId: null };
}

export function App() {
  const [config, setConfig] = useState<ViewConfig>(() => loadViewConfig());
  const [allSports, setAllSports] = useState(false);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [loadingMoreRoutes, setLoadingMoreRoutes] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [route, setRoute] = useState<RouteState>(() => parseHash());
  const [originPage, setOriginPage] = useState<'command' | 'patterns' | 'coach'>('command');
  const [activeRunName, setActiveRunName] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [configVersion, setConfigVersion] = useState(0);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [cloudStatus, setCloudStatus] = useState<CloudSyncStatus>(() => cloudSync.getStatus());
  const [authInitialMode, setAuthInitialMode] = useState<'cloud' | 'invite' | 'recovery' | 'live'>('cloud');
  const [inviteToken, setInviteToken] = useState<string>('');
  const [intervalsConfigured, setIntervalsConfigured] = useState(true);
  const [appMeta, setAppMeta] = useState<{ version: string; gitUpdatedAt: string | null }>({
    version: BUILD_APP_VERSION,
    gitUpdatedAt: BUILD_APP_GIT_DATE,
  });
  const allSportsRef = useRef(allSports);
  allSportsRef.current = allSports;
  const loadSeqRef = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/shared/app-versions.json', { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const entry = data?.apps?.biegatak;
        if (!entry || typeof entry !== 'object') return;
        const nextVersion =
          typeof entry.version === 'string' && entry.version.trim() ? entry.version.trim() : BUILD_APP_VERSION;
        const remoteDate =
          typeof entry.gitUpdatedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.gitUpdatedAt.trim())
            ? entry.gitUpdatedAt.trim()
            : null;
        setAppMeta((prev) => ({
          version: nextVersion,
          gitUpdatedAt: remoteDate ?? prev.gitUpdatedAt,
        }));
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const updateConfig = useCallback((next: ViewConfig) => {
    setConfig(next);
    saveViewConfig(next);
    cloudSync.schedulePush();
  }, []);

  const loadOverview = useCallback(
    async (includeAll: boolean, opts?: { pushCloudState?: boolean }) => {
      const reqSeq = ++loadSeqRef.current;
      setLoading(true);
      setError(null);
      try {
        const cfg = loadRuntimeConfig();
        if (cfg.mode === 'live') {
          try {
            const status = await api.getStatus();
            if (reqSeq !== loadSeqRef.current) return;
            setCurrentUser(status.user ?? null);
            setIntervalsConfigured(Boolean(status.configured));
            if (!status.configured) {
              setOverview(null);
              return;
            }
          } catch (statusErr: any) {
            if (statusErr instanceof LiveApiError && statusErr.status === 401) {
              clearBackendSession({ silentTimestamp: true });
              setCurrentUser(null);
              setIntervalsConfigured(true);
              setNotice('Live Backend session expired. Open your Account menu to reconnect.');
              const fallbackData = await api.getOverview(includeAll);
              if (reqSeq !== loadSeqRef.current) return;
              setOverview(fallbackData);
              return;
            }
            throw statusErr;
          }
        } else {
          setCurrentUser(null);
          setIntervalsConfigured(true);
        }
        const data = await api.getOverview(includeAll);
        if (reqSeq !== loadSeqRef.current) return;
        setOverview(data);

        const isLiveRealOverview = cfg.mode === 'live' && !isSnapshotOverviewData(data, cfg.mode);
        if (isLiveRealOverview) {
          try {
            const complianceByActivityId: Record<string, number> = {};
            for (const a of data.activities ?? []) {
              if (a?.id && typeof a.compliance === 'number') {
                complianceByActivityId[String(a.id)] = a.compliance;
              }
            }
            window.localStorage.setItem(
              'biegatak.intervalsEventsCache.v1',
              JSON.stringify({
                updatedAt: new Date().toISOString(),
                events: data.events ?? [],
                complianceByActivityId,
              }),
            );
          } catch {
            // ignore storage quota errors
          }

          if (cloudSync.getStatus().user) {
            const recentRuns = extractRecentLiveRunsForSync(data, cfg.mode);
            let loadPushError: string | null = null;
            if (recentRuns.length > 0) {
              const events = recentRuns.map(normalizeRunActivityToLoadEvent);
              const handoffNotes = evaluateRunningHandoffNotes(recentRuns);
              const pushRes = await cloudSync.pushLoadEvents(events);
              if (!pushRes.ok && pushRes.error) {
                loadPushError = pushRes.error;
              }
              for (const n of handoffNotes) {
                await cloudSync.createPeerNote(n);
              }
            }
            await cloudSync.flushCrossAppQueue();
            if (opts?.pushCloudState) {
              setLocalConfigUpdatedAt(Date.now());
              await cloudSync.syncNow('push', { pullBeforePush: true });
              await cloudSync.refreshCrossAppContext().catch(() => {});
              const postStatus = cloudSync.getStatus();
              if (postStatus.state === 'error' || loadPushError) {
                setNotice(
                  `Intervals.icu synced, but cloud sync encountered an issue (${postStatus.error || loadPushError}). Will retry automatically.`,
                );
              }
            }
          }
        }
      } catch (err: any) {
        if (reqSeq !== loadSeqRef.current) return;
        setError(err?.message || 'Could not load Intervals.icu overview');
      } finally {
        if (reqSeq === loadSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    void loadOverview(allSports);
  }, [allSports, loadOverview]);

  useEffect(() => {
    const unsub = cloudSync.subscribe((st) => setCloudStatus(st));
    cloudSync
      .init()
      .then((res) => {
        if (res.user) {
          setConfig(loadViewConfig());
          setConfigVersion((v) => v + 1);
          void loadOverview(allSportsRef.current);
        }
        if (res.callbackType === 'invite' && res.inviteToken) {
          setInviteToken(res.inviteToken);
          setAuthInitialMode('invite');
          setAuthOpen(true);
        } else if (res.callbackType === 'recovery') {
          setAuthInitialMode('recovery');
          setAuthOpen(true);
        }
      })
      .catch(() => {});
    return () => {
      unsub();
    };
  }, [loadOverview]);

  useEffect(() => {
    const onHash = () => {
      const next = parseHash();
      setRoute(next);
      if (next.page !== 'run') setActiveRunName(null);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const openRun = useCallback(
    (id: string) => {
      if (route.page === 'patterns' || route.page === 'command' || route.page === 'coach') {
        setOriginPage(route.page);
      }
      window.location.hash = `#/run/${encodeURIComponent(id)}`;
      setRoute({ page: 'run', runId: id });
    },
    [route.page]
  );

  const goCommandCenter = useCallback(() => {
    window.location.hash = '#/';
    setRoute({ page: 'command', runId: null });
    setActiveRunName(null);
  }, []);

  const goPatternLab = useCallback(() => {
    window.location.hash = '#/patterns';
    setRoute({ page: 'patterns', runId: null });
    setActiveRunName(null);
  }, []);

  const goAdmin = useCallback(() => {
    window.location.hash = '#/admin';
    setRoute({ page: 'admin', runId: null });
    setActiveRunName(null);
  }, []);

  const goCoach = useCallback((opts?: string | { runId?: string; planDate?: string }) => {
    const runId = typeof opts === 'string' ? opts : opts?.runId;
    const planDate = typeof opts === 'object' ? opts?.planDate : undefined;
    if (runId) {
      window.location.hash = `#/coach?run=${encodeURIComponent(runId)}`;
    } else if (planDate) {
      window.location.hash = `#/coach?plan=${encodeURIComponent(planDate)}`;
    } else {
      window.location.hash = '#/coach';
    }
    setRoute({
      page: 'coach',
      runId: null,
      initialRunId: runId || null,
      initialPlanDate: planDate || null,
    });
    setActiveRunName(null);
  }, []);

  const handleBackFromRun = useCallback(() => {
    if (originPage === 'patterns') goPatternLab();
    else if (originPage === 'coach') goCoach();
    else goCommandCenter();
  }, [originPage, goPatternLab, goCoach, goCommandCenter]);

  const handleSync = async () => {
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      const cfg = loadRuntimeConfig();
      await api.syncAll();
      await loadOverview(allSports, { pushCloudState: cfg.mode === 'live' });
      if (cfg.mode === 'snapshot') {
        setNotice(
          'Public Snapshot active — showing synthetic Chamonix telemetry. Configure an external backend in Settings for live Intervals.icu sync.'
        );
      }
    } catch (err: any) {
      setError(err?.message || 'Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  const handleResetToSnapshot = () => {
    resetToSnapshotMode();
    setCurrentUser(null);
    setIntervalsConfigured(true);
    setError(null);
    setNotice('Switched back to Public Snapshot mode.');
    setConfigVersion((v) => v + 1);
    if (route.page === 'admin') {
      goCommandCenter();
    }
    loadOverview(allSports);
  };

  const handleAuthSuccess = (user: AuthUser) => {
    setCurrentUser(user);
    setError(null);
    setNotice(null);
    setConfigVersion((v) => v + 1);
    loadOverview(allSports);
  };

  const handleDisconnectLiveBackend = async () => {
    try {
      if (loadRuntimeConfig().mode === 'live') {
        await api.logout();
      }
    } catch {
      // ignore logout network errors
    }
    const prevBackendUrl = loadRuntimeConfig().backendUrl;
    clearBackendSession();
    await cloudSync.syncLiveBackendCredentials({
      mode: 'snapshot',
      backendUrl: prevBackendUrl,
      backendToken: '',
    });
    setCurrentUser(null);
    setIntervalsConfigured(true);
    setError(null);
    setNotice('Disconnected Live Backend. Switched to Public Snapshot.');
    setConfigVersion((v) => v + 1);
    if (route.page === 'admin') {
      goCommandCenter();
    }
    loadOverview(allSports);
  };

  const handleMasterSignOut = async () => {
    try {
      if (loadRuntimeConfig().mode === 'live') {
        await api.logout();
      }
    } catch {
      // ignore logout network errors
    }
    await cloudSync.signOut(true);
    setCurrentUser(null);
    setIntervalsConfigured(true);
    setError(null);
    setNotice('Signed out of Cloud Account and Live Backend.');
    setConfigVersion((v) => v + 1);
    if (route.page === 'admin') {
      goCommandCenter();
    }
    loadOverview(allSports);
  };

  const handleLoadMoreRoutes = async () => {
    setLoadingMoreRoutes(true);
    try {
      await api.syncMoreRoutes(40);
      await loadOverview(allSports);
    } finally {
      setLoadingMoreRoutes(false);
    }
  };

  return (
    <div>
      <TopBar
        athlete={overview?.athlete ?? null}
        currentUser={currentUser}
        cloudUser={cloudStatus.user}
        cloudSyncState={cloudStatus.state}
        activePage={route.page}
        activeRunName={route.page === 'run' ? activeRunName || route.runId : null}
        backLabel={
          originPage === 'patterns'
            ? 'Pattern Lab'
            : originPage === 'coach'
            ? 'Running Coach'
            : 'Command Center'
        }
        onNavigateHome={goCommandCenter}
        onNavigatePatterns={goPatternLab}
        onNavigateCoach={() => goCoach()}
        onNavigateAdmin={goAdmin}
        onBackFromRun={handleBackFromRun}
        units={config.units}
        onToggleUnits={() =>
          updateConfig({
            ...config,
            units: config.units === 'metric' ? 'imperial' : 'metric',
          })
        }
        allSports={allSports}
        onToggleAllSports={() => setAllSports((v) => !v)}
        syncing={syncing}
        lastSyncAt={overview?.lastSyncAt ?? null}
        onSync={handleSync}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenCalendar={() => setCalendarOpen(true)}
        onOpenAuth={() => {
          setAuthInitialMode('cloud');
          setAuthOpen(true);
        }}
        onSignOut={handleDisconnectLiveBackend}
        onOpenLayers={route.page === 'run' ? () => setLayersOpen(true) : undefined}
      />

      {error && (
        <div
          role="alert"
          style={{
            margin: '0.75rem max(0.85rem, var(--safe-right)) 0 max(0.85rem, var(--safe-left))',
            padding: '0.75rem 1rem',
            borderRadius: 'var(--radius-md)',
            background: 'var(--accent-crimson-soft)',
            border: '1px solid rgba(244,63,94,0.35)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.75rem',
            fontSize: '0.84rem',
          }}
        >
          <span>{error}</span>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {loadRuntimeConfig().mode === 'live' && (
              <button type="button" className="btn" onClick={handleResetToSnapshot}>
                Switch to Public Snapshot
              </button>
            )}
            <button type="button" className="btn btn-primary" onClick={() => setSettingsOpen(true)}>
              Check Settings
            </button>
          </div>
        </div>
      )}

      {notice && !error && (
        <div
          role="status"
          style={{
            margin: '0.75rem max(0.85rem, var(--safe-right)) 0 max(0.85rem, var(--safe-left))',
            padding: '0.65rem 1rem',
            borderRadius: 'var(--radius-md)',
            background: 'var(--accent-cobalt-soft)',
            border: '1px solid rgba(56,189,248,0.35)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.75rem',
            fontSize: '0.82rem',
          }}
        >
          <span>{notice}</span>
          <button type="button" className="btn btn-ghost" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      {route.page === 'run' ? (
        <Suspense fallback={<ViewLoadingFallback label="Loading 3D Run Replay…" />}>
          <RunView
            activityId={route.runId}
            config={config}
            maptilerKey={overview?.mapConfig.maptilerKey}
            onChangeConfig={updateConfig}
            onTitleLoaded={setActiveRunName}
            layersOpen={layersOpen}
            onCloseLayers={() => setLayersOpen(false)}
            onOpenLayers={() => setLayersOpen(true)}
            onDebriefWithCoach={(id) => goCoach(id)}
          />
        </Suspense>
      ) : route.page === 'patterns' ? (
        <Suspense fallback={<ViewLoadingFallback label="Loading Pattern Lab…" />}>
          <PatternLab
            units={config.units}
            configVersion={configVersion}
            onSelectRun3D={openRun}
            onPlanWithCoach={(date) => goCoach({ planDate: date })}
          />
        </Suspense>
      ) : route.page === 'coach' ? (
        <Suspense fallback={<ViewLoadingFallback label="Loading Running Coach…" />}>
          <CoachView
            units={config.units}
            initialRunId={route.initialRunId}
            initialPlanDate={route.initialPlanDate}
            onClearInitialRun={() =>
              setRoute((r) => (r.page === 'coach' ? { ...r, initialRunId: null } : r))
            }
            onClearInitialPlan={() =>
              setRoute((r) => (r.page === 'coach' ? { ...r, initialPlanDate: null } : r))
            }
            configVersion={configVersion}
            onOpenSettings={() => setSettingsOpen(true)}
            onSelectRun3D={openRun}
          />
        </Suspense>
      ) : route.page === 'admin' ? (
        <Suspense fallback={<ViewLoadingFallback label="Loading Admin Panel…" />}>
          <AdminPanel currentUser={currentUser} />
        </Suspense>
      ) : loadRuntimeConfig().mode === 'live' && !intervalsConfigured && !loading ? (
        <IntervalsOnboardingCard
          displayName={currentUser?.displayName}
          onConnected={() => {
            setIntervalsConfigured(true);
            setConfigVersion((v) => v + 1);
            loadOverview(allSports);
          }}
        />
      ) : loading && !overview ? (
        <div style={{ minHeight: '72dvh', display: 'grid', placeItems: 'center', padding: '1.5rem' }}>
          <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
            <RefreshCw size={30} className="spin" color="var(--accent-blaze)" />
            <h1 className="serif" style={{ margin: 0, fontSize: '1.8rem', fontWeight: 400 }}>
              {loadRuntimeConfig().mode === 'live'
                ? 'Syncing Your Intervals.icu Universe…'
                : 'Loading Topographic Running Telemetry…'}
            </h1>
            <p className="mono" style={{ margin: 0, fontSize: '0.76rem', color: 'var(--text-muted)' }}>
              Pulling running history, workouts, wellness, pace curves &amp; 3D routes
            </p>
          </div>
        </div>
      ) : overview ? (
        <CommandCenter
          overview={overview}
          units={config.units}
          basemap={config.basemap}
          onChangeBasemap={(basemap) => updateConfig({ ...config, basemap })}
          onSelectRun={openRun}
          onLoadMoreRoutes={handleLoadMoreRoutes}
          loadingMoreRoutes={loadingMoreRoutes}
        />
      ) : null}

      <CrossAppCalendarDrawer
        open={calendarOpen}
        onClose={() => setCalendarOpen(false)}
      />

      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        units={config.units}
        onChangeUnits={(units) => updateConfig({ ...config, units })}
        currentUser={currentUser}
        onOpenAuth={() => {
          setAuthInitialMode('live');
          setAuthOpen(true);
        }}
        onSignOut={handleDisconnectLiveBackend}
        onConfigSaved={() => {
          setConfigVersion((v) => v + 1);
          loadOverview(allSports);
        }}
      />

      <AuthDialog
        open={authOpen}
        initialMode={authInitialMode}
        inviteToken={inviteToken}
        cloudStatus={cloudStatus}
        currentUser={currentUser}
        intervalsConfigured={intervalsConfigured}
        onClose={() => {
          setAuthOpen(false);
          setAuthInitialMode('cloud');
        }}
        onAuthSuccess={handleAuthSuccess}
        onCloudAuthSuccess={() => {
          setConfig(loadViewConfig());
          setConfigVersion((v) => v + 1);
          void loadOverview(allSports);
        }}
        onMasterSignOut={handleMasterSignOut}
        onDisconnectLiveBackend={handleDisconnectLiveBackend}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <footer
        style={{
          borderTop: '1px solid var(--border-subtle)',
          padding: '0.55rem max(0.85rem, var(--safe-right)) max(0.65rem, var(--safe-bottom)) max(0.85rem, var(--safe-left))',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.5rem',
          fontSize: '0.7rem',
          color: 'var(--text-muted)',
          background: 'var(--bg-canvas)',
        }}
      >
        <span className="mono">BiegaTak · Topographic Running Telemetry</span>
        <span className="mono" data-testid="app-version-meta">
          v{appMeta.version} · {appMeta.gitUpdatedAt ? `updated ${appMeta.gitUpdatedAt}` : 'git date unavailable'}
        </span>
      </footer>
    </div>
  );
}

export default App;
