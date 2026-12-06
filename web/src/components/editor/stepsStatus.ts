import { useEditor } from './EditorContext';

/**
 * Where the step blocks' tools report what they did: "블록을 삭제했습니다.", "대상을 뺐습니다."
 * (direction.md 29.6). The spec puts these lines in the steps header's status line (29.8, design
 * check C13), said once; until that header exists they go to the editor's polite live region. This
 * is the one place to change when the header takes them over.
 */
export function useStepsStatus(): (text: string) => void {
  return useEditor().announce;
}
