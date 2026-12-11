import { useCallback, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  Bot,
  BrainCircuit,
  Calendar,
  Compass,
  LayoutDashboard,
  LogIn,
  Menu,
  RefreshCw,
  Settings,
  Shield,
  SlidersHorizontal,
  User,
} from 'lucide-react';
import type { AthleteSummary, UnitSystem } from '../types/intervals';
import type { AuthUser } from '../types/auth';
import type { CloudSyncStatus, CloudUser } from '../lib/cloudSync';

interface TopBarProps {
  athlete: AthleteSummary | null;
  currentUser: AuthUser | null;
  cloudUser?: CloudUser | null;
  cloudSyncState?: CloudSyncStatus['state'];
  activePage: 'command' | 'patterns' | 'coach' | 'run' | 'admin';
  activeRunName?: string | null;
  backLabel?: string;
  onNavigateHome: () => void;
  onNavigatePatterns: () => void;
  onNavigateCoach: () => void;
  onNavigateAdmin: () => void;
  onBackFromRun?: () => void;
  units: UnitSystem;
  onToggleUnits: () => void;
  allSports: boolean;
  onToggleAllSports: () => void;
  syncing: boolean;
  lastSyncAt: string | null;
  onSync: () => void;
  onOpenSettings: () => void;
  onOpenCalendar?: () => void;
  onOpenAuth: () => void;
  onSignOut?: () => void;
  onOpenLayers?: () => void;
}

