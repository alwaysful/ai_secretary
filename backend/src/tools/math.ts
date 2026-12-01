/** 수식 OCR: 비전 모델은 Obsidian(Markdown) 형식으로 받고, LaTeX 형식은 여기서 변환 */
export const MATH_SYSTEM = [
  'You are a math OCR engine. Transcribe the image into Obsidian-flavored Markdown.',
  'Every math expression MUST be LaTeX: inline math as $...$, standalone/display equations as $$...$$ on their own lines.',
  'Use standard LaTeX (\\frac, \\sqrt, \\sum, \\int, \\mathbf, \\begin{aligned}, \\begin{pmatrix}, \\begin{cases}).',
  'Keep any surrounding text exactly in its original language (Korean stays Korean). Keep line breaks and order.',
  'Do not solve, explain, translate or add anything. No code fences. If no text, output nothing.',
].join(' ');

/** 모델이 \( \) \[ \] 로 줘도 Obsidian $ / $$ 로 통일 */
export function toObsidian(md: string): string {
  return md
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, x: string) => `$$${x.trim()}$$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_m, x: string) => `$${x.trim()}$`)
    .replace(/\$\$\s*([\s\S]*?)\s*\$\$/g, (_m, x: string) => `$$\n${x.trim()}\n$$`)
    .trim();
}

/** Obsidian $ / $$ → LaTeX \( \) / \[ \]. 수식 하나만 있으면 구분자 없이 순수 식 */
export function toLatex(obsidian: string): string {
  const body = obsidian.trim();
  const only = /^\$\$\s*([\s\S]*?)\s*\$\$$/.exec(body) ?? /^\$([^$\n]+)\$$/.exec(body);
  if (only && !only[1].includes('$')) return only[1].trim();
  return body
    .replace(/\$\$\s*([\s\S]*?)\s*\$\$/g, (_m, x: string) => `\\[\n${x.trim()}\n\\]`)
    .replace(/(?<!\\)\$([^$\n]+?)(?<!\\)\$/g, (_m, x: string) => `\\(${x.trim()}\\)`);
}
