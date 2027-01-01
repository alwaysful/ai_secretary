import { useEffect, useRef, useState } from 'react';
import { Deck, QuizDir, QuizPool, TypingQ, vocab } from './api';
import { Speak, useKeys } from './CardFace';
import { isCorrect } from './grade';
import { errMsg, speak } from './lib';
import { QuizSetup } from './QuizSetup';

interface Result {
  q: TypingQ;
  input: string;
  ok: boolean;
}

const save = (r: Result) => void vocab.quizAnswer(r.q.cardId, r.ok).catch(() => undefined);

/** 주관식 퀴즈: 답을 직접 입력 */
export function TypingQuiz(props: { deck: Deck }) {
  const lang = props.deck.language;
  const [n, setN] = useState(20);
  const [dir, setDir] = useState<QuizDir>('fb');
  const [pool, setPool] = useState<QuizPool>('all');
  const [qs, setQs] = useState<TypingQ[] | null>(null);
  const [i, setI] = useState(0);
  const [input, setInput] = useState('');
  const [res, setRes] = useState<Result | null>(null);
  const [wrong, setWrong] = useState<Result[]>([]);
  const [err, setErr] = useState('');

  // 「정답으로 처리」로 바꿀 수 있어 다음으로 넘어갈 때 기록. 도중에 나가면 그때 기록
  const pending = useRef<Result | null>(null);
  pending.current = res;
  useEffect(
    () => () => {
      if (pending.current) save(pending.current);
    },
    [],
  );

  const start = async (list?: TypingQ[]) => {
    setErr('');
    try {
      const x = list ?? (await vocab.typingQuiz(props.deck.id, n, dir, pool));
      if (x.length === 0) throw new Error(dir === 'fr' ? '조건에 맞는, 발음(읽기)이 적힌 카드가 없음' : '조건에 맞는 카드가 없음');
      setQs(x);
      setI(0);
      setInput('');
      setRes(null);
      setWrong([]);
    } catch (e) {
      setQs(null);
      setErr(errMsg(e));
    }
  };

  const q = qs?.[i];
  const grade = (text: string) => {
    if (!q || res) return;
    setRes({ q, input: text.trim(), ok: isCorrect(text, q.accept, dir) });
    speak(q.front, lang);
  };
  const next = () => {
    if (!res) return;
    save(res);
    if (!res.ok) setWrong((w) => [...w, res]);
    setRes(null);
    setInput('');
    setI((x) => x + 1);
  };

  useKeys({ Enter: next, Space: next, ArrowRight: next }, !!res);

  if (!qs)
    return (
      <QuizSetup
        title="주관식 퀴즈 설정"
        desc="답을 직접 입력해요. 띄어쓰기·문장부호는 무시하고, 뜻이 여러 개면 하나만 맞아도 정답이에요. 뜻 → 단어는 읽기로 써도 돼요. 발음은 일본어면 히라가나·가타카나 모두 돼요."
        n={n}
        setN={setN}
        dir={dir}
        setDir={setDir}
        pool={pool}
        setPool={setPool}
        err={err}
        onStart={() => void start()}
      />
    );

  if (!q) {
    const score = qs.length - wrong.length;
    return (
      <div className="card vc-empty">
        <h2>
          결과 {score} / {qs.length} ({Math.round((score / qs.length) * 100)}점)
        </h2>
        {wrong.length > 0 && (
          <ul className="vc-wrong">
            {wrong.map((w) => (
              <li key={w.q.cardId}>
                <b>{w.q.front}</b>
                {w.q.reading && ` (${w.q.reading})`} → {w.q.back} <span className="muted">· 내 답: {w.input || '모름'}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="chips">
          {wrong.length > 0 && (
            <button className="primary" onClick={() => void start(wrong.map((w) => w.q))}>
              틀린 것 다시
            </button>
          )}
          <button className="ghost" onClick={() => void start()}>
            새 퀴즈
          </button>
          <button className="ghost" onClick={() => setQs(null)}>
            설정
          </button>
        </div>
      </div>
    );
  }

  const bf = dir === 'bf';
  const answer = dir === 'fb' ? q.back : bf ? q.front : q.reading;
  const sub = dir === 'fr' ? q.back : q.reading;
  const what = dir === 'fb' ? '뜻' : bf ? '단어' : '발음';
  return (
    <div className="vc-study">
      <div className="vc-counts">
        <span>
          {i + 1} / {qs.length}
        </span>
        <span className="c-again">틀림 {wrong.length + (res && !res.ok ? 1 : 0)}</span>
      </div>
      <div className="vc-card">
        <div className="vc-q">
          <div className={`vc-big${bf ? ' vc-mean' : ''}`} lang={bf ? undefined : (lang ?? undefined)}>
            {bf ? q.back : q.front}
          </div>
          {/* 발음 문제는 답한 뒤에만 듣기 */}
          {(dir === 'fb' || (dir === 'fr' && res)) && <Speak text={q.front} lang={lang} />}
        </div>
        {res && (
          <div className="vc-a" aria-live="polite">
            <div className={res.ok ? 'c-good' : 'c-again'}>{res.ok ? '⭕ 정답' : '❌ 오답'}</div>
            <div className="vc-mean" lang={dir === 'fb' ? undefined : (lang ?? undefined)}>
              {answer}
            </div>
            {sub && <div className="vc-reading">{sub}</div>}
          </div>
        )}
      </div>
      <form
        className="vc-typing"
        onSubmit={(e) => {
          e.preventDefault();
          if (input.trim()) grade(input);
        }}
      >
        <input
          key={i}
          autoFocus
          className={res ? (res.ok ? 'right' : 'wrong') : ''}
          value={input}
          disabled={!!res}
          maxLength={200}
          lang={dir === 'fb' ? 'ko' : (lang ?? undefined)}
          aria-label={`${what} 입력`}
          placeholder={`${what}${bf ? '를' : '을'} 입력하세요`}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            // 한글·일본어 조합 확정 Enter 로 제출되지 않게
            if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) e.preventDefault();
          }}
        />
        {!res && (
          <button className="primary" type="submit" disabled={!input.trim()}>
            제출
          </button>
        )}
      </form>
      <div className="chips vc-typing-act">
        {!res && (
          <button className="ghost" onClick={() => grade('')}>
            모르겠어요
          </button>
        )}
        {res && !res.ok && res.input && (
          <button className="ghost" onKeyDown={(e) => e.stopPropagation()} onClick={() => setRes({ ...res, ok: true })}>
            정답으로 처리
          </button>
        )}
        {res && (
          <button className="primary" onClick={next}>
            다음 <kbd>Enter</kbd>
          </button>
        )}
      </div>
    </div>
  );
}
