import { parseDeck } from '../../src/vocab/format';
import { dayStart, schedule } from '../../src/vocab/srs';
import { VocabService } from '../../src/vocab/vocab.service';

const DAY = 86_400_000;
const now = new Date('2026-11-24T12:00:00');
const base = { state: 'new', due: now, interval: 0, ease: 2.5, step: 0 };

describe('srs', () => {
  it('new: good → learning step 1 (10분)', () => {
    const n = schedule(base, 3, now);
    expect(n.state).toBe('learning');
    expect(n.due.getTime() - now.getTime()).toBe(10 * 60_000);
  });
  it('learning last step: good → review 1일', () => {
    const n = schedule({ ...base, state: 'learning', step: 1 }, 3, now);
    expect(n).toMatchObject({ state: 'review', interval: 1 });
  });
  it('new: easy → review 4일', () => {
    expect(schedule(base, 4, now)).toMatchObject({ state: 'review', interval: 4 });
  });
  it('review: good → interval × ease', () => {
    const n = schedule({ ...base, state: 'review', interval: 10 }, 3, now);
    expect(n.interval).toBe(25);
    expect(n.due.getTime() - now.getTime()).toBe(25 * DAY);
  });
  it('review: again → relearning, ease 감소', () => {
    const n = schedule({ ...base, state: 'review', interval: 10 }, 1, now);
    expect(n).toMatchObject({ state: 'relearning', interval: 5, ease: 2.3 });
  });
  it('relearning: good → review', () => {
    expect(schedule({ ...base, state: 'relearning', interval: 5 }, 3, now)).toMatchObject({ state: 'review', interval: 5 });
  });
  it('하루 시작 새벽 4시', () => {
    expect(dayStart(new Date('2026-11-24T03:00:00')).getDate()).toBe(23);
    expect(dayStart(new Date('2026-11-24T05:00:00')).getHours()).toBe(4);
  });
});

describe('format', () => {
  it('정식 양식', () => {
    const d = parseDeck({ format: 'aura-vocab/1', name: 'N3', language: 'ja-JP', cards: [{ front: '勉強', back: '공부', reading: 'べんきょう', tags: ['N3'] }] });
    expect(d).toMatchObject({ name: 'N3', language: 'ja-JP', cards: [{ front: '勉強', back: '공부', reading: 'べんきょう', tags: ['N3'] }] });
  });
  it('배열·별칭·잘못된 줄 건너뜀', () => {
    const d = parseDeck([{ word: 'apple', meaning: '사과' }, ['dog', '개'], { word: 'x' }, 3]);
    expect(d.cards.map((c) => c.front)).toEqual(['apple', 'dog']);
    expect(d.skipped).toBe(2);
  });
  it('cards 없으면 오류', () => {
    expect(() => parseDeck({ name: 'x' })).toThrow();
    expect(() => parseDeck([])).toThrow();
  });
});

describe('주관식 퀴즈', () => {
  const cards = [
    { id: '1', front: '大きい', back: '크다', reading: 'おおきい' },
    { id: '2', front: 'でかい', back: '크다', reading: null },
    { id: '3', front: '本', back: '책', reading: 'ほん' },
  ];
  const service = new VocabService({
    vocabDeck: { findUnique: async () => ({ id: 'd' }) },
    vocabCard: { findMany: async () => [...cards] },
  } as never);

  it('뜻 → 단어: 읽기와 뜻이 같은 다른 카드도 인정, 카드 4개 미만도 가능', async () => {
    const qs = await service.typingQuiz('d', { n: 10, dir: 'bf', pool: 'all' });
    expect(qs).toHaveLength(3);
    expect(qs.find((q) => q.cardId === '1')!.accept.sort()).toEqual(['大きい', 'おおきい', 'でかい'].sort());
    expect(qs.find((q) => q.cardId === '3')!.accept.sort()).toEqual(['本', 'ほん'].sort());
  });
  it('단어 → 발음: 읽기 있는 카드만, 읽기가 정답', async () => {
    const qs = await service.typingQuiz('d', { n: 10, dir: 'fr', pool: 'all' });
    expect(qs.map((q) => [q.front, q.accept]).sort()).toEqual([
      ['大きい', ['おおきい']],
      ['本', ['ほん']],
    ]);
  });
  it('4지선다 발음: 보기는 모두 읽기, 같은 단어의 다른 읽기는 보기에서 제외', async () => {
    const list = [...cards, { id: '4', front: '本', back: '근본', reading: 'もと' }, { id: '5', front: '水', back: '물', reading: 'みず' }];
    const s = new VocabService({
      vocabDeck: { findUnique: async () => ({ id: 'd' }) },
      vocabCard: { findMany: async () => [...list] },
    } as never);
    const qs = await s.quiz('d', { n: 10, dir: 'fr', pool: 'all' });
    expect(qs).toHaveLength(4);
    const q = qs.find((x) => x.cardId === '3')!;
    expect(q).toMatchObject({ prompt: '本', hint: '책' });
    expect(q.choices[q.answer]).toBe('ほん');
    expect([...q.choices].sort()).toEqual(['おおきい', 'ほん', 'みず'].sort());
  });
  it('단어 → 뜻: 읽기는 정답 아님', async () => {
    const qs = await service.typingQuiz('d', { n: 10, dir: 'fb', pool: 'all' });
    expect(qs.find((q) => q.cardId === '3')!.accept).toEqual(['책']);
  });
});
