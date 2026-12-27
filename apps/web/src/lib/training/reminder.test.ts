import { expect, it } from 'vitest';

import { readReminder, reminderTimes } from './reminder';

const prefs = { on: true, time: '19:00' };
const wednesday = new Date(2027, 0, 6, 12, 0);

it('lembra só nos dias de treino, na hora escolhida', () => {
  const times = reminderTimes(prefs, [1, 3], wednesday, false);
  expect(times[0]).toEqual(new Date(2027, 0, 6, 19, 0));
  expect(times[1]).toEqual(new Date(2027, 0, 11, 19, 0));
  expect(times).toHaveLength(8);
});

it('não lembra hoje se já treinou ou se a hora passou', () => {
  expect(reminderTimes(prefs, [3], wednesday, true)[0]!.getDate()).toBe(13);
  expect(reminderTimes(prefs, [3], new Date(2027, 0, 6, 20), false)[0]!.getDate()).toBe(13);
});

it('desligado não agenda, e ajuste ilegível volta ao padrão', () => {
  expect(reminderTimes({ ...prefs, on: false }, [3], wednesday, false)).toEqual([]);
  expect(readReminder('{"on":true,"time":"99:00"}')).toEqual({ on: true, time: '19:00' });
  expect(readReminder('x')).toEqual({ on: false, time: '19:00' });
});
