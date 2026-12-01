import { toLatex, toObsidian } from '../../src/tools/math';

describe('수식 OCR 변환', () => {
  it('\\( \\[ → $ $$', () => {
    expect(toObsidian('넓이 \\(S=\\pi r^2\\)\n\\[E=mc^2\\]')).toBe('넓이 $S=\\pi r^2$\n$$\nE=mc^2\n$$');
  });
  it('수식만 → 순수 LaTeX', () => {
    expect(toLatex('$$\n\\frac{a}{b}\n$$')).toBe('\\frac{a}{b}');
    expect(toLatex('$x^2$')).toBe('x^2');
  });
  it('글+수식 → \\( \\) \\[ \\]', () => {
    expect(toLatex('넓이 $S=\\pi r^2$\n$$\nE=mc^2\n$$')).toBe('넓이 \\(S=\\pi r^2\\)\n\\[\nE=mc^2\n\\]');
  });
});
