import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Mountain, RotateCcw } from 'lucide-react';

export function isWebGLSupported(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

interface MapErrorBoundaryProps {
  children: ReactNode;
  title?: string;
  compact?: boolean;
}

interface MapErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

export class MapErrorBoundary extends Component<MapErrorBoundaryProps, MapErrorBoundaryState> {
  state: MapErrorBoundaryState = {
    hasError: false,
    errorMessage: null,
  };

  static getDerivedStateFromError(error: Error): MapErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'WebGL map renderer failed to initialize.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.warn('MapErrorBoundary caught map failure:', error, info);
  }

  handleRetry = () => {
    this.setState({ hasError: false, errorMessage: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          className={this.props.compact ? 'card global-map-card' : 'run-map-canvas'}
          role="region"
          aria-label="3D map fallback"
          style={{
            display: 'grid',
            placeItems: 'center',
            padding: '1.5rem',
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border-subtle)',
            borderRadius: this.props.compact ? 'var(--radius-lg)' : 0,
            minHeight: this.props.compact ? 360 : '100%',
            textAlign: 'center',
          }}
        >
          <div style={{ maxWidth: 420, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            <Mountain size={28} color="var(--accent-amber)" aria-hidden="true" />
            <div className="card-title">{this.props.title || '3D Terrain Map Unavailable'}</div>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              3D topographic rendering requires WebGL hardware acceleration. All telemetry tables, charts, and playback controls remain available.
            </p>
            {this.state.errorMessage && (
              <p className="mono" style={{ margin: 0, fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                {this.state.errorMessage}
              </p>
            )}
            <button type="button" className="btn" onClick={this.handleRetry}>
              <RotateCcw size={13} aria-hidden="true" />
              Retry Map
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
