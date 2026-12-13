import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  BOUNDARY_ITEMS,
  FALLBACK_RANKING,
  IMPACT_ITEMS,
  PROBLEMS,
  ROLES_LIST,
  ROUTES_DEMO,
  SCREENS,
  STOP_ORDER,
  TRUST_ITEMS,
} from './data/storyData';
import { BrandMark, CityMapBackdrop, StatusBadge, StatusIcon } from './components/Icons';
import { ScreenCard } from './components/ScreenCard';
import {
  ApprovalPanel,
  ManifestPanel,
  ParentPanel,
  RequestPanel,
  TimelinePanel,
  type DemoRequestState,
} from './components/InteractivePanels';
import { LightboxModal, StopDetailsModal } from './components/Modals';
import { ZigzagRoadLayer } from './components/ZigzagRoadLayer';
import { mountRealisticVan, type RealisticVanController } from './three/createRealisticVan';
import {
  buildZigzagWaypoints,
  computeHeroVanScale,
  sampleZigzagMotion,
  type CardAnchorMetric,
  type RoadWaypoint,
} from './utils/zigzagPath';

gsap.registerPlugin(ScrollTrigger);

const INITIAL_DEMO_STATE: DemoRequestState = {
  pick: 'Stop 2',
  why: 'Delay on route',
  sent: false,
  dec: 'pending',
};

