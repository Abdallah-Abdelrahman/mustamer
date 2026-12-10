import { fixedClock } from './clock';

test('fixedClock returns the injected instant and time zone', () => {
  const clock = fixedClock('2026-12-10T21:30:00Z', 'Africa/Cairo');
  expect(clock.now().toISOString()).toBe('2026-12-10T21:30:00.000Z');
  expect(clock.timeZone).toBe('Africa/Cairo');
});
