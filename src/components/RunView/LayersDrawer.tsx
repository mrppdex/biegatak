import { useEffect, useRef } from 'react';
import { Layers, Sparkles, X } from 'lucide-react';
import { PRESET_CONFIGS } from '../../lib/viewConfig';
import type {
  ChartStreamVisibility,
  HudVisibility,
  MapOverlayVisibility,
  PathColorChannel,
  ViewConfig,
} from '../../types/intervals';

interface LayersDrawerProps {
  open: boolean;
  onClose: () => void;
  config: ViewConfig;
  onChangeConfig: (next: ViewConfig) => void;
}

const PATH_CHANNELS: { id: PathColorChannel; label: string }[] = [
  { id: 'pace', label: 'Pace' },
  { id: 'gap', label: 'Grade-Adj Pace (GAP)' },
  { id: 'hr', label: 'Heart Rate' },
  { id: 'hrZone', label: 'HR Zones (Z1–Z7)' },
  { id: 'altitude', label: 'Elevation' },
  { id: 'grade', label: 'Gradient (%)' },
  { id: 'cadence', label: 'Cadence (spm)' },
  { id: 'watts', label: 'Power (W)' },
  { id: 'wind', label: 'Wind (Head / Tailwind)' },
];

const HUD_ITEMS: { key: keyof HudVisibility; label: string }[] = [
  { key: 'pace', label: 'Live Pace' },
  { key: 'gap', label: 'Grade-Adjusted Pace (GAP)' },
  { key: 'hr', label: 'Heart Rate & Zone' },
  { key: 'elevation', label: 'Elevation & Gain' },
  { key: 'grade', label: 'Slope Gradient (%)' },
  { key: 'cadence', label: 'Cadence (spm)' },
  { key: 'stride', label: 'Stride Length' },
  { key: 'watts', label: 'Running Power (W)' },
  { key: 'wind', label: 'Wind Speed & Direction' },
  { key: 'distanceTime', label: 'Distance & Elapsed Time' },
  { key: 'targetDelta', label: 'Target / Ghost Delta' },
];

const CHART_ITEMS: { key: keyof ChartStreamVisibility; label: string }[] = [
  { key: 'elevation', label: 'Elevation Terrain Fill' },
  { key: 'pace', label: 'Pace Stream' },
  { key: 'gap', label: 'GAP Stream' },
  { key: 'hr', label: 'Heart Rate Stream' },
  { key: 'cadence', label: 'Cadence Stream' },
  { key: 'watts', label: 'Power Stream' },
  { key: 'grade', label: 'Gradient Stream' },
  { key: 'wind', label: 'Wind / Headwind Stream' },
];

const OVERLAY_ITEMS: { key: keyof MapOverlayVisibility; label: string }[] = [
  { key: 'terrain3d', label: '3D Topographic Relief' },
  { key: 'contours', label: 'Elevation Contour Lines' },
  { key: 'windCape', label: 'Wind Cape (3D Runner)' },
  { key: 'splitPins', label: 'Km / Mile Split Pins' },
  { key: 'intervalPins', label: 'Workout / Interval Pins' },
  { key: 'climbPins', label: 'Climb Summit Pins' },
  { key: 'prPins', label: 'Fastest Segment Pins' },
  { key: 'ghostPacer', label: 'Ghost Pacer Marker' },
];

