import type { HistoryRecord } from '../../src/grocery/core/types';
import { groupHistoryByDay } from '../../src/grocery/historyGroups';
import {
  parseItemNames,
  transcriptToDraft,
} from '../../src/grocery/parseInput';

describe('parseItemNames', () => {
  test('typed text splits on spaces, commas, semicolons and new lines', () => {
    expect(parseItemNames(' milk,  eggs ;\nbread. apples   pears,, ')).toEqual([
      'milk',
      'eggs',
      'bread',
      'apples',
      'pears',
    ]);
  });

  test('spoken text splits only on separators, keeping names whole', () => {
    expect(
      parseItemNames(' ice cream,  eggs ;\nwhole   wheat bread.,, ', 'voice'),
    ).toEqual(['ice cream', 'eggs', 'whole wheat bread']);
  });
});

describe('transcriptToDraft', () => {
  test('turns spoken joiners into commas', () => {
    expect(transcriptToDraft('Add milk eggs and bread then apples.')).toBe(
      'milk eggs, bread, apples',
    );
  });

  test('leaves words that merely contain "and" alone', () => {
    expect(transcriptToDraft('candy and bananas')).toBe('candy, bananas');
  });
});

describe('groupHistoryByDay', () => {
  const record = (id: string, finishedAt: Date): HistoryRecord => ({
    id,
    shopper: { id: 'p1', name: 'Alex' },
    startedAt: finishedAt.getTime() - 60_000,
    finishedAt: finishedAt.getTime(),
    items: [],
  });

  test('groups by local date, newest first, with times only on busy days', () => {
    const days = groupHistoryByDay([
      record('morning', new Date(2026, 11, 14, 9, 5)),
      record('yesterday', new Date(2026, 11, 13, 18, 0)),
      record('evening', new Date(2026, 11, 14, 19, 30)),
    ]);
    expect(
      days.map(day => [day.dateKey, day.showTimes, day.records.map(r => r.id)]),
    ).toEqual([
      ['2026-12-14', true, ['evening', 'morning']],
      ['2026-12-13', false, ['yesterday']],
    ]);
  });
});