function offsetTopRelativeTo(el: HTMLElement, ancestor: HTMLElement | null): number {
  let y = 0;
  let cur: HTMLElement | null = el;
  while (cur && cur !== ancestor) {
    y += cur.offsetTop;
    cur = cur.offsetParent as HTMLElement | null;
  }
  return y;
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>('dark');
  const [paused, setPaused] = useState(false);
  const [activeStopIndex, setActiveStopIndex] = useState(0);
  const [demoState, setDemoState] = useState<DemoRequestState>(INITIAL_DEMO_STATE);
  const [selectedRoleIndex, setSelectedRoleIndex] = useState(0);
  const [lightboxScreen, setLightboxScreen] = useState<keyof typeof SCREENS | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [vanFallback, setVanFallback] = useState(false);
  const [vanReady, setVanReady] = useState(false);

  const [roadLayout, setRoadLayout] = useState<{
    waypoints: RoadWaypoint[];
    wrapWidth: number;
    wrapHeight: number;
    isCompact: boolean;
  }>({
    waypoints: [],
    wrapWidth: 0,
    wrapHeight: 0,
    isCompact: false,
  });

  const wrapRef = useRef<HTMLDivElement | null>(null);
  const vancRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const bgSvgRef = useRef<SVGSVGElement | null>(null);
  const progressPathRef = useRef<SVGPathElement | null>(null);
  const anchorRefs = useRef<(HTMLElement | null)[]>([]);
  const vanCtrlRef = useRef<RealisticVanController | null>(null);

  // Mutable animation state inside refs to avoid 60Hz React re-renders
  const waypointsRef = useRef<RoadWaypoint[]>([]);
  const pausedRef = useRef(false);
  const activeStopRef = useRef(0);
  const doorOpenRef = useRef(false);
  const scrollProxyRef = useRef({ v: 0 });
  const vanPosRef = useRef({ x: 0, y: 0, vx: 0, vy: 0, heading: 0, init: false });

  const reducedMotion = useMemo(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    []
  );

  // Sync theme attribute on <html>
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  // Open sliding passenger door automatically at Boarding stop (#9) or when approved near boarding
  useEffect(() => {
    doorOpenRef.current = activeStopIndex === 9 || (activeStopIndex === 8 && demoState.dec === 'approved');
  }, [activeStopIndex, demoState.dec]);

  // Compute card metrics and zig-zag waypoints
  const recomputeLayout = useCallback(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const isCompact = window.innerWidth <= 639;
    const wrapWidth = wrap.clientWidth;
    const wrapHeight = wrap.scrollHeight;
    const metrics: CardAnchorMetric[] = STOP_ORDER.map((stop, idx) => {
      const el = anchorRefs.current[idx];
      if (!el) {
        return { top: idx * 300, height: 220, left: 0, width: 480, side: 'center' };
      }
      const top = offsetTopRelativeTo(el, wrap);
      const side: 'left' | 'right' | 'center' =
        stop.id === 'hero' || stop.id === 'c-cta'
          ? 'center'
          : idx % 2 === 1
          ? 'left'
          : 'right';

      return {
        top,
        height: el.offsetHeight,
        left: el.offsetLeft,
        width: el.offsetWidth,
        side,
      };
    });

    const waypoints = buildZigzagWaypoints(metrics, wrapWidth, isCompact);
    waypointsRef.current = waypoints;

    if (!vanPosRef.current.init && waypoints.length > 0) {
      vanPosRef.current.x = waypoints[0].x;
      vanPosRef.current.y = waypoints[0].y;
      vanPosRef.current.init = true;
    }

    setRoadLayout({ waypoints, wrapWidth, wrapHeight, isCompact });
  }, []);

  // Scroll-driven 3D card tilt (--sx)
  const updateCardTilt = useCallback(() => {
    if (reducedMotion) return;
    const vh = window.innerHeight || 900;
    anchorRefs.current.forEach((el) => {
      if (!el || (!el.classList.contains('card') && !el.classList.contains('hero-stage'))) return;
      const r = el.getBoundingClientRect();
      const s = (r.top + r.height / 2 - vh / 2) / (vh / 2);
      el.style.setProperty('--sx', Math.max(-1, Math.min(1, s)).toFixed(3));
    });
  }, [reducedMotion]);

  // Mount realistic Three.js van once
  useEffect(() => {
    const host = vancRef.current;
    if (!host) return;
    const ctrl = mountRealisticVan(host, reducedMotion, () => setVanReady(true));
    if (!ctrl) {
      setVanFallback(true);
    } else {
      vanCtrlRef.current = ctrl;
    }
    return () => {
      ctrl?.dispose();
      vanCtrlRef.current = null;
    };
  }, [reducedMotion]);

  // IntersectionObserver for smooth 3D card reveal (data-in survives React className re-renders)
  useEffect(() => {
    const els = anchorRefs.current.filter((el): el is HTMLElement => Boolean(el && el.classList.contains('rv')));
    const show = (el: HTMLElement) => {
      el.dataset.in = '1';
    };

    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              show(entry.target as HTMLElement);
              io.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.01, rootMargin: '260px 0px' }
      );
      els.forEach((el) => io.observe(el));
      const fallbackTimer = window.setTimeout(() => els.forEach(show), 800);
      return () => {
        io.disconnect();
        clearTimeout(fallbackTimer);
      };
    }
    els.forEach(show);
  }, []);

  // Layout observer + GSAP ScrollTrigger + continuous zig-zag van drive loop
  useEffect(() => {
    recomputeLayout();
    updateCardTilt();

    const trigger = ScrollTrigger.create({
      start: 0,
      end: 'max',
      scrub: reducedMotion ? 0 : 0.45,
      onUpdate: (self) => {
        scrollProxyRef.current.v = self.progress;
        if (barRef.current) {
          barRef.current.style.transform = `scaleX(${self.progress})`;
        }
        updateCardTilt();
      },
      onRefresh: () => {
        recomputeLayout();
        updateCardTilt();
      },
    });

    const onResize = () => {
      recomputeLayout();
      updateCardTilt();
      ScrollTrigger.refresh();
    };
    window.addEventListener('resize', onResize);

    const ro = new ResizeObserver(() => {
      recomputeLayout();
    });
    if (wrapRef.current) ro.observe(wrapRef.current);

    let rafId = 0;
    let lastMs = performance.now();

    const stepLoop = (now: number) => {
      rafId = requestAnimationFrame(stepLoop);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastMs) / 1000));
      lastMs = now;

      const wps = waypointsRef.current;
      const wrap = wrapRef.current;
      const vanc = vancRef.current;
      if (!wps.length || !wrap || !vanc) return;

      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const idleMode = maxScroll <= 40;
      const wrapTop = offsetTopRelativeTo(wrap, null);

      const rawScrollY = scrollProxyRef.current.v * maxScroll;
      const viewportFocusY = rawScrollY + window.innerHeight * 0.48 - wrapTop;
      const startBlend = Math.min(1, Math.max(0, rawScrollY / 260));
      const focusY = idleMode
        ? wps[0].y + (((now / 1000) * 0.05) % 1) * (wps[wps.length - 1].y - wps[0].y)
        : wps[0].y + (viewportFocusY - wps[0].y) * startBlend;

      const sample = sampleZigzagMotion(wps, focusY);

      const vp = vanPosRef.current;
      if (!pausedRef.current) {
        const damp = reducedMotion ? 1 : 1 - Math.exp(-7.5 * dt);
        const prevX = vp.x;
        const prevY = vp.y;
        vp.x += (sample.x - vp.x) * damp;
        vp.y += (sample.y - vp.y) * damp;
        vp.vx = (vp.x - prevX) / dt;
        vp.vy = (vp.y - prevY) / dt;
        vp.heading += (sample.heading - vp.heading) * damp;
      } else {
        vp.vx = 0;
        vp.vy = 0;
      }

      const vw = vanc.offsetWidth || 640;
      const vh = vanc.offsetHeight || 430;
      const isCompact = window.innerWidth <= 639;
      const desktopTargetScale = window.innerWidth <= 960 ? 0.44 : 0.37;
      const compactTargetScale = window.innerWidth <= 480 ? 0.24 : 0.27;
      const heroScale = computeHeroVanScale(
        focusY,
        wps[0].y,
        wps[1]?.y ?? wps[0].y + 620,
        desktopTargetScale,
        compactTargetScale,
        isCompact
      );
      vanc.style.transform = `translate3d(${(vp.x - vw / 2).toFixed(1)}px, ${(vp.y - vh / 2).toFixed(1)}px, 0px) scale(${heroScale.toFixed(4)})`;
      vanc.dataset.scale = heroScale.toFixed(3);
      vanc.dataset.heroMode = heroScale > 0.72 ? '1' : '0';

      // Update yellow zig-zag road progress trace
      const progPath = progressPathRef.current;
      if (progPath && progPath.dataset.totalLen) {
        const totalLen = Number(progPath.dataset.totalLen);
        const drawn = totalLen * (0.04 + sample.routeProgress * 0.92);
        progPath.style.strokeDashoffset = String(Math.max(0, totalLen - drawn));
      }

      // Find closest stop to current van position
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < wps.length; i++) {
        const d = Math.hypot(wps[i].x - vp.x, wps[i].y - vp.y);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      if (bestIdx !== activeStopRef.current) {
        activeStopRef.current = bestIdx;
        setActiveStopIndex(bestIdx);
      }

      // Drive 3D van wheels, steering, suspension & door
      const speedMag = Math.hypot(vp.vx, vp.vy) * (vp.vy >= -2 ? 1 : -1);
      vanCtrlRef.current?.updateState({
        velocity: reducedMotion ? 0 : speedMag,
        heading: vp.heading,
        parked: sample.parked && Math.abs(speedMag) < 65,
        cardSide: wps[bestIdx]?.side || 'center',
        doorOpen: doorOpenRef.current,
      });

      // Subtle parallax on 2D city map backdrop
      if (bgSvgRef.current) {
        bgSvgRef.current.style.transform = `translateY(${-((window.pageYOffset * 0.18) % 720)}px)`;
      }
    };

    rafId = requestAnimationFrame(stepLoop);
    const t1 = window.setTimeout(onResize, 250);
    const t2 = window.setTimeout(onResize, 1000);

    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(t1);
      clearTimeout(t2);
      trigger.kill();
      window.removeEventListener('resize', onResize);
      ro.disconnect();
    };
  }, [recomputeLayout, reducedMotion, updateCardTilt]);

  // Pointer-reactive 3D card hover tilt
  const handleCardPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (reducedMotion || window.innerWidth < 860) return;
    const card = e.currentTarget;
    const r = card.getBoundingClientRect();
    card.style.setProperty('--hy', `${(((e.clientX - r.left) / r.width - 0.5) * 10).toFixed(2)}deg`);
    card.style.setProperty('--hx', `${(-((e.clientY - r.top) / r.height - 0.5) * 8).toFixed(2)}deg`);
  };

  const handleCardPointerLeave = (e: React.PointerEvent<HTMLElement>) => {
    const card = e.currentTarget;
    card.style.setProperty('--hy', '0deg');
    card.style.setProperty('--hx', '0deg');
  };

  const handleReset = () => {
    setDemoState(INITIAL_DEMO_STATE);
    setPaused(false);
    pausedRef.current = false;
    const first = waypointsRef.current[0];
    if (first) {
      vanPosRef.current.x = first.x;
      vanPosRef.current.y = first.y;
    }
    window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
  };

  const scrollToStop = useCallback(
    (idx: number, moveFocus = false) => {
      const clamped = Math.max(0, Math.min(STOP_ORDER.length - 1, idx));
      const el = anchorRefs.current[clamped];
      if (el) {
        el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
        if (moveFocus) {
          el.focus({ preventScroll: true });
        }
      }
    },
    [reducedMotion]
  );

  const handleCardActivate = (idx: number, e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, [role="button"]')) return;
    scrollToStop(idx);
  };

  const handleCardKeyDown = (idx: number, e: React.KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      scrollToStop(idx);
    } else if (e.key === 'ArrowDown' || e.key === 'PageDown') {
      e.preventDefault();
      scrollToStop(idx + 1, true);
    } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
      e.preventDefault();
      scrollToStop(idx - 1, true);
    }
  };

  const setAnchorRef = (idx: number) => (el: HTMLElement | null) => {
    anchorRefs.current[idx] = el;
  };

  const activeStopMeta = STOP_ORDER[activeStopIndex] || STOP_ORDER[0];
  const progressPercent = ((activeStopIndex + 1) / STOP_ORDER.length) * 100;

  return (
    <>
      <div id="bar" ref={barRef} />
      <CityMapBackdrop offsetYRef={bgSvgRef} />

      <nav className="topbar" aria-label="RouteBridge showcase">
        <a className="lockup" href="#top" aria-label="RouteBridge">
          <BrandMark />
          <span className="wm">RouteBridge</span>
        </a>
        <div className="ctl">
          <button
            className="nb"
            id="pause"
            type="button"
            aria-pressed={paused}
            onClick={() => setPaused((p) => !p)}
          >
            <svg className="i" viewBox="0 0 24 24" aria-hidden="true">
              <rect x="6" y="4" width="4" height="16" />
              <rect x="14" y="4" width="4" height="16" />
            </svg>
            <span id="pl">{paused ? 'Resume van' : 'Pause van'}</span>
          </button>
          <button
            className="nb"
            id="reset"
            type="button"
            aria-label="Reset route"
            onClick={handleReset}
          >
            <svg className="i" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 12a9 9 0 1 0 3-6.7" />
              <path d="M3 4v5h5" />
            </svg>
            <span>Reset</span>
          </button>
          <button
            className="nb"
            id="theme"
            type="button"
            aria-label="Switch theme"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          >
            <svg className="i" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
            </svg>
            <span>Theme</span>
          </button>
        </div>
      </nav>

      <ol id="dots" aria-label="Story stops">
        {STOP_ORDER.map((stop, i) => (
          <li key={stop.name + i}>
            <button
              className={`dt${i < activeStopIndex ? ' done' : ''}`}
              type="button"
              aria-current={i === activeStopIndex ? 'step' : undefined}
              aria-label={`Go to stop ${i + 1}: ${stop.name}`}
              onClick={() => scrollToStop(i)}
            >
              <i />
              <span>
                {i + 1} · {stop.name}
              </span>
            </button>
          </li>
        ))}
      </ol>

      <div id="hud">
        <span className="meta" id="hn1">
          Stop {activeStopIndex + 1} of {STOP_ORDER.length}
        </span>
        <b id="hn2">{activeStopMeta.name}</b>
        <div className="hb" aria-hidden="true">
          <i id="hbi" style={{ width: `${progressPercent}%` }} />
        </div>
        <button className="nb" id="det" type="button" onClick={() => setDetailsOpen(true)}>
          Stop details
        </button>
      </div>

      <main id="top">
        <div
          className="wrap"
          id="wrap"
          ref={wrapRef}
          data-active-stop={activeStopIndex + 1}
          data-stop-name={activeStopMeta.name}
        >
          <ZigzagRoadLayer
            waypoints={roadLayout.waypoints}
            wrapWidth={roadLayout.wrapWidth}
            wrapHeight={roadLayout.wrapHeight}
            activeIndex={activeStopIndex}
            isCompact={roadLayout.isCompact}
            progressPathRef={progressPathRef}
          />

          {/* 3D Realistic Van moving in zig-zag across the screen */}
          <div
            id="vanc"
            ref={vancRef}
            className={vanFallback ? 'nofx' : undefined}
            data-testid="van-3d-stage"
            data-ready={vanReady ? '1' : '0'}
            aria-hidden="true"
          >
            <div id="vfb">
              <svg viewBox="0 0 120 154">
                <ellipse cx="60" cy="138" rx="44" ry="10" fill="rgba(0,0,0,0.45)" />
                <rect x="12" y="42" width="8" height="14" rx="2" fill="#18191A" stroke="#3E4037" strokeWidth="1.5" />
                <rect x="100" y="42" width="8" height="14" rx="2" fill="#18191A" stroke="#3E4037" strokeWidth="1.5" />
                <rect
                  x="20"
                  y="14"
                  width="80"
                  height="118"
                  rx="14"
                  fill="#F4C542"
                  stroke="#181A17"
                  strokeWidth="3"
                />
                <rect x="28" y="20" width="64" height="14" rx="4" fill="#141517" />
                <circle cx="34" cy="27" r="2.5" fill="#F4C542" />
                <circle cx="86" cy="27" r="2.5" fill="#F4C542" />
                <rect x="44" y="24" width="32" height="5" rx="2" fill="#F4C542" />
                <rect x="27" y="40" width="66" height="28" rx="5" fill="#0B0C0D" stroke="#181A17" strokeWidth="2" />
                <rect x="28" y="74" width="64" height="34" rx="4" fill="#E3B330" stroke="#181A17" strokeWidth="1.5" />
                <rect x="22" y="112" width="76" height="6" fill="#181A17" />
                <rect x="26" y="119" width="16" height="2.5" rx="1" fill="#F4C542" />
                <rect x="78" y="119" width="16" height="2.5" rx="1" fill="#F4C542" />
                <rect x="26" y="122" width="16" height="5" rx="2" fill="#FFF3D1" />
                <rect x="78" y="122" width="16" height="5" rx="2" fill="#FFF3D1" />
                <rect x="46" y="122" width="28" height="7" rx="2" fill="#181A17" />
                <circle cx="34" cy="136" r="9" fill="#111111" stroke="#F4C542" strokeWidth="2" />
                <circle cx="34" cy="136" r="3" fill="#F4C542" />
                <circle cx="86" cy="136" r="9" fill="#111111" stroke="#F4C542" strokeWidth="2" />
                <circle cx="86" cy="136" r="3" fill="#F4C542" />
              </svg>
            </div>
          </div>

          <p className="sr">
            RouteBridge transport fallback workflow across all stops: start, problem, the shift,
            verification, routes, route map, request, ranking, approval, boarding, parent visibility,
            updates, impact, roles, trust, boundaries and campus arrival.
          </p>

          <section
            className={`hero-stage hero-opening${activeStopIndex === 0 ? ' here' : ''}`}
            id="hero"
            ref={setAnchorRef(0)}
            tabIndex={0}
            aria-current={activeStopIndex === 0 ? 'step' : undefined}
            data-stop
            data-name="Start"
            data-sec="0"
            onClick={(e) => handleCardActivate(0, e)}
            onKeyDown={(e) => handleCardKeyDown(0, e)}
            onPointerMove={handleCardPointerMove}
            onPointerLeave={handleCardPointerLeave}
          >
            <div className="hero-copy">
              <span className="here-tag" aria-hidden="true">
                <i />
                Van starts here
              </span>
              <a className="lockup" href="#top">
                <BrandMark />
                <span className="wm">RouteBridge</span>
              </a>
              <h1>When the bus is missed, the journey should not stop.</h1>
              <p>
                RouteBridge connects verified students, colleges, operators, drivers, parents and
                approved fallback transport in one controlled workflow.
              </p>
              <ul className="markers">
                <li>
                  <StatusIcon kind="check" />
                  Verified route
                </li>
                <li>
                  <StatusIcon kind="pending" />
                  Approval required
                </li>
                <li>
                  <StatusIcon kind="check" />
                  Seats available
                </li>
              </ul>
              <div className="actions">
                <a className="btn p" href="#c-problem">
                  Explore the workflow
                </a>
                <a className="btn" href="#c-roles">
                  Product details
                </a>
              </div>
              <span className="scroll">
                <svg className="i" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 5v14" />
                  <path d="m19 12-7 7-7-7" />
                </svg>
                Follow the fallback route
              </span>
            </div>
          </section>

          <article
            id="c-problem"
            ref={setAnchorRef(1)}
            tabIndex={0}
            aria-current={activeStopIndex === 1 ? 'step' : undefined}
            className={`card wide-card side-left var-windows rv${activeStopIndex === 1 ? ' here' : ''}`}
            data-stop
            data-name="Problem"
            data-sec="1"
            onClick={(e) => handleCardActivate(1, e)}
            onKeyDown={(e) => handleCardKeyDown(1, e)}
            onPointerMove={handleCardPointerMove}
            onPointerLeave={handleCardPointerLeave}
          >
            <span className="here-tag" aria-hidden="true">
              <i />
              Van stopped here
            </span>
            <div className="win-bar" aria-hidden="true">
              <span>PROBLEM REPORT // 01</span>
              <span className="win-x">x</span>
            </div>
            <span className="eyebrow">
              <b>1</b>Problem
            </span>
            <h2>When the regular bus is missed, nothing connects.</h2>
            <div className="pg">
              {PROBLEMS.map(([title, desc, kind], i) => (
                <div className="pgi" key={title}>
                  <span className="no">0{i + 1}</span>
                  <span className="ico">
                    <StatusIcon kind={kind} />
                  </span>
                  <b>{title}</b>
                  <p>{desc}</p>
                </div>
              ))}
            </div>
          </article>

          <article
            ref={setAnchorRef(2)}
            tabIndex={0}
            aria-current={activeStopIndex === 2 ? 'step' : undefined}
            className={`card wide-card side-right var-split rv${activeStopIndex === 2 ? ' here' : ''}`}
            data-stop
            data-name="Before / after"
            data-sec="1"
            onClick={(e) => handleCardActivate(2, e)}
            onKeyDown={(e) => handleCardKeyDown(2, e)}
            onPointerMove={handleCardPointerMove}
            onPointerLeave={handleCardPointerLeave}
          >
            <span className="here-tag" aria-hidden="true">
              <i />
              Van stopped here
            </span>
            <span className="eyebrow">
              <b>2</b>The shift
            </span>
            <h3>From uncertainty to a coordinated arrival</h3>
            <div className="split-grid">
              <div className="split-col split-before">
                <span className="lab">Without RouteBridge</span>
                <ol className="chain" aria-label="Without RouteBridge">
                  <li>Missed bus</li>
                  <li>Uncertainty</li>
                  <li>Unverified alternative</li>
                  <li>Delayed arrival</li>
                </ol>
              </div>
              <div className="split-divider" aria-hidden="true">
                <span>&rarr;</span>
              </div>
              <div className="split-col split-after">
                <span className="lab">With RouteBridge</span>
                <ol className="chain after" aria-label="With RouteBridge">
                  <li>RouteBridge</li>
                  <li>Verified options</li>
                  <li>Approval</li>
                  <li>Coordinated arrival</li>
                </ol>
              </div>
            </div>
          </article>

          <article
            ref={setAnchorRef(3)}
            tabIndex={0}
            aria-current={activeStopIndex === 3 ? 'step' : undefined}
            className={`card side-left var-modal-win rv${activeStopIndex === 3 ? ' here' : ''}`}
            data-stop
            data-name="Verify"
            data-sec="2"
            onClick={(e) => handleCardActivate(3, e)}
            onKeyDown={(e) => handleCardKeyDown(3, e)}
            onPointerMove={handleCardPointerMove}
            onPointerLeave={handleCardPointerLeave}
          >
            <span className="here-tag" aria-hidden="true">
              <i />
              Van stopped here
            </span>
            <div className="win-bar" aria-hidden="true">
              <span>ACCESS GATE // VERIFY 03</span>
              <span className="win-x">x</span>
            </div>
            <span className="eyebrow">
              <b>3</b>Verify
            </span>
            <h2>Only verified students get in.</h2>
            <div className="prof">
              <div className="av" aria-hidden="true">
                A
              </div>
              <div>
                <h3>Student A</h3>
                <p>Northbridge College · Year 2</p>
              </div>
            </div>
            <div className="actions">
              <StatusBadge kind="success" label="Account verified" />
              <StatusBadge kind="success" label="College verified" />
            </div>
            <p>
              Account and college information are verified before routes, stops or requests are
              visible. Unverified students do not get access.
            </p>
          </article>

          <article
            ref={setAnchorRef(4)}
            tabIndex={0}
            aria-current={activeStopIndex === 4 ? 'step' : undefined}
            className={`card wide-card side-right var-dashboard rv${activeStopIndex === 4 ? ' here' : ''}`}
            data-stop
            data-name="Routes"
            data-sec="3"
            onClick={(e) => handleCardActivate(4, e)}
            onKeyDown={(e) => handleCardKeyDown(4, e)}
            onPointerMove={handleCardPointerMove}
            onPointerLeave={handleCardPointerLeave}
          >
            <span className="here-tag" aria-hidden="true">
              <i />
              Van stopped here
            </span>
            <div className="dash-bar" aria-hidden="true">
              <span>DISPATCH TELEMETRY // ACTIVE FLEET</span>
              <span>3 ROUTES LIVE</span>
            </div>
            <span className="eyebrow">
              <b>4</b>Discover
            </span>
            <h2>Approved routes, stops and seats.</h2>
            <div className="dash-grid">
              {ROUTES_DEMO.map(([code, desc, seats, kind, badgeText]) => (
                <div className="rt" key={code}>
                  <div className="row2">
                    <b>{code}</b>
                    <StatusBadge kind={kind} label={badgeText} />
                  </div>
                  <span className="muted">{desc}</span>
                  <div className="cap" role="img" aria-label={`${seats} of 20 seats available`}>
                    <i style={{ width: `${seats * 5}%` }} />
                  </div>
                  <span className="meta">{seats} of 20 seats available</span>
                </div>
              ))}
            </div>
          </article>

          <article
            ref={setAnchorRef(5)}
            tabIndex={0}
            aria-current={activeStopIndex === 5 ? 'step' : undefined}
            className={`card side-left var-routemap rv${activeStopIndex === 5 ? ' here' : ''}`}
            data-stop
            data-name="Route map"
            data-sec="3"
            onClick={(e) => handleCardActivate(5, e)}
            onKeyDown={(e) => handleCardKeyDown(5, e)}
            onPointerMove={handleCardPointerMove}
            onPointerLeave={handleCardPointerLeave}
          >
            <span className="here-tag" aria-hidden="true">
              <i />
              Van stopped here
            </span>
            <div className="viewer-bar" aria-hidden="true">
              <span>ROUTE MAP VIEWER // R-01</span>
              <span>INSPECT</span>
            </div>
            <span className="eyebrow">
              <b>5</b>Route details
            </span>
            <h3>Stops, schedule and capacity</h3>
            <ScreenCard
              screenKey="routeDetail"
              onEnlarge={(k) => setLightboxScreen(k)}
            />
          </article>

          <article
            id="c-request"
            ref={setAnchorRef(6)}
            tabIndex={0}
            aria-current={activeStopIndex === 6 ? 'step' : undefined}
            className={`card side-right var-booking rv${activeStopIndex === 6 ? ' here' : ''}`}
            data-stop
            data-name="Request"
            data-sec="4"
            onClick={(e) => handleCardActivate(6, e)}
            onKeyDown={(e) => handleCardKeyDown(6, e)}
            onPointerMove={handleCardPointerMove}
            onPointerLeave={handleCardPointerLeave}
          >
            <span className="here-tag" aria-hidden="true">
              <i />
              Van stopped here
            </span>
            <div className="term-bar" aria-hidden="true">
              <span>BOOKING TERMINAL // REQUEST</span>
              <span>ACTIVE</span>
            </div>
            <span className="eyebrow">
              <b>6</b>Request
            </span>
            <h2>Missed the bus? Ask for a fallback.</h2>
            <div className="inner" id="reqp">
              <RequestPanel state={demoState} onChange={setDemoState} />
            </div>
          </article>

          <article
            ref={setAnchorRef(7)}
            tabIndex={0}
            aria-current={activeStopIndex === 7 ? 'step' : undefined}
            className={`card side-left var-signboard rv${activeStopIndex === 7 ? ' here' : ''}`}
            data-stop
            data-name="Ranking"
            data-sec="4"
            onClick={(e) => handleCardActivate(7, e)}
            onKeyDown={(e) => handleCardKeyDown(7, e)}
            onPointerMove={handleCardPointerMove}
            onPointerLeave={handleCardPointerLeave}
          >
            <span className="here-tag" aria-hidden="true">
              <i />
              Van stopped here
            </span>
            <div className="sign-header" aria-hidden="true">
              <span>TRANSIT PRIORITY BOARD</span>
              <span>BAY 07</span>
            </div>
            <span className="eyebrow">
              <b>7</b>Recommendations
            </span>
            <h3>Fallback options, ranked</h3>
            <ol className="plist">
              {FALLBACK_RANKING.map(([title, desc], i) => (
                <li key={title}>
                  <span className="nn">{i + 1}</span>
                  <div>
                    <b>{title}</b>
                    <p>{desc}</p>
                  </div>
                  {i === 3 ? <StatusBadge kind="info" label="Information only" /> : <span />}
                </li>
              ))}
            </ol>
          </article>

          <article
            id="c-approve"
            ref={setAnchorRef(8)}
            tabIndex={0}
            aria-current={activeStopIndex === 8 ? 'step' : undefined}
            className={`card side-right var-approval rv${activeStopIndex === 8 ? ' here' : ''}`}
            data-stop
            data-name="Approve"
            data-sec="5"
            onClick={(e) => handleCardActivate(8, e)}
            onKeyDown={(e) => handleCardKeyDown(8, e)}
            onPointerMove={handleCardPointerMove}
            onPointerLeave={handleCardPointerLeave}
          >
            <span className="here-tag" aria-hidden="true">
              <i />
              Van stopped here
            </span>
            <div className="win-bar win-bar-amber" aria-hidden="true">
              <span>HUMAN CHECKPOINT // APPROVAL QUEUE</span>
              <span className="win-x">x</span>
            </div>
            <span className="eyebrow">
              <b>8</b>Approve
            </span>
            <h2>A person decides. Nothing confirms automatically.</h2>
            <div className="inner" id="appp">
              <ApprovalPanel state={demoState} onChange={setDemoState} />
            </div>
          </article>

          <article
            ref={setAnchorRef(9)}
            tabIndex={0}
            aria-current={activeStopIndex === 9 ? 'step' : undefined}
            className={`card side-left var-manifest rv${activeStopIndex === 9 ? ' here' : ''}`}
            data-stop
            data-name="Board"
            data-sec="6"
            onClick={(e) => handleCardActivate(9, e)}
            onKeyDown={(e) => handleCardKeyDown(9, e)}
            onPointerMove={handleCardPointerMove}
            onPointerLeave={handleCardPointerLeave}
          >
            <span className="here-tag" aria-hidden="true">
              <i />
              Van stopped here
            </span>
            <div className="clip-bar" aria-hidden="true">
              <span>DRIVER MANIFEST // BOARDING</span>
              <span>CURBSIDE</span>
            </div>
            <span className="eyebrow">
              <b>9</b>Board
            </span>
            <h2>The driver boards only approved passengers.</h2>
            <div className="inner" id="manp">
              <ManifestPanel state={demoState} />
            </div>
          </article>

          <article
            ref={setAnchorRef(10)}
            tabIndex={0}
            aria-current={activeStopIndex === 10 ? 'step' : undefined}
            className={`card side-right var-parent rv${activeStopIndex === 10 ? ' here' : ''}`}
            data-stop
            data-name="Parent"
            data-sec="7"
            onClick={(e) => handleCardActivate(10, e)}
            onKeyDown={(e) => handleCardKeyDown(10, e)}
            onPointerMove={handleCardPointerMove}
            onPointerLeave={handleCardPointerLeave}
          >
            <span className="here-tag" aria-hidden="true">
              <i />
              Van stopped here
            </span>
            <div className="guard-bar" aria-hidden="true">
              <span>GUARDIAN PORTAL // VISIBILITY</span>
              <span>VERIFIED</span>
            </div>
            <span className="eyebrow">
              <b>10</b>Parent visibility
            </span>
            <h2>Parents see the trip, not guesses.</h2>
            <div className="inner" id="parp">
              <ParentPanel state={demoState} />
            </div>
          </article>

          <article
            ref={setAnchorRef(11)}
            tabIndex={0}
            aria-current={activeStopIndex === 11 ? 'step' : undefined}
            className={`card side-left var-timeline rv${activeStopIndex === 11 ? ' here' : ''}`}
            data-stop
            data-name="Updates"
            data-sec="7"
            onClick={(e) => handleCardActivate(11, e)}
            onKeyDown={(e) => handleCardKeyDown(11, e)}
            onPointerMove={handleCardPointerMove}
            onPointerLeave={handleCardPointerLeave}
          >
            <span className="here-tag" aria-hidden="true">
              <i />
              Van stopped here
            </span>
            <span className="eyebrow">
              <b>11</b>Notifications
            </span>
            <h3>Notification timeline</h3>
            <TimelinePanel state={demoState} />
          </article>

          <article
            ref={setAnchorRef(12)}
            tabIndex={0}
            aria-current={activeStopIndex === 12 ? 'step' : undefined}
            className={`card wide-card side-right var-cinematic rv${activeStopIndex === 12 ? ' here' : ''}`}
            data-stop
            data-name="Impact"
            data-sec="8"
            onClick={(e) => handleCardActivate(12, e)}
            onKeyDown={(e) => handleCardKeyDown(12, e)}
            onPointerMove={handleCardPointerMove}
            onPointerLeave={handleCardPointerLeave}
          >
            <span className="here-tag" aria-hidden="true">
              <i />
              Van stopped here
            </span>
            <span className="eyebrow">
              <b>12</b>Impact
            </span>
            <h2>Connected roles, a completed route, a clearer outcome.</h2>
            <div className="impg">
              {IMPACT_ITEMS.map(([title, desc]) => (
                <div className="big" key={title}>
                  {title}
                  <small>{desc}</small>
                </div>
              ))}
            </div>
          </article>

          <article
            id="c-roles"
            ref={setAnchorRef(13)}
            tabIndex={0}
            aria-current={activeStopIndex === 13 ? 'step' : undefined}
            className={`card wide-card side-left var-console rv${activeStopIndex === 13 ? ' here' : ''}`}
            data-stop
            data-name="Roles"
            data-sec="8"
            onClick={(e) => handleCardActivate(13, e)}
            onKeyDown={(e) => handleCardKeyDown(13, e)}
            onPointerMove={handleCardPointerMove}
            onPointerLeave={handleCardPointerLeave}
          >
            <span className="here-tag" aria-hidden="true">
              <i />
              Van stopped here
            </span>
            <div className="win-bar" aria-hidden="true">
              <span>ROLE CONSOLE // MULTI-SURFACE WORKBENCH</span>
              <span>6 ROLES</span>
            </div>
            <span className="eyebrow">
              <b>13</b>Roles and screens
            </span>
            <div className="two">
              <div className="inner">
                <h2>Pick a role.</h2>
                <p>
                  Each role has controlled access and a specific responsibility. Click a screen to
                  enlarge it.
                </p>
                <div className="rolesb">
                  {ROLES_LIST.map(([roleName], i) => (
                    <button
                      key={roleName}
                      type="button"
                      className="opt"
                      aria-pressed={selectedRoleIndex === i}
                      onClick={() => setSelectedRoleIndex(i)}
                    >
                      {roleName}
                    </button>
                  ))}
                </div>
              </div>
              <div id="rolescr">
                <ScreenCard
                  screenKey={ROLES_LIST[selectedRoleIndex][1]}
                  onEnlarge={(k) => setLightboxScreen(k)}
                />
              </div>
            </div>
          </article>

          <article
            ref={setAnchorRef(14)}
            tabIndex={0}
            aria-current={activeStopIndex === 14 ? 'step' : undefined}
            className={`card side-right var-plaque rv${activeStopIndex === 14 ? ' here' : ''}`}
            data-stop
            data-name="Trust"
            data-sec="8"
            onClick={(e) => handleCardActivate(14, e)}
            onKeyDown={(e) => handleCardKeyDown(14, e)}
            onPointerMove={handleCardPointerMove}
            onPointerLeave={handleCardPointerLeave}
          >
            <span className="here-tag" aria-hidden="true">
              <i />
              Van stopped here
            </span>
            <div className="plaque-tag" aria-hidden="true">
              SAFETY GOVERNANCE // VERIFIED
            </div>
            <span className="eyebrow">
              <b>14</b>Safety and trust
            </span>
            <h3>Built into the workflow</h3>
            <ul className="ul2">
              {TRUST_ITEMS.map((item) => (
                <li key={item}>
                  <StatusIcon kind="check" />
                  {item}
                </li>
              ))}
            </ul>
          </article>

          <article
            ref={setAnchorRef(15)}
            tabIndex={0}
            aria-current={activeStopIndex === 15 ? 'step' : undefined}
            className={`card side-left var-ledger rv${activeStopIndex === 15 ? ' here' : ''}`}
            data-stop
            data-name="Boundaries"
            data-sec="8"
            onClick={(e) => handleCardActivate(15, e)}
            onKeyDown={(e) => handleCardKeyDown(15, e)}
            onPointerMove={handleCardPointerMove}
            onPointerLeave={handleCardPointerLeave}
          >
            <span className="here-tag" aria-hidden="true">
              <i />
              Van stopped here
            </span>
            <div className="ledger-tag" aria-hidden="true">
              SCOPE BOUNDARIES // NON-GOALS
            </div>
            <span className="eyebrow">
              <b>15</b>Boundaries
            </span>
            <h3>What RouteBridge does not do</h3>
            <ul className="ul2">
              {BOUNDARY_ITEMS.map((item) => (
                <li key={item}>
                  <StatusIcon kind="rejected" />
                  {item}
                </li>
              ))}
            </ul>
          </article>

          <section
            className={`hero-stage cta-stage var-arrival${activeStopIndex === 16 ? ' here' : ''}`}
            id="c-cta"
            ref={setAnchorRef(16)}
            tabIndex={0}
            aria-current={activeStopIndex === 16 ? 'step' : undefined}
            data-stop
            data-name="College"
            data-sec="9"
            onClick={(e) => handleCardActivate(16, e)}
            onKeyDown={(e) => handleCardKeyDown(16, e)}
            onPointerMove={handleCardPointerMove}
            onPointerLeave={handleCardPointerLeave}
          >
            <span className="here-tag" aria-hidden="true">
              <i />
              Arrival · College
            </span>
            <a className="lockup" href="#top">
              <BrandMark />
              <span className="wm">RouteBridge</span>
            </a>
            <h2>
              A missed bus should be a transport decision, not a crisis.
            </h2>
            <p>
              RouteBridge turns an unexpected missed trip into a verified, visible and
              approval-based next step.
            </p>
            <div className="actions">
              <a className="btn p" href="/login">
                Log in
              </a>
              <a className="btn" href="/dashboard">
                Dashboard
              </a>
              <a className="btn" href="/routes">
                Routes
              </a>
            </div>
            <p className="muted">
              Access verified college routes, approval queues and live passenger manifests in
              RouteBridge.
            </p>
          </section>
        </div>
      </main>

      <LightboxModal screenKey={lightboxScreen} onClose={() => setLightboxScreen(null)} />
      <StopDetailsModal
        open={detailsOpen}
        stopIndex={activeStopIndex}
        totalStops={STOP_ORDER.length}
        stopName={activeStopMeta.name}
        secIndex={activeStopMeta.sec}
        onClose={() => setDetailsOpen(false)}
      />
    </>
  );
}
