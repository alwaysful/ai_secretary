import { useCallback, useEffect, useState } from 'react';
import { api, CoverJob, CoverStep, RvcCfg, VoiceStatus } from '../../shared/api';

const SAMPLE = '안녕하세요. 저는 AURA예요. 오늘 하루도 같이 힘내 봐요.';
const STEP: Record<CoverStep, string> = {
  queued: '대기',
  download: '① 음원 받는 중',
  separate: '② 보컬·반주 분리 중',
  convert: '③ 목소리 변환 중',
  mix: '④ 합치는 중',
  done: '✅ 완료',
  error: '❌ 실패',
};
const DEFAULT: RvcCfg = { model: '', pitch: 0, indexRate: 0.75 };
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function toDataUrl(f: Blob): Promise<string> {
  return new Promise((done, fail) => {
    const r = new FileReader();
    r.onload = () => done(String(r.result));
    r.onerror = () => fail(r.error);
    r.readAsDataURL(f);
  });
}

/** RVC 목소리: 모델 관리 · TTS 목소리 변환 · 노래 커버. 개인 로컬 전용 */
export function VoicePage(props: { onBack: () => void }) {
  const [st, setSt] = useState<VoiceStatus | null>(null);
  const [err, setErr] = useState('');

  const load = useCallback(() => {
    api.voiceStatus().then(setSt, (e: unknown) => setErr(errText(e)));
  }, []);
  useEffect(load, [load]);

  return (
    <div className="subpage">
      <header className="bar">
        <button className="ghost" onClick={props.onBack}>
          ← 로비
        </button>
        <h1>🎤 목소리 (RVC)</h1>
      </header>
      <div className="subbody">
        {err && <p className="error">{err}</p>}
        {st && !st.ok && (
          <section className="card">
            <h2>설치 필요</h2>
            <p className="error">없음: {st.missing.join(', ') || st.detail}</p>
            <pre>{st.install}</pre>
            <p className="muted">ffmpeg: winget install ffmpeg. GPU(NVIDIA) 있으면 CUDA torch 먼저 설치 → 훨씬 빠름.</p>
          </section>
        )}
        {st && <ModelsCard st={st} reload={load} />}
        {st && <RvcCard st={st} reload={load} />}
        {st && <CoverCard st={st} />}
        <p className="muted">개인 PC 전용. 실존 인물 목소리·노래 결과물은 저작권·초상권 문제 → 공유·업로드 금지.</p>
      </div>
    </div>
  );
}

function ModelsCard(props: { st: VoiceStatus; reload: () => void }) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const add = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const m = await api.importVoice(name.trim(), url.trim());
      setMsg({ ok: true, text: `추가됨: ${m.name} (${m.sizeMb}MB${m.index ? ', index 있음' : ''})` });
      setName('');
      setUrl('');
      props.reload();
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    } finally {
      setBusy(false);
    }
  };

  const del = async (n: string) => {
    if (!window.confirm(`${n} 삭제?`)) return;
    try {
      await api.deleteVoice(n);
      props.reload();
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    }
  };

  return (
    <section className="card">
      <h2>목소리 모델</h2>
      {props.st.models.length === 0 ? (
        <p className="muted">없음. 아래에 RVC v2 zip 링크 넣기, 또는 data/voices/이름/ 폴더에 .pth·.index 직접 넣기.</p>
      ) : (
        <ul className="plain-list">
          {props.st.models.map((m) => (
            <li key={m.name}>
              <b>{m.name}</b> <small className="muted">{m.sizeMb}MB{m.index ? ' · index' : ' · index 없음'}</small>{' '}
              <button className="ghost" onClick={() => void del(m.name)}>
                삭제
              </button>
            </li>
          ))}
        </ul>
      )}
      <label className="field">
        <span>이름</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="예: gura-talk" />
      </label>
      <label className="field">
        <span>zip 링크 (https)</span>
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://huggingface.co/.../model.zip" />
      </label>
      <div className="chips">
        <button className="primary" disabled={busy || !name.trim() || !url.trim() || !props.st.ok} onClick={() => void add()}>
          {busy ? '받는 중…' : '⬇ 받아서 추가'}
        </button>
      </div>
      {msg && <p className={msg.ok ? 'ok-text' : 'error'}>{msg.text}</p>}
      <p className="muted">말하기용(TTS)은 대화 데이터로 학습한 모델, 노래는 노래용 모델이 좋음.</p>
    </section>
  );
}

