import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

import { useNameField } from '../../src/grocery/useNameField';

let field!: ReturnType<typeof useNameField>;
function Probe({
  value,
  onSave,
}: {
  value: string;
  onSave: (n: string) => void;
}) {
  field = useNameField(value, onSave);
  return null;
}

async function render(value: string, onSave: (n: string) => void) {
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(
      <Probe value={value} onSave={onSave} />,
    );
  });
  return renderer;
}

const act = (run: () => void) => ReactTestRenderer.act(async () => run());

test('saves a changed name, tidied', async () => {
  const onSave = jest.fn();
  const renderer = await render('Costco', onSave);
  await act(() => field.onChangeText('  Costco   run '));
  await act(() => field.commit());
  expect(onSave).toHaveBeenCalledWith('Costco run');
  expect(field.text).toBe('Costco run');
  await act(() => renderer.unmount());
  expect(onSave).toHaveBeenCalledTimes(1);
});

test('a blank or unchanged name puts the old one back', async () => {
  const onSave = jest.fn();
  const renderer = await render('Costco', onSave);
  await act(() => field.onChangeText('   '));
  await act(() => field.commit());
  expect(field.text).toBe('Costco');
  await act(() => field.onChangeText('Costco '));
  await act(() => field.commit());
  expect(onSave).not.toHaveBeenCalled();
  await act(() => renderer.unmount());
});

test('an edit still being typed is saved when the field goes away', async () => {
  const onSave = jest.fn();
  const renderer = await render('Costco', onSave);
  await act(() => field.onChangeText('Warehouse'));
  await act(() => renderer.unmount());
  expect(onSave).toHaveBeenCalledWith('Warehouse');
});

test('follows a rename by someone else, but not mid-edit', async () => {
  const onSave = jest.fn();
  const renderer = await render('Costco', onSave);
  await act(() => renderer.update(<Probe value="Warehouse" onSave={onSave} />));
  expect(field.text).toBe('Warehouse');

  await act(() => field.onChangeText('Mine'));
  await act(() => renderer.update(<Probe value="Theirs" onSave={onSave} />));
  expect(field.text).toBe('Mine');
  await act(() => renderer.unmount());
});
