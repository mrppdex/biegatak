import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api, LiveApiError } from './lib/api';
import { cloudSync, type CloudSyncStatus } from './lib/cloudSync';
import { evaluateRunningHandoffNotes, normalizeRunActivityToLoadEvent } from './lib/crossAppCoach';
import { clearBackendSession, loadRuntimeConfig, resetToSnapshotMode } from './lib/runtimeConfig';
import { loadViewConfig, saveViewConfig } from './lib/viewConfig';
import type { OverviewResponse, ViewConfig } from './types/intervals';
import type { AuthUser } from './types/auth';
import { TopBar } from './components/TopBar';
import { CrossAppCalendarDrawer } from './components/CrossAppCalendarDrawer';
import { SettingsDialog } from './components/SettingsDialog';
import { AuthDialog } from './components/AuthDialog';
import { IntervalsOnboardingCard } from './components/IntervalsOnboardingCard';
import { CommandCenter } from './components/CommandCenter/CommandCenter';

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
      initialPlanDate = qs.get('plan');
    }
    return { page: 'coach', runId: null, initialRunId, initialPlanDate };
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

  const updateConfig = useCallback((next: ViewConfig) => {
    setConfig(next);
    saveViewConfig(next);
    cloudSync.schedulePush();
  }, []);

  const loadOverview = useCallback(async (includeAll: boolean) => {
    setLoading(true);
    setError(null);
    try {
      const cfg = loadRuntimeConfig();
      if (cfg.mode === 'live') {
        try {
          const status = await api.getStatus();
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
      setOverview(data);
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
      if (cloudSync.getStatus().user && Array.isArray(data.activities)) {
        const cutoff14d = Date.now() - 14 * 24 * 3600 * 1000;
        const recentRuns = data.activities
          .filter((a) => (a.type === 'Run' || a.type === 'TrailRun') && Date.parse(a.start_date_local) >= cutoff14d)
          .slice(0, 30);
        if (recentRuns.length > 0) {
          const events = recentRuns.map(normalizeRunActivityToLoadEvent);
          const handoffNotes = evaluateRunningHandoffNotes(recentRuns);
          void cloudSync.pushLoadEvents(events);
          for (const n of handoffNotes) {
            void cloudSync.createPeerNote(n);
          }
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Could not load Intervals.icu overview');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview(allSports);
  }, [allSports, loadOverview]);

  useEffect(() => {
    const unsub = cloudSync.subscribe((st) => setCloudStatus(st));
    cloudSync
      .init()
      .then((res) => {
        if (res.user) {
          setConfig(loadViewConfig());
          setConfigVersion((v) => v + 1);
          void loadOverview(false);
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
      await loadOverview(allSports);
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
    </div>
  );
}

export default App;