function Knobs(props: { v: RvcCfg; set: (v: RvcCfg) => void; models: string[] }) {
  const { v, set } = props;
  return (
    <>
      <label className="field">
        <span>목소리 모델</span>
        <select value={v.model} onChange={(e) => set({ ...v, model: e.target.value })}>
          <option value="">선택</option>
          {props.models.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>
          음높이 {v.pitch > 0 ? '+' : ''}
          {v.pitch} 반음 <small className="muted">남→여 +12, 여→남 -12</small>
        </span>
        <input type="range" min={-24} max={24} step={1} value={v.pitch} onChange={(e) => set({ ...v, pitch: Number(e.target.value) })} />
      </label>
      <label className="field">
        <span>닮은 정도(index) {v.indexRate.toFixed(2)}</span>
        <input type="range" min={0} max={1} step={0.05} value={v.indexRate} onChange={(e) => set({ ...v, indexRate: Number(e.target.value) })} />
      </label>
    </>
  );
}

function RvcCard(props: { st: VoiceStatus; reload: () => void }) {
  const [v, setV] = useState<RvcCfg>(props.st.rvc ?? DEFAULT);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [audio, setAudio] = useState('');
  const on = !!props.st.rvc;

  const save = async (cfg: RvcCfg | null) => {
    setBusy(true);
    setMsg(null);
    try {
      await api.saveRvc(cfg);
      setMsg({ ok: true, text: cfg ? `켜짐: ${cfg.model}` : '꺼짐' });
      props.reload();
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    } finally {
      setBusy(false);
    }
  };

  const preview = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await api.saveRvc(v);
      const r = await api.tts(SAMPLE, { engine: 'edge' });
      if (r.rvcError) setMsg({ ok: false, text: `변환 실패: ${r.rvcError}` });
      setAudio(`data:${r.mime};base64,${r.audio}`);
      props.reload();
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <h2>🔊 AI 목소리 바꾸기 {on ? '· 켜짐' : '· 꺼짐'}</h2>
      <p className="muted">서버 TTS(edge·OpenAI·Gemini) 결과를 이 목소리로 변환. 채팅 읽기·AI 친구 전부 적용. 브라우저 TTS는 변환 불가.</p>
      <Knobs v={v} set={setV} models={props.st.models.map((m) => m.name)} />
      <div className="chips">
        <button className="ghost" disabled={busy || !v.model || !props.st.ok} onClick={() => void preview()}>
          {busy ? '변환 중…' : '▶ 저장 + 미리 듣기'}
        </button>
        <button className="primary" disabled={busy || !v.model} onClick={() => void save(v)}>
          켜기 / 저장
        </button>
        {on && (
          <button className="ghost" disabled={busy} onClick={() => void save(null)}>
            끄기
          </button>
        )}
      </div>
      {audio && <audio src={audio} controls autoPlay />}
      {msg && <p className={msg.ok ? 'ok-text' : 'error'}>{msg.text}</p>}
      <p className="muted">첫 변환은 모델 로드로 느림. 노래 커버 작업 중엔 원래 목소리로 읽음.</p>
    </section>
  );
}

function CoverCard(props: { st: VoiceStatus }) {
  const models = props.st.models.map((m) => m.name);
  const [v, setV] = useState<RvcCfg>({ ...DEFAULT, model: models[0] ?? '' });
  const [url, setUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [jobs, setJobs] = useState<CoverJob[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const refresh = useCallback(() => {
    api.covers().then(setJobs, () => undefined);
  }, []);
  const running = jobs.some((j) => j.step !== 'done' && j.step !== 'error');
  useEffect(() => {
    refresh();
    if (!running) return;
    const t = setInterval(refresh, 3000);
    return () => clearInterval(t);
  }, [refresh, running]);

  const start = async () => {
    setBusy(true);
    setErr('');
    try {
      const body = file ? { ...v, file: await toDataUrl(file), mime: file.type } : { ...v, url: url.trim() };
      await api.startCover(body);
      setUrl('');
      setFile(null);
      refresh();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const del = async (id: string) => {
    await api.deleteCover(id).catch((e: unknown) => setErr(errText(e)));
    refresh();
  };

  return (
    <section className="card">
      <h2>🎵 노래 커버</h2>
      <p className="muted">YouTube Music 링크 → 음원 받기 → 보컬·반주 분리(Demucs) → 목소리 변환 → 합치기. CPU면 곡당 수 분~10분+.</p>
      <label className="field">
        <span>YouTube / YouTube Music 링크</span>
        <input value={url} disabled={!!file} onChange={(e) => setUrl(e.target.value)} placeholder="https://music.youtube.com/watch?v=..." />
      </label>
      <label className="field">
        <span>또는 음원 파일 (30MB 이하)</span>
        <input type="file" accept="audio/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      <Knobs v={v} set={setV} models={models} />
      <div className="chips">
        <button className="primary" disabled={busy || !v.model || (!url.trim() && !file) || !props.st.ok} onClick={() => void start()}>
          {busy ? '보내는 중…' : '🎤 커버 만들기'}
        </button>
      </div>
      {err && <p className="error">{err}</p>}
      {jobs.map((j) => (
        <div key={j.id} className="card">
          <div>
            <b>{j.title || j.source}</b> <small className="muted">· {j.model} · {j.pitch > 0 ? '+' : ''}{j.pitch}</small>
          </div>
          <div>{STEP[j.step]}</div>
          {j.error && <p className="error">{j.error}</p>}
          {j.step === 'done' && (
            <>
              <audio src={api.coverUrl(j.id)} controls />
              <div className="chips">
                <a className="ghost" href={api.coverUrl(j.id)} download>
                  ⬇ mp3 저장
                </a>
                <button className="ghost" onClick={() => void del(j.id)}>
                  삭제
                </button>
              </div>
            </>
          )}
          {j.step === 'error' && (
            <button className="ghost" onClick={() => void del(j.id)}>
              지우기
            </button>
          )}
        </div>
      ))}
      <p className="muted">결과는 PC의 data/covers 폴더에만 저장. 서버 껐다 켜면 목록은 비워짐.</p>
    </section>
  );
}
