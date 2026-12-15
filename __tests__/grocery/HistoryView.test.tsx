import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

import HistoryView from '../../src/grocery/components/HistoryView';
import TripView from '../../src/grocery/components/TripView';
import type { HistoryRecord } from '../../src/grocery/core/types';

const sam = { id: 'sam', name: 'Sam' };
const start = new Date(2026, 11, 14, 10, 0).getTime();

const trip = (id: string, names: string[]): HistoryRecord => ({
  id,
  shopper: sam,
  startedAt: start,
  finishedAt: start + 30 * 60_000,
  items: names.map((name, i) => ({
    id: name,
    name,
    addedBy: sam,
    addedAt: start - 60_000,
    checkedOffBy: sam,
    checkedOffAt: start + i * 60_000,
  })),
});

type Renderer = ReactTestRenderer.ReactTestRenderer;
const texts = (app: Renderer) =>
  app.root
    .findAll(node => typeof node.props.children === 'string')
    .map(node => node.props.children as string);

async function render(element: React.ReactElement) {
  let app!: Renderer;
  await ReactTestRenderer.act(async () => {
    app = ReactTestRenderer.create(element);
  });
  return app;
}

test('a trip card shows 3 items and how many more there are', async () => {
  const onOpenTrip = jest.fn();
  const big = trip('t1', ['milk', 'eggs', 'bread', 'jam', 'tea']);
  const small = trip('t2', ['salt']);
  const app = await render(
    <HistoryView history={[big, small]} onOpenTrip={onOpenTrip} />,
  );
  const shown = texts(app);
  expect(shown).toEqual(expect.arrayContaining(['milk', 'eggs', 'bread']));
  expect(shown).not.toContain('jam');
  expect(shown).not.toContain('tea');
  expect(
    app.root.findAll(
      node =>
        Array.isArray(node.props.children) &&
        node.props.children.join('') === '+2 more',
    ),
  ).not.toHaveLength(0);

  const card = app.root.find(
    node =>
      typeof node.props.onPress === 'function' &&
      String(node.props.accessibilityLabel).endsWith('5 items'),
  );
  await ReactTestRenderer.act(async () => card.props.onPress());
  expect(onOpenTrip).toHaveBeenCalledWith('t1');
  await ReactTestRenderer.act(async () => app.unmount());
});

test('the trip page lists every item', async () => {
  const names = ['milk', 'eggs', 'bread', 'jam', 'tea'];
  const app = await render(
    <TripView
      record={trip('t1', names)}
      canDelete={false}
      onDeleteTrip={jest.fn()}
      onDeleteItems={jest.fn()}
    />,
  );
  expect(texts(app)).toEqual(expect.arrayContaining(names));
  // Not allowed to delete: no long-press and no Delete trip.
  expect(
    app.root.findAll(node => typeof node.props.onLongPress === 'function'),
  ).toHaveLength(0);
  expect(texts(app)).not.toContain('Delete trip');
  await ReactTestRenderer.act(async () => app.unmount());
});

test('the owner or shopper can delete items or the whole trip', async () => {
  const onDeleteTrip = jest.fn();
  const onDeleteItems = jest.fn();
  const app = await render(
    <TripView
      record={trip('t1', ['milk', 'eggs', 'bread'])}
      canDelete
      onDeleteTrip={onDeleteTrip}
      onDeleteItems={onDeleteItems}
    />,
  );
  const row = (name: string) =>
    app.root.find(node =>
      typeof node.props.onLongPress === 'function' ||
      (typeof node.props.onPress === 'function' &&
        node.props.accessibilityRole === 'checkbox')
        ? node.findAll(child => child.props.children === name).length > 0
        : false,
    );
  const press = (text: string) =>
    ReactTestRenderer.act(async () =>
      app.root
        .find(
          node =>
            typeof node.props.onPress === 'function' &&
            node.findAll(child => child.props.children === text).length > 0,
        )
        .props.onPress(),
    );

  await press('Delete trip');
  expect(onDeleteTrip).toHaveBeenCalledTimes(1);

  await ReactTestRenderer.act(async () => row('milk').props.onLongPress());
  await ReactTestRenderer.act(async () => row('bread').props.onPress());
  expect(texts(app)).not.toContain('Delete trip');
  await press('Delete');
  expect(onDeleteItems).toHaveBeenCalledWith(['milk', 'bread']);
  expect(texts(app)).toContain('Delete trip');
  await ReactTestRenderer.act(async () => app.unmount());
});

test('trips from several lists are labelled with their list', async () => {
  const onOpenTrip = jest.fn();
  const app = await render(
    <HistoryView
      history={[trip('t1', ['milk']), trip('t2', ['nails'])]}
      listNames={
        new Map([
          ['t1', 'Costco'],
          ['t2', 'Hardware'],
        ])
      }
      onOpenTrip={onOpenTrip}
    />,
  );
  const labels = app.root
    .findAll(node => typeof node.props.onPress === 'function')
    .map(node => String(node.props.accessibilityLabel));
  expect(labels.some(label => label.startsWith('Costco · '))).toBe(true);
  expect(labels.some(label => label.startsWith('Hardware · '))).toBe(true);
  await ReactTestRenderer.act(async () => app.unmount());
});
