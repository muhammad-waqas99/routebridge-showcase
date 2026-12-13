export interface CardAnchorMetric {
  top: number;
  height: number;
  left: number;
  width: number;
  side: 'left' | 'right' | 'center';
}

export interface RoadWaypoint {
  x: number;
  y: number;
  cardCenterY: number;
  cardTop: number;
  cardBottom: number;
  cardEdgeX: number;
  side: 'left' | 'right' | 'center';
}

export interface RoadSample {
  x: number;
  y: number;
  heading: number;
  parked: boolean;
  activeIndex: number;
  routeProgress: number;
}

function getTransitionBounds(prev: RoadWaypoint, curr: RoadWaypoint) {
  const span = Math.max(1, curr.y - prev.y);
  const gapTop = Math.min(curr.y - Math.min(20, span * 0.25), Math.max(prev.y + 8, prev.cardBottom + 10));
  const gapBot = Math.max(gapTop + Math.min(24, span * 0.35), Math.min(curr.y - Math.min(20, span * 0.25), curr.cardTop - 10));
  return { gapTop, gapBot, span };
}

export function buildZigzagWaypoints(
  cards: CardAnchorMetric[],
  wrapWidth: number,
  isCompact: boolean
): RoadWaypoint[] {
  if (cards.length === 0) return [];

  if (isCompact) {
    const minMargin = wrapWidth <= 350 ? 34 : 40;
    const minCardGap = wrapWidth <= 350 ? 34 : 38;
    return cards.map((card, i) => {
      if (i === 0) {
        const heroVisualY = card.top + (wrapWidth <= 480 ? 102 : 112);
        return {
          x: wrapWidth * 0.5,
          y: heroVisualY,
          cardCenterY: card.top + card.height / 2,
          cardTop: card.top,
          cardBottom: card.top + card.height,
          cardEdgeX: wrapWidth * 0.5,
          side: 'center',
        };
      }
      const cy = card.top + card.height / 2;
      if (card.side === 'right') {
        const cardEdgeX = card.left;
        const leftCorridorMid = cardEdgeX * 0.5;
        const maxSafe = Math.max(minMargin, cardEdgeX - minCardGap);
        const x = Math.max(minMargin, Math.min(maxSafe, leftCorridorMid));
        return {
          x,
          y: cy,
          cardCenterY: cy,
          cardTop: card.top,
          cardBottom: card.top + card.height,
          cardEdgeX,
          side: card.side,
        };
      }

      const cardEdgeX = card.left + card.width;
      const rightCorridorMid = cardEdgeX + Math.max(0, wrapWidth - cardEdgeX) * 0.5;
      const minSafe = Math.min(wrapWidth - minMargin, cardEdgeX + minCardGap);
      const x = Math.max(minSafe, Math.min(wrapWidth - minMargin, rightCorridorMid));
      return {
        x,
        y: cy,
        cardCenterY: cy,
        cardTop: card.top,
        cardBottom: card.top + card.height,
        cardEdgeX,
        side: card.side,
      };
    });
  }

  return cards.map((card, i) => {
    const cy = card.top + card.height / 2;
    if (i === 0) {
      const heroVanX = wrapWidth >= 960 ? wrapWidth * 0.67 : wrapWidth * 0.62;
      const heroVanY = card.top + card.height * 0.48;
      return {
        x: heroVanX,
        y: heroVanY,
        cardCenterY: cy,
        cardTop: card.top,
        cardBottom: card.top + card.height,
        cardEdgeX: card.left + card.width,
        side: 'center',
      };
    }

    let x: number;
    let cardEdgeX: number;
    const minEdgeClear = Math.min(132, wrapWidth * 0.14);

    if (card.side === 'left') {
      cardEdgeX = card.left + card.width;
      const openRight = Math.max(0, wrapWidth - cardEdgeX);
      const offset = Math.min(165, Math.max(105, openRight * 0.48));
      x = Math.min(wrapWidth - minEdgeClear, cardEdgeX + offset);
    } else if (card.side === 'right') {
      cardEdgeX = card.left;
      const openLeft = Math.max(0, cardEdgeX);
      const offset = Math.min(165, Math.max(105, openLeft * 0.48));
      x = Math.max(minEdgeClear, cardEdgeX - offset);
    } else {
      cardEdgeX = card.left + card.width;
      const openRight = Math.max(0, wrapWidth - cardEdgeX);
      const offset = Math.min(165, Math.max(100, openRight * 0.48));
      x = Math.min(wrapWidth - minEdgeClear, Math.max(wrapWidth * 0.72, cardEdgeX + offset));
    }

    const minX = minEdgeClear;
    const maxX = Math.max(minX, wrapWidth - minEdgeClear);
    x = Math.max(minX, Math.min(maxX, x));

    return {
      x,
      y: cy,
      cardCenterY: cy,
      cardTop: card.top,
      cardBottom: card.top + card.height,
      cardEdgeX,
      side: card.side,
    };
  });
}

export function computeHeroVanScale(
  focusY: number,
  heroWaypointY: number,
  nextWaypointY: number,
  desktopTargetScale = 0.38,
  compactTargetScale = 0.21,
  isCompact = false
): number {
  const targetScale = isCompact ? compactTargetScale : desktopTargetScale;
  if (focusY <= heroWaypointY) return 1;
  const span = Math.max(120, nextWaypointY - heroWaypointY);
  const raw = Math.min(1, Math.max(0, (focusY - heroWaypointY) / (span * 0.72)));
  if (raw >= 1) return targetScale;
  const eased = raw * raw * (3 - 2 * raw);
  return 1 - eased * (1 - targetScale);
}

