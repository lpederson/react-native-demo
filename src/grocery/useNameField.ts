import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Text field state for renaming something. `commit` saves a changed,
 * non-blank name and puts back the current one otherwise. An unsaved edit
 * is also saved if the field goes away mid-edit (e.g. tapping Done or Back
 * while still typing, before the field's end-editing event).
 */
export function useNameField(value: string, onSave: (name: string) => void) {
  const [text, setText] = useState(value);
  const editing = useRef(false);
  const latest = useRef({ text, value, onSave });
  latest.current = { text, value, onSave };

  // Someone else renamed it: show the new name unless mid-edit.
  useEffect(() => {
    if (!editing.current) {
      setText(value);
    }
  }, [value]);

  const commit = useCallback(() => {
    editing.current = false;
    const { text: current, value: saved, onSave: save } = latest.current;
    const trimmed = current.trim().replace(/\s+/g, ' ');
    if (trimmed && trimmed !== saved) {
      save(trimmed);
      setText(trimmed);
    } else {
      setText(saved);
    }
  }, []);

  useEffect(
    () => () => {
      if (editing.current) {
        const { text: current, value: saved, onSave: save } = latest.current;
        const trimmed = current.trim().replace(/\s+/g, ' ');
        if (trimmed && trimmed !== saved) {
          save(trimmed);
        }
      }
    },
    [],
  );

  const onChangeText = useCallback((next: string) => {
    editing.current = true;
    setText(next);
  }, []);

  return { text, onChangeText, commit };
}
