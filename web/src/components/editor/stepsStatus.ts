import { useCallback } from 'react';
import { useEditor } from './EditorContext';

/**
 * Where the step blocks' tools report what they did: "블록을 삭제했습니다.", "대상을 뺐습니다."
 * (direction.md 29.6). The line goes in the steps header's status line (29.8, design check C13)
 * and is said once through the editor's polite live region, since the status line itself is not
 * live. Call it after the edit, which clears the status line. "대상을 골랐습니다." is not one of
 * these: it is only said.
 */
export function useStepsStatus(): (text: string) => void {
  const { showStatus, announce } = useEditor();
  return useCallback(
    (text: string) => {
      showStatus(text, 'done');
      announce(text);
    },
    [showStatus, announce],
  );
}
