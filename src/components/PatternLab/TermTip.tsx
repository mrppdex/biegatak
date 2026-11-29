import { useEffect, useId, useRef } from 'react';
import { resolveGlossaryEntry, type GlossaryEntry } from '../../lib/patternGlossary';

interface TermTipProps {
  /** Glossary key (e.g. "acwr", "start_hour", "loocv_r2") OR text matching a glossary term */
  term: string;
  /** Optional custom entry override */
  entry?: GlossaryEntry;
  /** Visible trigger content */
  children: React.ReactNode;
  /** Render as a subtle inline dashed term (default) or a compact "i" / "?" info badge */
  variant?: 'inline' | 'badge';
  /** Set true when inside a clickable row/card so clicking the term still triggers the row action */
  allowClickBubble?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

// One-time global fallback for browsers where popover="hint" falls back to "manual" (`interest-triggered-tooltips` guide)
let hintFallbackInstalled = false;
function ensureHintBeforeToggleFallback() {
  if (hintFallbackInstalled || typeof document === 'undefined') return;
  hintFallbackInstalled = true;
  try {
    const probe = document.createElement('div');
    (probe as any).popover = 'hint';
    if ((probe as any).popover !== 'hint') {
      document.addEventListener(
        'beforetoggle',
        (ev: any) => {
          const target = ev.target as HTMLElement | null;
          if (!target || target.getAttribute('popover') !== 'hint') return;
          const isToggletip = document.querySelector(
            `[popovertarget="${CSS.escape(target.id)}"]`
          );
          if (ev.newState === 'open' && isToggletip) {
            (target as any).popover = 'auto';
          }
        },
        true
      );
    }
  } catch {
    // ignore in environments without Popover API
  }
}

export function TermTip({
  term,
  entry,
  children,
  variant = 'inline',
  allowClickBubble = false,
  className = '',
  style,
}: TermTipProps) {
  const reactId = useId().replace(/:/g, '');
  const tipId = `termtip-${reactId}`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);

  const resolved = entry || resolveGlossaryEntry(term);

  useEffect(() => {
    ensureHintBeforeToggleFallback();
  }, []);

  // Hover/focus + viewport-clamped positioning fallback when native `interestfor` or `position-area` is absent
  useEffect(() => {
    const trigger = triggerRef.current;
    const pop = popRef.current;
    if (!trigger || !pop || !resolved) return;

    const hasNativeInterest = 'interestForElement' in HTMLButtonElement.prototype;
    const hasNativeAnchor = CSS.supports('position-area', 'block-start');

    const positionPopout = () => {
      if (hasNativeAnchor) return;
      const tr = trigger.getBoundingClientRect();
      const popW = Math.min(310, window.innerWidth - 24);
      pop.style.width = `${popW}px`;
      const popH = pop.offsetHeight || 110;
      const spaceAbove = tr.top;
      const placeAbove = spaceAbove >= popH + 14;
      const top = placeAbove
        ? Math.max(8, tr.top - popH - 8)
        : Math.min(window.innerHeight - popH - 8, tr.bottom + 8);
      const left = Math.max(
        12,
        Math.min(window.innerWidth - popW - 12, tr.left + tr.width / 2 - popW / 2)
      );
      pop.style.top = `${top}px`;
      pop.style.left = `${left}px`;
    };

    const show = () => {
      if (closeTimerRef.current) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      try {
        if (!pop.matches(':popover-open')) {
          pop.showPopover();
        }
      } catch {
        pop.dataset.fallbackOpen = 'true';
      }
      requestAnimationFrame(positionPopout);
    };

    const scheduleHide = () => {
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = window.setTimeout(() => {
        try {
          if (pop.matches(':popover-open')) pop.hidePopover();
        } catch {
          delete pop.dataset.fallbackOpen;
        }
      }, 140);
    };

    const cancelHide = () => {
      if (closeTimerRef.current) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };

    const onToggle = (ev: any) => {
      const open = ev.newState === 'open';
      trigger.setAttribute('aria-expanded', String(open));
      if (open) requestAnimationFrame(positionPopout);
    };

    pop.addEventListener('toggle', onToggle);

    if (!hasNativeInterest) {
      trigger.addEventListener('mouseenter', show);
      trigger.addEventListener('mouseleave', scheduleHide);
      trigger.addEventListener('focus', show);
      trigger.addEventListener('blur', scheduleHide);
      // WCAG 1.4.13 Hoverable: pointer can move onto the popout without dismissing it
      pop.addEventListener('mouseenter', cancelHide);
      pop.addEventListener('mouseleave', scheduleHide);
    }

    return () => {
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
      pop.removeEventListener('toggle', onToggle);
      if (!hasNativeInterest) {
        trigger.removeEventListener('mouseenter', show);
        trigger.removeEventListener('mouseleave', scheduleHide);
        trigger.removeEventListener('focus', show);
        trigger.removeEventListener('blur', scheduleHide);
        pop.removeEventListener('mouseenter', cancelHide);
        pop.removeEventListener('mouseleave', scheduleHide);
      }
    };
  }, [resolved]);

  if (!resolved) {
    return (
      <span className={className} style={style}>
        {children}
      </span>
    );
  }

  return (
    <span
      className="term-tip-wrap"
      onClick={allowClickBubble ? undefined : (e) => e.stopPropagation()}
    >
      <button
        ref={triggerRef}
        type="button"
        className={`term-trigger ${variant === 'badge' ? 'term-trigger-badge' : ''} ${className}`}
        style={style}
        aria-expanded="false"
        aria-label={variant === 'badge' ? `About ${resolved.title}` : undefined}
        {...({
          interestfor: tipId,
          popoverTarget: tipId,
          popoverTargetAction: 'toggle',
        } as any)}
      >
        {children}
      </button>

      {/* Placed right after trigger in DOM so reading order & keyboard access follow naturally */}
      <div
        ref={popRef}
        id={tipId}
        role="tooltip"
        className="term-popout"
        {...({ popover: 'hint' } as any)}
      >
        <div className="term-popout-head">
          <span className="term-popout-title">{resolved.title}</span>
          {resolved.subtitle && (
            <span className="term-popout-sub mono">{resolved.subtitle}</span>
          )}
        </div>
        <p className="term-popout-body">{resolved.summary}</p>
        {resolved.howToRead && (
          <p className="term-popout-guide">
            <strong>How to read:</strong> {resolved.howToRead}
          </p>
        )}
      </div>
    </span>
  );
}
