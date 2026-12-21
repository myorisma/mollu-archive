// The Korean particles after a name in the editor's spoken lines ("아루를 뺐습니다."). A name may
// end in a bracket or a form number ("호시노(무장) 폼 2"): the last syllable or digit as it is read
// decides.

/** The digits as they are read: whether each ends in a final consonant, and whether that is ㄹ. */
const DIGITS: Record<string, 'none' | 'final' | 'rieul'> = {
  '0': 'final', // 영
  '1': 'rieul', // 일
  '2': 'none', // 이
  '3': 'final', // 삼
  '4': 'none', // 사
  '5': 'none', // 오
  '6': 'final', // 육
  '7': 'rieul', // 칠
  '8': 'rieul', // 팔
  '9': 'none', // 구
};

/** How [word] ends as it is read: no final consonant, one, or ㄹ. A word of no Hangul is 'none'. */
function ending(word: string): 'none' | 'final' | 'rieul' {
  for (let at = word.length - 1; at >= 0; at--) {
    const char = word[at];
    const digit = DIGITS[char];
    if (digit) return digit;
    const code = char.charCodeAt(0);
    if (code >= 0xac00 && code <= 0xd7a3) {
      const final = (code - 0xac00) % 28;
      if (final === 0) return 'none';
      return final === 8 ? 'rieul' : 'final';
    }
  }
  return 'none';
}

/** [word] with 을 or 를: "아루를", "호시노(무장)을". */
export function objectOf(word: string): string {
  return `${word}${ending(word) === 'none' ? '를' : '을'}`;
}

/** [word] with 으로 or 로: "호시노(무장)으로", "아루로", "폼 1로". */
export function towards(word: string): string {
  return `${word}${ending(word) === 'final' ? '으로' : '로'}`;
}

/** [word] with 이 or 가: "45가", "37이" (내 모집 기록's start stack warning). */
export function subjectOf(word: string): string {
  return `${word}${ending(word) === 'none' ? '가' : '이'}`;
}

/**
 * [word] with 와 or 과: "45와", "37과". A number goes by its last syllable read: a round ten,
 * hundred or thousand (십, 백, 천) ends in a final consonant, as 영 does, which the trailing 0 gives.
 */
export function withOf(word: string): string {
  return `${word}${ending(word) === 'none' ? '와' : '과'}`;
}

/**
 * [word] with the copula's two forms: [afterFinal] after a final consonant, [afterVowel] after a
 * vowel. copulaOf('45', '이에요', '예요') is "45예요"; copulaOf('37', '이어야', '여야') is "37이어야".
 */
export function copulaOf(word: string, afterFinal: string, afterVowel: string): string {
  return `${word}${ending(word) === 'none' ? afterVowel : afterFinal}`;
}
