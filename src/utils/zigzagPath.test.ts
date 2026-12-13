import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildZigzagSvgPath,
  buildZigzagWaypoints,
  computeHeroVanScale,
  sampleZigzagMotion,
  type CardAnchorMetric,
} from './zigzagPath';

const desktopCards: CardAnchorMetric[] = [
  { top: 0, height: 640, left: 0, width: 520, side: 'center' },
  { top: 760, height: 280, left: 0, width: 520, side: 'left' },
  { top: 1180, height: 280, left: 660, width: 520, side: 'right' },
  { top: 1600, height: 280, left: 0, width: 520, side: 'left' },
];

test('buildZigzagWaypoints places hero focal stop and alternating road stops on desktop', () => {
  const waypoints = buildZigzagWaypoints(desktopCards, 1180, false);
  assert.equal(waypoints.length, 4);
  assert.ok(waypoints[0].x > 700, `expected hero van focal center on right, got ${waypoints[0].x}`);
  assert.ok(waypoints[1].x > 520, `expected left-card stop to sit right, got ${waypoints[1].x}`);
  assert.ok(waypoints[2].x < 660, `expected right-card stop to sit left, got ${waypoints[2].x}`);
  assert.ok(waypoints[3].x > waypoints[2].x, 'expected zig-zag swing back right');
});

test('buildZigzagWaypoints maintains clear alternating zig-zag across mobile and tablet widths', () => {
  const responsiveWidths = [
    { wrapWidth: 304, corridor: 82, minClear: 30, compact: true },
    { wrapWidth: 355, corridor: 94, minClear: 32, compact: true },
    { wrapWidth: 394, corridor: 94, minClear: 34, compact: true },
    { wrapWidth: 732, corridor: 322, minClear: 40, compact: false },
    { wrapWidth: 944, corridor: 504, minClear: 40, compact: false },
  ];

  for (const cfg of responsiveWidths) {
    const cardW = cfg.wrapWidth - cfg.corridor;
    const cards: CardAnchorMetric[] = [
      { top: 0, height: 520, left: 0, width: cardW, side: 'center' },
      { top: 640, height: 240, left: 0, width: cardW, side: 'left' },
      { top: 980, height: 240, left: cfg.corridor, width: cardW, side: 'right' },
      { top: 1320, height: 240, left: 0, width: cardW, side: 'left' },
    ];
    const waypoints = buildZigzagWaypoints(cards, cfg.wrapWidth, cfg.compact);
    assert.ok(waypoints[1].x >= cardW + cfg.minClear, `width ${cfg.wrapWidth}: left card stop must clear right edge`);
    assert.ok(waypoints[2].x <= cfg.corridor - cfg.minClear, `width ${cfg.wrapWidth}: right card stop must clear left edge`);
    assert.ok(waypoints[1].x > waypoints[2].x, `width ${cfg.wrapWidth}: route must zig-zag`);
    assert.ok(waypoints[3].x > waypoints[2].x, `width ${cfg.wrapWidth}: route must zig-zag back`);
  }
});

test('computeHeroVanScale shrinks van monotonically from hero scale 1 to road scale', () => {
  assert.equal(computeHeroVanScale(100, 300, 900, 0.37, 0.22, false), 1);
  assert.equal(computeHeroVanScale(300, 300, 900, 0.37, 0.22, false), 1);
  const midDesktop = computeHeroVanScale(520, 300, 900, 0.37, 0.22, false);
  assert.ok(midDesktop > 0.37 && midDesktop < 1, `expected mid scale between 0.37 and 1, got ${midDesktop}`);
  assert.equal(computeHeroVanScale(900, 300, 900, 0.37, 0.22, false), 0.37);
  assert.equal(computeHeroVanScale(900, 300, 900, 0.37, 0.22, true), 0.22);
});

test('buildZigzagSvgPath emits cubic bezier segments connecting waypoints', () => {
  const waypoints = buildZigzagWaypoints(desktopCards, 1180, false);
  const path = buildZigzagSvgPath(waypoints, 2000);
  assert.ok(path.startsWith('M '), 'SVG path should start with Move command');
  assert.ok(path.includes(' C '), 'SVG path should include cubic Bezier curves');
});

test('sampleZigzagMotion parks at card stops and steers through zig-zag transit', () => {
  const waypoints = buildZigzagWaypoints(desktopCards, 1180, false);

  const atStop1 = sampleZigzagMotion(waypoints, waypoints[1].y);
  assert.equal(atStop1.parked, true);
  assert.equal(atStop1.activeIndex, 1);
  assert.ok(Math.abs(atStop1.x - waypoints[1].x) < 1e-6);

  const mid12Y = (waypoints[1].y + waypoints[2].y) / 2;
  const mid12 = sampleZigzagMotion(waypoints, mid12Y);
  assert.equal(mid12.parked, false);
  assert.ok(mid12.heading < -0.1, `expected leftward heading < -0.1, got ${mid12.heading}`);

  const mid23Y = (waypoints[2].y + waypoints[3].y) / 2;
  const mid23 = sampleZigzagMotion(waypoints, mid23Y);
  assert.equal(mid23.parked, false);
  assert.ok(mid23.heading > 0.1, `expected rightward heading > 0.1, got ${mid23.heading}`);

  const atEnd = sampleZigzagMotion(waypoints, waypoints[3].y + 200);
  assert.equal(atEnd.parked, true);
  assert.equal(atEnd.routeProgress, 1);
  assert.equal(atEnd.activeIndex, 3);
});
