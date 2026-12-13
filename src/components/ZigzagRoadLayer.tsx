import React, { useEffect } from 'react';
import { STOP_ORDER } from '../data/storyData';
import type { RoadWaypoint } from '../utils/zigzagPath';
import { buildZigzagSvgPath } from '../utils/zigzagPath';
import { StatusIcon } from './Icons';

interface ZigzagRoadLayerProps {
  waypoints: RoadWaypoint[];
  wrapWidth: number;
  wrapHeight: number;
  activeIndex: number;
  isCompact: boolean;
  progressPathRef: React.RefObject<SVGPathElement | null>;
}

export const ZigzagRoadLayer: React.FC<ZigzagRoadLayerProps> = ({
  waypoints,
  wrapWidth,
  wrapHeight,
  activeIndex,
  isCompact,
  progressPathRef,
}) => {
  const pathD = buildZigzagSvgPath(waypoints, wrapHeight);
  const roadWidth = wrapWidth <= 420 ? 28 : wrapWidth <= 680 ? 38 : wrapWidth <= 860 ? 74 : 98;

  useEffect(() => {
    const progressEl = progressPathRef.current;
    if (!progressEl) return;
    const len = progressEl.getTotalLength();
    progressEl.dataset.totalLen = String(len);
    progressEl.style.strokeDasharray = `${len}`;
  }, [pathD, progressPathRef]);

  const feederBranches = !isCompact
    ? waypoints.filter((_, idx) => idx > 0 && (idx % 3 === 1 || idx === waypoints.length - 1))
    : [];

  return (
    <div className="zigzag-road-layer" aria-hidden="true">
      {wrapWidth > 0 && wrapHeight > 0 && pathD && (
        <svg
          className="zigzag-svg"
          width={wrapWidth}
          height={wrapHeight + 160}
          viewBox={`0 0 ${wrapWidth} ${wrapHeight + 160}`}
        >
          {feederBranches.map((wp, idx) => {
            const targetX = wp.side === 'right' ? 0 : wrapWidth;
            const branchPath = `M ${wp.x.toFixed(1)} ${wp.y.toFixed(1)} L ${targetX} ${(wp.y + 20).toFixed(1)}`;
            return (
              <g key={`feeder-${idx}`} opacity="0.86">
                <path
                  d={branchPath}
                  fill="none"
                  stroke="var(--surface)"
                  strokeWidth={46}
                  strokeLinecap="round"
                />
                <path
                  d={branchPath}
                  fill="none"
                  stroke="var(--map-road)"
                  strokeWidth={36}
                  strokeLinecap="round"
                />
                <path
                  d={branchPath}
                  fill="none"
                  stroke="var(--surface)"
                  strokeWidth={2}
                  strokeDasharray="10 12"
                  strokeOpacity="0.72"
                />
              </g>
            );
          })}

          {waypoints.map((wp, i) => {
            if (i === 0) return null;
            const edgeX = wp.cardEdgeX;
            if (!Number.isFinite(edgeX)) return null;
            const apronOffset = Math.min(Math.abs(edgeX - wp.x), isCompact ? 34 : 180);
            if (apronOffset < 4) return null;
            const isActive = i === activeIndex;
            return (
              <g key={`apron-${i}`}>
                <line
                  x1={wp.x}
                  y1={wp.y}
                  x2={edgeX}
                  y2={wp.y}
                  stroke="var(--surface)"
                  strokeWidth={isCompact ? 14 : 30}
                  strokeLinecap="round"
                />
                <line
                  x1={wp.x}
                  y1={wp.y}
                  x2={edgeX}
                  y2={wp.y}
                  stroke={isActive ? 'var(--primary)' : 'var(--road)'}
                  strokeWidth={isCompact ? 8 : 20}
                  strokeLinecap="round"
                  strokeOpacity={isActive ? 0.72 : 0.85}
                />
              </g>
            );
          })}

          <path
            d={pathD}
            fill="none"
            stroke="var(--map-shadow)"
            strokeWidth={roadWidth + 14}
            strokeLinecap="round"
            strokeLinejoin="round"
            transform="translate(4, 6)"
          />

          <path
            d={pathD}
            fill="none"
            stroke="var(--border-strong)"
            strokeWidth={roadWidth + 10}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          <path
            d={pathD}
            fill="none"
            stroke="var(--surface)"
            strokeWidth={roadWidth + 5}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeOpacity="0.72"
          />

          <path
            d={pathD}
            fill="none"
            stroke="var(--road)"
            strokeWidth={roadWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Subtle pedestrian crosswalk markings along campus road approaches */}
          {waypoints.map((wp, i) => {
            if (i === 0) return null;
            const prev = waypoints[i - 1];
            const crossY = prev.cardBottom + Math.max(24, (wp.cardTop - prev.cardBottom) * 0.45);
            if (!Number.isFinite(crossY) || crossY <= wp.y - 24) {
              const cx = i === 1 ? wp.x : (prev.x + wp.x) * 0.5;
              const stripeW = isCompact ? 3 : 5;
              const stripeH = isCompact ? 10 : 14;
              const count = isCompact ? 3 : 5;
              const startX = cx - ((count - 1) * (stripeW * 2)) / 2;
              return (
                <g key={`xwalk-${i}`} fill="var(--fg-muted)" fillOpacity="0.28">
                  {Array.from({ length: count }).map((_, si) => (
                    <rect
                      key={si}
                      x={startX + si * (stripeW * 2)}
                      y={crossY - stripeH / 2}
                      width={stripeW}
                      height={stripeH}
                      rx="1"
                    />
                  ))}
                </g>
              );
            }
            return null;
          })}

          {/* Shuttle Stop Bay Pull-Out Pads & Hero Departure Bay */}
          {waypoints.map((wp, i) => {
            const isActive = i === activeIndex;
            if (i === 0) {
              const padRx = isCompact ? 74 : 152;
              const padRy = isCompact ? 36 : 74;
              return (
                <g key="hero-departure-bay">
                  <ellipse
                    cx={wp.x}
                    cy={wp.y + (isCompact ? 14 : 26)}
                    rx={padRx}
                    ry={padRy}
                    fill="var(--map-road)"
                    stroke={isActive ? 'var(--primary)' : 'var(--border-strong)'}
                    strokeWidth={isActive ? 2.5 : 1.5}
                  />
                  <ellipse
                    cx={wp.x}
                    cy={wp.y + (isCompact ? 14 : 26)}
                    rx={padRx - (isCompact ? 10 : 18)}
                    ry={padRy - (isCompact ? 6 : 11)}
                    fill="none"
                    stroke="var(--primary)"
                    strokeDasharray="8 8"
                    strokeOpacity={isActive ? 0.65 : 0.35}
                    strokeWidth={1.5}
                  />
                </g>
              );
            }

            const bayW = isCompact ? roadWidth * 1.15 : roadWidth * 1.18;
            const bayH = isCompact ? 46 : 84;
            const bayX = wp.x - bayW / 2;
            const bayY = wp.y - bayH / 2;
            const pocketRadius = isCompact ? roadWidth * 0.62 : roadWidth * 0.52;
            return (
              <g key={`bay-pad-${i}`}>
                <rect
                  x={bayX}
                  y={bayY}
                  width={bayW}
                  height={bayH}
                  rx={isCompact ? 8 : 12}
                  fill="var(--map-road)"
                  stroke={isActive ? 'var(--primary)' : 'var(--border-strong)'}
                  strokeWidth={isActive ? 2.5 : 1.5}
                />
                <circle
                  cx={wp.x}
                  cy={wp.y}
                  r={pocketRadius}
                  fill={isActive ? 'var(--accent)' : 'var(--road)'}
                  fillOpacity={isActive ? 0.24 : 1}
                  stroke={isActive ? 'var(--primary)' : 'var(--border-strong)'}
                  strokeWidth={isActive ? 3 : 1.5}
                />
              </g>
            );
          })}

          <path
            d={pathD}
            fill="none"
            stroke="var(--fg-muted)"
            strokeWidth={isCompact ? 1.5 : 2.5}
            strokeDasharray={isCompact ? '8 8' : '14 14'}
            strokeLinecap="round"
            strokeOpacity="0.58"
          />

          <path
            ref={progressPathRef}
            d={pathD}
            fill="none"
            stroke="var(--primary)"
            strokeWidth={isCompact ? 3 : 5}
            strokeLinecap="round"
            strokeOpacity="0.95"
            className="zigzag-progress-path"
          />
        </svg>
      )}

      <div className="zigzag-bays">
        {waypoints.map((wp, i) => {
          if (i === 0) return null;
          const stop = STOP_ORDER[i];
          const isCur = i === activeIndex;
          const isDone = i < activeIndex;
          const baySideClass = wp.side === 'right' ? 'bay-right-card' : 'bay-left-card';
          return (
            <div
              key={stop.name + i}
              className={`bay-node ${baySideClass}${isCur ? ' cur' : ''}${isDone ? ' done' : ''}`}
              style={{
                left: `${wp.x}px`,
                top: `${wp.y}px`,
              }}
            >
              <span className="sgn">
                <StatusIcon kind={stop.icon} />
                <i className="bn">{i + 1}</i>
              </span>
              {!isCompact && (
                <span className="bay-sign">
                  <b>RB-{String(i + 1).padStart(2, '0')}</b>
                  <span>{stop.name}</span>
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