export function LayersDrawer({
  open,
  onClose,
  config,
  onChangeConfig,
}: LayersDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const isClosingRef = useRef(false);

  const slideClose = () => {
    const scroller = scrollerRef.current;
    if (!scroller) {
      dialogRef.current?.close();
      onClose();
      return;
    }
    isClosingRef.current = true;
    scroller.scrollTo({ left: 0, behavior: 'auto' });
  };

  // Follow modern-web-guidance `navigation-drawer`: scroll-snap + IntersectionObserver + fallbacks
  useEffect(() => {
    const dialog = dialogRef.current;
    const scroller = scrollerRef.current;
    const sheet = sheetRef.current;
    if (!dialog || !scroller || !sheet) return;

    const visibleThreshold = 1 / Math.max(320, window.innerWidth);
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.at(-1);
        if (!entry) return;
        if (entry.intersectionRatio < visibleThreshold && dialog.open && isClosingRef.current) {
          isClosingRef.current = false;
          dialog.close();
          onClose();
        }
      },
      { root: dialog, threshold: [visibleThreshold, 1] }
    );
    observer.observe(sheet);

    // Fallback backdrop opacity driver when scroll-driven animations aren't supported
    const supportsScrollAnim = CSS.supports('animation-timeline: scroll()');
    const onScrollFallback = () => {
      const ratio = Math.max(0, Math.min(1, scroller.scrollLeft / Math.max(1, sheet.offsetWidth)));
      dialog.style.setProperty('--drawer-backdrop', String(ratio));
    };
    if (!supportsScrollAnim) {
      scroller.addEventListener('scroll', onScrollFallback, { passive: true });
    }

    const onCancel = (ev: Event) => {
      if (ev.cancelable) {
        ev.preventDefault();
        slideClose();
      }
    };
    dialog.addEventListener('cancel', onCancel);

    return () => {
      observer.disconnect();
      if (!supportsScrollAnim) scroller.removeEventListener('scroll', onScrollFallback);
      dialog.removeEventListener('cancel', onCancel);
    };
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    const scroller = scrollerRef.current;
    const sheet = sheetRef.current;
    if (!dialog || !scroller || !sheet) return;

    let cancelled = false;
    let raf1 = 0;
    let raf2 = 0;

    if (open && !dialog.open) {
      isClosingRef.current = false;
      dialog.showModal();
      if (!CSS.supports('scroll-initial-target', 'nearest')) {
        scroller.scrollTo({ left: 0, behavior: 'instant' as ScrollBehavior });
        raf1 = requestAnimationFrame(() => {
          if (cancelled || !dialog.open) return;
          raf2 = requestAnimationFrame(() => {
            if (cancelled || !dialog.open) return;
            scroller.scrollTo({ left: sheet.offsetWidth, behavior: 'auto' });
          });
        });
      } else {
        scroller.scrollTo({ left: sheet.offsetWidth, behavior: 'auto' });
      }
    } else if (!open && dialog.open) {
      dialog.close();
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [open]);

  const applyPreset = (preset: 'scenic' | 'targets' | 'telemetry') => {
    onChangeConfig({
      ...PRESET_CONFIGS[preset],
      units: config.units,
      basemap: config.basemap,
    });
  };

  return (
    <dialog
      ref={dialogRef}
      className="layers-drawer"
      aria-label="Customize visible layers and telemetry"
      onClick={(e) => {
        if (sheetRef.current && !sheetRef.current.contains(e.target as Node)) {
          slideClose();
        }
      }}
    >
      <div ref={scrollerRef} className="layers-drawer-scroller">
        <div className="layers-drawer-spacer" aria-hidden="true" />
        <div ref={sheetRef} className="layers-drawer-sheet">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0.95rem 1.1rem',
              borderBottom: '1px solid var(--border-subtle)',
              position: 'sticky',
              top: 0,
              background: '#121920',
              zIndex: 2,
            }}
          >
            <div>
              <span className="card-eyebrow" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Layers size={11} /> Modular Telemetry Selector
              </span>
              <h2 className="card-title" style={{ marginTop: 2 }}>
                Select What You See
              </h2>
            </div>
            <button
              type="button"
              className="btn btn-ghost"
              aria-label="Close customize drawer"
              autoFocus
              onClick={slideClose}
            >
              <X size={16} />
            </button>
          </div>

          <div style={{ padding: '1rem 1.1rem 2rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            {/* Curated Presets */}
            <section>
              <div className="card-eyebrow" style={{ marginBottom: 8, display: 'flex', alignItems: 'center', gap: 5 }}>
                <Sparkles size={11} /> Curated View Presets
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                {(
                  [
                    ['scenic', 'Scenic'],
                    ['targets', 'Targets'],
                    ['telemetry', 'All Data'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={`btn ${config.preset === id ? 'btn-primary' : ''}`}
                    style={{ justifyContent: 'center' }}
                    onClick={() => applyPreset(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </section>

            {/* Path Color Channel */}
            <section>
              <div className="card-eyebrow" style={{ marginBottom: 8 }}>
                3D Route Path Color Channel
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 125px), 1fr))', gap: 6 }}>
                {PATH_CHANNELS.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    className={`btn ${config.pathChannel === ch.id ? 'btn-active' : ''}`}
                    style={{ justifyContent: 'flex-start', fontSize: '0.75rem' }}
                    onClick={() =>
                      onChangeConfig({ ...config, preset: 'custom', pathChannel: ch.id })
                    }
                  >
                    {ch.label}
                  </button>
                ))}
              </div>
            </section>

            {/* Terrain Exaggeration */}
            <section>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 6,
                }}
              >
                <label htmlFor="layers-terrain-exaggeration" className="card-eyebrow">
                  3D Terrain Exaggeration
                </label>
                <span className="mono" style={{ fontSize: '0.75rem', color: 'var(--accent-amber)' }}>
                  {config.terrainExaggeration.toFixed(1)}x
                </span>
              </div>
              <input
                id="layers-terrain-exaggeration"
                type="range"
                aria-label="3D Terrain Exaggeration"
                min={0.8}
                max={2.6}
                step={0.1}
                value={config.terrainExaggeration}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    preset: 'custom',
                    terrainExaggeration: Number(e.target.value),
                  })
                }
                style={{ width: '100%', accentColor: 'var(--accent-blaze)' }}
              />
            </section>

            {/* Map Overlays */}
            <section>
              <div className="card-eyebrow" style={{ marginBottom: 6 }}>
                Map Overlays &amp; 3D Pins
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                {OVERLAY_ITEMS.map(({ key, label }) => (
                  <label key={key} className="toggle-row">
                    <span style={{ fontSize: '0.8rem' }}>{label}</span>
                    <input
                      type="checkbox"
                      checked={config.overlays[key]}
                      onChange={(e) =>
                        onChangeConfig({
                          ...config,
                          preset: 'custom',
                          overlays: { ...config.overlays, [key]: e.target.checked },
                        })
                      }
                    />
                  </label>
                ))}
              </div>
            </section>

            {/* HUD Metric Cards */}
            <section>
              <div className="card-eyebrow" style={{ marginBottom: 6 }}>
                Floating HUD Telemetry Cards
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                {HUD_ITEMS.map(({ key, label }) => (
                  <label key={key} className="toggle-row">
                    <span style={{ fontSize: '0.8rem' }}>{label}</span>
                    <input
                      type="checkbox"
                      checked={config.hud[key]}
                      onChange={(e) =>
                        onChangeConfig({
                          ...config,
                          preset: 'custom',
                          hud: { ...config.hud, [key]: e.target.checked },
                        })
                      }
                    />
                  </label>
                ))}
              </div>
            </section>

            {/* Chart Streams */}
            <section>
              <div className="card-eyebrow" style={{ marginBottom: 6 }}>
                Synchronized Chart Streams
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                {CHART_ITEMS.map(({ key, label }) => (
                  <label key={key} className="toggle-row">
                    <span style={{ fontSize: '0.8rem' }}>{label}</span>
                    <input
                      type="checkbox"
                      checked={config.charts[key]}
                      onChange={(e) =>
                        onChangeConfig({
                          ...config,
                          preset: 'custom',
                          charts: { ...config.charts, [key]: e.target.checked },
                        })
                      }
                    />
                  </label>
                ))}
              </div>
            </section>
          </div>
        </div>
      </div>
    </dialog>
  );
}