export function buildZigzagSvgPath(waypoints: RoadWaypoint[], wrapHeight = 0): string {
  if (waypoints.length === 0) return '';
  if (waypoints.length === 1) return `M ${waypoints[0].x.toFixed(1)} ${waypoints[0].y.toFixed(1)}`;

  const first = waypoints[0];
  const last = waypoints[waypoints.length - 1];
  const bottomExitY = Math.max(last.y + 240, wrapHeight + 120);

  const parts: string[] = [
    `M ${first.x.toFixed(1)} ${first.y.toFixed(1)}`,
  ];

  for (let i = 1; i < waypoints.length; i++) {
    const prev = waypoints[i - 1];
    const curr = waypoints[i];
    const { gapTop, gapBot } = getTransitionBounds(prev, curr);
    const cpOffset = Math.max(18, (gapBot - gapTop) * 0.52);

    parts.push(`L ${prev.x.toFixed(1)} ${gapTop.toFixed(1)}`);
    parts.push(
      `C ${prev.x.toFixed(1)} ${(gapTop + cpOffset).toFixed(1)}, ${curr.x.toFixed(1)} ${(gapBot - cpOffset).toFixed(1)}, ${curr.x.toFixed(1)} ${gapBot.toFixed(1)}`
    );
    parts.push(`L ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`);
  }

  parts.push(`L ${last.x.toFixed(1)} ${bottomExitY.toFixed(1)}`);
  return parts.join(' ');
}

function cubicPoint(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}

function cubicTangent(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const u = 1 - t;
  return 3 * u * u * (p1 - p0) + 6 * u * t * (p2 - p1) + 3 * t * t * (p3 - p2);
}

export function sampleZigzagMotion(waypoints: RoadWaypoint[], focusY: number): RoadSample {
  const n = waypoints.length;
  if (n === 0) {
    return { x: 0, y: 0, heading: 0, parked: true, activeIndex: 0, routeProgress: 0 };
  }
  if (n === 1 || focusY <= waypoints[0].y) {
    return {
      x: waypoints[0].x,
      y: waypoints[0].y,
      heading: 0,
      parked: true,
      activeIndex: 0,
      routeProgress: 0,
    };
  }
  const lastIdx = n - 1;
  if (focusY >= waypoints[lastIdx].y) {
    return {
      x: waypoints[lastIdx].x,
      y: waypoints[lastIdx].y,
      heading: 0,
      parked: true,
      activeIndex: lastIdx,
      routeProgress: 1,
    };
  }

  for (let i = 1; i < n; i++) {
    const prev = waypoints[i - 1];
    const curr = waypoints[i];
    if (focusY <= curr.y) {
      const { gapTop, gapBot, span } = getTransitionBounds(prev, curr);
      const rawFrac = (focusY - prev.y) / span;
      const dwellStart = prev.y + Math.min(span * 0.16, Math.max(14, (gapTop - prev.y) * 0.25));
      const dwellEnd = curr.y - Math.min(span * 0.16, Math.max(14, (curr.y - gapBot) * 0.25));
      const activeIndex = rawFrac < 0.5 ? i - 1 : i;

      if (focusY <= dwellStart) {
        return {
          x: prev.x,
          y: prev.y,
          heading: 0,
          parked: true,
          activeIndex: i - 1,
          routeProgress: (i - 1) / lastIdx,
        };
      }
      if (focusY >= dwellEnd) {
        return {
          x: curr.x,
          y: curr.y,
          heading: 0,
          parked: true,
          activeIndex: i,
          routeProgress: i / lastIdx,
        };
      }

      const driveFrac = Math.min(1, Math.max(0, (focusY - dwellStart) / Math.max(1, dwellEnd - dwellStart)));
      const pathY = prev.y + driveFrac * span;
      const routeProgress = (i - 1 + driveFrac) / lastIdx;

      if (pathY <= gapTop) {
        return {
          x: prev.x,
          y: pathY,
          heading: 0,
          parked: false,
          activeIndex,
          routeProgress,
        };
      }

      if (pathY >= gapBot) {
        return {
          x: curr.x,
          y: pathY,
          heading: 0,
          parked: false,
          activeIndex,
          routeProgress,
        };
      }

      const curveFrac = (pathY - gapTop) / Math.max(1, gapBot - gapTop);
      const t = curveFrac * curveFrac * (3 - 2 * curveFrac);
      const cpOffset = Math.max(18, (gapBot - gapTop) * 0.52);

      const x = cubicPoint(prev.x, prev.x, curr.x, curr.x, t);
      const y = cubicPoint(gapTop, gapTop + cpOffset, gapBot - cpOffset, gapBot, t);
      const dx = cubicTangent(prev.x, prev.x, curr.x, curr.x, t);
      const dy = cubicTangent(gapTop, gapTop + cpOffset, gapBot - cpOffset, gapBot, t);
      const heading = Math.abs(dx) + Math.abs(dy) > 0.001 ? Math.atan2(dx, Math.max(1e-3, dy)) : 0;

      return { x, y, heading, parked: false, activeIndex, routeProgress };
    }
  }

  return {
    x: waypoints[lastIdx].x,
    y: waypoints[lastIdx].y,
    heading: 0,
    parked: true,
    activeIndex: lastIdx,
    routeProgress: 1,
  };
}
