import type { QuizDir, QuizPool } from './api';

const POOLS: [QuizPool, string][] = [
  ['all', '전체'],
  ['unknown', '모르는 것'],
  ['wrong', '틀린 적 있는 것'],
  ['starred', '★ 별표'],
];

/** 퀴즈 시작 전 설정 (4지선다·주관식 공용) */
export function QuizSetup(props: {
  title: string;
  desc?: string;
  n: number;
  setN: (n: number) => void;
  dir: QuizDir;
  setDir: (d: QuizDir) => void;
  pool: QuizPool;
  setPool: (p: QuizPool) => void;
  err: string;
  onStart: () => void;
}) {
  const { n, dir, pool, err } = props;
  return (
    <div className="card vc-quiz-setup">
      <h2>{props.title}</h2>
      {props.desc && <p className="muted">{props.desc}</p>}
      <div className="chips">
        <span className="seg">
          <button className={dir === 'fb' ? 'on' : ''} onClick={() => props.setDir('fb')}>
            단어 → 뜻
          </button>
          <button className={dir === 'bf' ? 'on' : ''} onClick={() => props.setDir('bf')}>
            뜻 → 단어
          </button>
          <button className={dir === 'fr' ? 'on' : ''} onClick={() => props.setDir('fr')}>
            단어 → 발음
          </button>
        </span>
      </div>
      <div className="chips">
        {POOLS.map(([k, l]) => (
          <button key={k} className={`ghost${pool === k ? ' on' : ''}`} onClick={() => props.setPool(k)}>
            {l}
          </button>
        ))}
      </div>
      <label className="field">
        <span>문제 수</span>
        <input type="number" min={1} max={100} value={n} onChange={(e) => props.setN(Math.max(1, Math.min(100, Number(e.target.value) || 1)))} />
      </label>
      {err && <p className="error">{err}</p>}
      <div className="chips">
        <button className="primary" onClick={props.onStart}>
          ▶ 시작
        </button>
      </div>
    </div>
  );
}
