import { autoScrollStep, dropTarget } from './drag';

// Read 06:00 at y 100, Fajr (prayer) 180, Gym 260, Walk 340 (started, locked); rows 70 high, 10 apart.
const rows = { read: { y: 100, h: 70 }, fajr: { y: 180, h: 70 }, gym: { y: 260, h: 70 }, walk: { y: 340, h: 70 } };
const movable = ['read', 'gym'];
const centre = (id: keyof typeof rows, dy: number) => rows[id].y + rows[id].h / 2 + dy;

describe('drop target (D80)', () => {
  it('has no target at lift', () => expect(dropTarget(rows, 'read', centre('read', 0), movable)).toBeUndefined());
  it('finds the row the centre crosses into', () => expect(dropTarget(rows, 'read', centre('read', 170), movable)).toBe('gym'));
  it('never targets a prayer or a locked row', () => {
    expect(dropTarget(rows, 'read', centre('read', 80), movable)).toBeUndefined();
    expect(dropTarget(rows, 'gym', centre('gym', 80), movable)).toBeUndefined();
  });
  it('has no target in the gap between rows', () => expect(dropTarget(rows, 'read', 255, movable)).toBeUndefined());
  it('works in content coordinates after a scroll', () => expect(dropTarget(rows, 'gym', centre('gym', -165 + 5), movable)).toBe('read'));
});

describe('auto-scroll while dragging (D80)', () => {
  it('stays still away from the edges', () => expect(autoScrollStep(300, 600, 1500, 200)).toBe(0));
  it('scrolls down near the bottom, faster nearer the edge', () => {
    const slow = autoScrollStep(560, 600, 1500, 200);
    const fast = autoScrollStep(595, 600, 1500, 200);
    expect(slow).toBeGreaterThan(0);
    expect(fast).toBeGreaterThan(slow);
  });
  it('scrolls up near the top', () => expect(autoScrollStep(10, 600, 1500, 200)).toBeLessThan(0));
  it('stops at the content ends', () => {
    expect(autoScrollStep(10, 600, 1500, 0)).toBe(0);
    expect(autoScrollStep(595, 600, 1500, 900)).toBe(0);
    expect(autoScrollStep(595, 600, 1500, 897)).toBe(3);
  });
});
