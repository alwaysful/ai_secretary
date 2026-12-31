import type { QuizDir } from './api';

/** 비교용: 전각→반각, 소문자, 띄어쓰기·문장부호 무시 */
const norm = (s: string) => {
  const t = s.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  return t.replace(/[\p{P}~]/gu, '') || t;
};

/** 여러 답 나누기. 단어 쪽은 쉼표가 표현의 일부일 수 있어 / ; 만. 괄호 안은 안 나눔 */
const split = (s: string, dir: QuizDir) => s.normalize('NFKC').split(dir === 'fb' ? /[,、/;·・\n](?![^()]*\))/ : /[/;\n](?![^()]*\))/);

/** 괄호는 포함해도 빼도 정답: "(값이) 비싸다" → "값이 비싸다", "비싸다" */
const variants = (s: string, dir: QuizDir) =>
  [s.normalize('NFKC'), ...split(s, dir)].flatMap((p) => [p, p.replace(/\([^()]*\)|\[[^[\]]*\]/g, ' ')]).map(norm).filter(Boolean);

/** 주관식 채점. 뜻이 여러 개면 하나만 써도, 순서를 바꿔 다 써도 정답 */
export function isCorrect(input: string, accept: string[], dir: QuizDir): boolean {
  const ok = new Set(accept.flatMap((a) => variants(a, dir)));
  const whole = norm(input);
  if (!whole) return false;
  if (ok.has(whole)) return true;
  const parts = split(input, dir).map(norm).filter(Boolean);
  return parts.length > 1 && parts.every((p) => ok.has(p));
}