export function TopBar({
  athlete,
  currentUser,
  cloudUser,
  cloudSyncState,
  activePage,
  activeRunName,
  backLabel = 'Back',
  onNavigateHome,
  onNavigatePatterns,
  onNavigateCoach,
  onNavigateAdmin,
  onBackFromRun,
  units,
  onToggleUnits,
  allSports,
  onToggleAllSports,
  syncing,
  lastSyncAt,
  onSync,
  onOpenSettings,
  onOpenCalendar,
  onOpenAuth,
  onOpenLayers,
}: TopBarProps) {
  const headerRef = useRef<HTMLElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const lastHeaderWidthRef = useRef(0);
  const isWideRef = useRef(false);

  const syncLabel = lastSyncAt
    ? new Intl.DateTimeFormat('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        month: 'short',
        day: 'numeric',
      }).format(new Date(lastSyncAt))
    : 'Not synced';

  const supportsPopover =
    typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover');

  const closeMenu = useCallback(() => {
    const menu = menuRef.current;
    if (!menu) return;
    if (supportsPopover) {
      try {
        if (menu.matches(':popover-open')) menu.hidePopover();
      } catch {
        // ignore
      }
    } else {
      delete menu.dataset.fallbackOpen;
    }
  }, [supportsPopover]);

  const measureLayout = useCallback(
    (force = false) => {
      const header = headerRef.current;
      const inner = innerRef.current;
      const menu = menuRef.current;
      if (!header || !inner || !menu || activePage === 'run') return;

      const currentWidth = header.clientWidth;
      if (!force && !isWideRef.current && currentWidth <= lastHeaderWidthRef.current) {
        return;
      }
      lastHeaderWidthRef.current = currentWidth;

      let wasOpen = false;
      if (supportsPopover) {
        try {
          wasOpen = menu.matches(':popover-open');
        } catch {
          wasOpen = false;
        }
      } else {
        wasOpen = menu.dataset.fallbackOpen === 'true';
      }

      header.classList.add('is-measuring', 'is-wide');
      menu.removeAttribute('popover');

      const wide = inner.scrollWidth <= inner.clientWidth;
      isWideRef.current = wide;

      if (wide) {
        header.classList.add('is-wide');
        menu.removeAttribute('popover');
        delete menu.dataset.fallbackOpen;
      } else {
        header.classList.remove('is-wide');
        if (supportsPopover) {
          menu.setAttribute('popover', 'auto');
          if (wasOpen) {
            try {
              menu.showPopover();
            } catch {
              // ignore
            }
          }
        } else if (wasOpen) {
          menu.dataset.fallbackOpen = 'true';
        }
      }

      requestAnimationFrame(() => {
        header.classList.remove('is-measuring');
      });
    },
    [activePage, supportsPopover]
  );

  useEffect(() => {
    if (activePage === 'run') {
      headerRef.current?.classList.add('is-wide');
      return;
    }

    const header = headerRef.current;
    const menu = menuRef.current;
    if (!header || !menu) return;

    lastHeaderWidthRef.current = 0;
    measureLayout(true);

    const ro = new ResizeObserver(() => {
      measureLayout(false);
    });
    ro.observe(header);
    ro.observe(menu);

    document.fonts?.ready.then(() => {
      measureLayout(true);
    });

    return () => ro.disconnect();
  }, [activePage, athlete?.name, currentUser?.id, currentUser?.role, measureLayout]);

  // Fallback dismiss handlers when native Popover API is unavailable
  useEffect(() => {
    if (supportsPopover) return;
    const onDocClick = (e: MouseEvent) => {
      const menu = menuRef.current;
      const btn = menuBtnRef.current;
      if (!menu || menu.dataset.fallbackOpen !== 'true') return;
      if (menu.contains(e.target as Node) || btn?.contains(e.target as Node)) return;
      delete menu.dataset.fallbackOpen;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenu();
    };
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [supportsPopover, closeMenu]);

  const handleNavClick = (fn: () => void) => {
    closeMenu();
    fn();
  };

  return (
    <header ref={headerRef} className="topbar is-wide">
      <div ref={innerRef} className="topbar-inner">
        <div className="topbar-left">
          <button
            type="button"
            className="brand-btn"
            onClick={onNavigateHome}
            title="Biegatak Command Center"
          >
            <span className="brand-mark" aria-hidden="true">
              <Compass size={17} strokeWidth={2.2} />
            </span>
            <span className={`brand-name ${activePage === 'run' ? 'brand-name-run-hidden' : ''}`}>
              Biegatak
            </span>
          </button>

          {activePage === 'run' && activeRunName ? (
            <div className="run-topbar-crumb">
              <button
                type="button"
                className="btn"
                onClick={onBackFromRun || onNavigateHome}
                aria-label={`Back to ${backLabel}`}
              >
                <ArrowLeft size={14} aria-hidden="true" />
                <span className="back-label-full">{backLabel}</span>
                <span className="back-label-short">Back</span>
              </button>
              <span className="mono run-topbar-name">/ {activeRunName}</span>
            </div>
          ) : (
            <nav className="site-nav" aria-label="Primary views">
              <button
                ref={menuBtnRef}
                type="button"
                className="btn menu-button"
                aria-controls="site-menu"
                {...(supportsPopover
                  ? ({ popoverTarget: 'site-menu', popoverTargetAction: 'toggle' } as any)
                  : {
                      onClick: () => {
                        const menu = menuRef.current;
                        if (!menu) return;
                        if (menu.dataset.fallbackOpen === 'true') delete menu.dataset.fallbackOpen;
                        else menu.dataset.fallbackOpen = 'true';
                      },
                    })}
              >
                <Menu size={15} aria-hidden="true" />
                <span>Menu</span>
              </button>

              <ul ref={menuRef} id="site-menu" className="site-menu">
                <li>
                  <button
                    type="button"
                    className={`btn site-nav-btn ${activePage === 'command' ? 'btn-active' : 'btn-ghost'}`}
                    aria-current={activePage === 'command' ? 'page' : undefined}
                    onClick={() => handleNavClick(onNavigateHome)}
                  >
                    <LayoutDashboard size={14} aria-hidden="true" />
                    <span>Command Center</span>
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className={`btn site-nav-btn ${activePage === 'patterns' ? 'btn-active' : 'btn-ghost'}`}
                    aria-current={activePage === 'patterns' ? 'page' : undefined}
                    onClick={() => handleNavClick(onNavigatePatterns)}
                  >
                    <BrainCircuit size={14} aria-hidden="true" />
                    <span>Pattern Lab</span>
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className={`btn site-nav-btn ${activePage === 'coach' ? 'btn-active' : 'btn-ghost'}`}
                    aria-current={activePage === 'coach' ? 'page' : undefined}
                    onClick={() => handleNavClick(onNavigateCoach)}
                  >
                    <Bot size={14} aria-hidden="true" />
                    <span>Running Coach</span>
                  </button>
                </li>
                {currentUser?.role === 'admin' && (
                  <li>
                    <button
                      type="button"
                      className={`btn site-nav-btn ${activePage === 'admin' ? 'btn-active' : 'btn-ghost'}`}
                      aria-current={activePage === 'admin' ? 'page' : undefined}
                      onClick={() => handleNavClick(onNavigateAdmin)}
                    >
                      <Shield size={14} aria-hidden="true" />
                      <span>Admin</span>
                    </button>
                  </li>
                )}

                <li className="site-menu-extras">
                  {activePage === 'command' && (
                    <button
                      type="button"
                      className={`btn site-nav-btn ${allSports ? 'btn-active' : ''}`}
                      onClick={() => {
                        onToggleAllSports();
                        closeMenu();
                      }}
                    >
                      {allSports ? 'All Sports' : 'Running Only'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn site-nav-btn mono"
                    style={{ fontSize: '0.72rem' }}
                    onClick={() => {
                      onToggleUnits();
                      closeMenu();
                    }}
                  >
                    Units: {units === 'metric' ? 'KM / M' : 'MI / FT'}
                  </button>
                  {athlete?.name && (
                    <div
                      className="mono"
                      style={{
                        fontSize: '0.68rem',
                        color: 'var(--accent-sand)',
                        padding: '0.2rem 0.45rem',
                      }}
                    >
                      Athlete: {athlete.name}
                    </div>
                  )}
                  {cloudUser ? (
                    <button
                      type="button"
                      className="btn site-nav-btn"
                      onClick={() => {
                        closeMenu();
                        onOpenAuth();
                      }}
                    >
                      <User size={13} aria-hidden="true" />
                      <span>
                        Account: {cloudUser.email} ({cloudSyncState || 'synced'}
                        {currentUser ? ' · Live' : ''})
                      </span>
                    </button>
                  ) : currentUser ? (
                    <button
                      type="button"
                      className="btn site-nav-btn"
                      onClick={() => {
                        closeMenu();
                        onOpenAuth();
                      }}
                    >
                      <User size={13} aria-hidden="true" />
                      <span>Live: {currentUser.displayName}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary site-nav-btn"
                      onClick={() => {
                        closeMenu();
                        onOpenAuth();
                      }}
                    >
                      <LogIn size={13} aria-hidden="true" />
                      <span>Sign In</span>
                    </button>
                  )}
                </li>
              </ul>

              {athlete?.name && (
                <span className="brand-tag desktop-only-control" style={{ marginLeft: 8 }}>
                  {athlete.name}
                </span>
              )}
            </nav>
          )}
        </div>

        <div className="topbar-right">
          {activePage === 'command' && (
            <button
              type="button"
              className={`btn desktop-only-control ${allSports ? 'btn-active' : ''}`}
              onClick={onToggleAllSports}
              title="Toggle between Running activities and all Intervals.icu sports"
            >
              {allSports ? 'All Sports' : 'Running Only'}
            </button>
          )}

          {activePage === 'run' && onOpenLayers && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={onOpenLayers}
              aria-label="Customize visible layers and telemetry"
            >
              <SlidersHorizontal size={14} aria-hidden="true" />
              <span className="customize-label-full">Customize</span>
              <span className="customize-label-short">View</span>
            </button>
          )}

          <button
            type="button"
            className={`btn mono ${activePage === 'run' ? 'run-units-btn' : 'desktop-only-control'}`}
            onClick={onToggleUnits}
            title="Switch Metric / Imperial units"
            style={{ fontSize: '0.72rem' }}
          >
            {units === 'metric' ? 'KM / M' : 'MI / FT'}
          </button>

          <button
            type="button"
            className="btn"
            onClick={onSync}
            disabled={syncing}
            aria-label={syncing ? 'Syncing with Intervals.icu' : `Sync (${syncLabel})`}
            title={`Last synced: ${syncLabel}`}
          >
            <RefreshCw size={14} className={syncing ? 'spin' : ''} aria-hidden="true" />
            <span className="sync-btn-label">{syncing ? 'Syncing…' : 'Sync'}</span>
          </button>

          {cloudUser ? (
            <button
              type="button"
              className="btn desktop-only-control"
              onClick={onOpenAuth}
              title={`Cloud: ${cloudUser.email} (${cloudSyncState || 'synced'}) · Live Backend: ${currentUser ? 'connected' : 'snapshot'}`}
            >
              <User size={14} aria-hidden="true" />
              <span style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {cloudUser.name || cloudUser.email}
              </span>
            </button>
          ) : currentUser ? (
            <button
              type="button"
              className="btn desktop-only-control"
              onClick={onOpenAuth}
              title={`Live Backend: ${currentUser.email} — click to manage account`}
            >
              <User size={14} aria-hidden="true" />
              <span>Live: {currentUser.displayName}</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary desktop-only-control"
              onClick={onOpenAuth}
              title="Sign in to Cloud Sync & Live Backend"
            >
              <LogIn size={14} aria-hidden="true" />
              <span>Sign In</span>
            </button>
          )}

          {onOpenCalendar && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onOpenCalendar}
              aria-label="Calendar"
              title="Cross-App 7/14-Day Training Calendar"
            >
              <Calendar size={15} aria-hidden="true" />
              <span className="sync-btn-label">Calendar</span>
            </button>
          )}

          <button
            type="button"
            className="btn btn-ghost"
            onClick={onOpenSettings}
            aria-label="Settings"
            title="Settings & Intervals.icu connection"
          >
            <Settings size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
