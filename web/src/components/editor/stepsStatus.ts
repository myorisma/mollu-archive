import { useCallback } from 'react';
import { useToast } from '../Toast';

/**
 * Where the step blocks' tools report what they did: "블록을 삭제했습니다.", "대상을 뺐습니다."
 * (direction.md 29.6), as a done toast, read once through its live region (65.5). "대상을
 * 골랐습니다." is not one of these: it is only said.
 */
export function useStepsStatus(): (text: string) => void {
  const toast = useToast();
  return useCallback((text: string) => void toast('done', text), [toast]);
}
