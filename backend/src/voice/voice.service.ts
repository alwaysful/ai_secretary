import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { EnvVars } from '../config/env';
import { PcAgentProcess } from '../pc-control/pc-agent.process';
import { PrismaService } from '../prisma/prisma.service';
import { SpeechOut } from '../ai/providers/tts';
import { stripDataUrl } from '../common/text';

export interface RvcCfg {
  /** data/voices 아래 폴더 이름 */
  model: string;
  /** 반음. 남→여 +12, 여→남 -12 */
  pitch: number;
  indexRate: number;
}

export interface VoiceModel {
  name: string;
  pth: string;
  index: string | null;
  sizeMb: number;
}

export type CoverStep = 'queued' | 'download' | 'separate' | 'convert' | 'mix' | 'done' | 'error';

export interface CoverJob {
  id: string;
  source: string;
  title: string;
  model: string;
  pitch: number;
  step: CoverStep;
  error?: string;
  file?: string;
  createdAt: string;
}

const NAME_RE = /^[\w\-. 가-힣]{1,60}$/;
const TTS_RVC_TIMEOUT_MS = 3 * 60_000;
const COVER_TIMEOUT_MS = 60 * 60_000;
const IMPORT_TIMEOUT_MS = 20 * 60_000;
const IDLE_MS = 10 * 60_000;

/** RVC 목소리 변환 + 노래 커버. 개인 로컬 전용: 결과물은 PC 폴더에만 저장, 업로드 없음 */
@Injectable()
export class VoiceService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(VoiceService.name);
  private readonly python: string;
  private readonly script: string;
  readonly voicesDir: string;
  readonly coversDir: string;
  private agent: PcAgentProcess | null = null;
  private starting: Promise<PcAgentProcess> | null = null;
  private idle?: NodeJS.Timeout;
  private queue: Promise<unknown> = Promise.resolve();
  private cfg: RvcCfg | null = null;
  private readonly jobs = new Map<string, CoverJob>();
  private readonly reqJob = new Map<number, string>();
  private coverRunning = false;
  private checkCache: { at: number; ok: boolean; missing: string[]; detail: string } | null = null;

  constructor(
    config: ConfigService<EnvVars, true>,
    private readonly prisma: PrismaService,
  ) {
    this.python = config.get('PC_PYTHON', { infer: true }) || (process.platform === 'win32' ? 'python' : 'python3');
    const root = existsSync(resolve(process.cwd(), '..', 'pc-agent')) ? resolve(process.cwd(), '..') : process.cwd();
    this.script = join(root, 'pc-agent', 'voice.py');
    this.voicesDir = join(root, 'data', 'voices');
    this.coversDir = join(root, 'data', 'covers');
  }

  async onModuleInit(): Promise<void> {
    const row = await this.prisma.appSettings.findUnique({ where: { id: 1 }, select: { ttsRvc: true } }).catch(() => null);
    this.cfg = (row?.ttsRvc as RvcCfg | null) ?? null;
  }

  onModuleDestroy(): void {
    this.stop();
  }

  rvc(): RvcCfg | null {
    return this.cfg ? { ...this.cfg } : null;
  }

  async setRvc(cfg: RvcCfg | null): Promise<RvcCfg | null> {
    if (cfg) await this.findModel(cfg.model);
    const v = cfg ? ({ model: cfg.model, pitch: cfg.pitch, indexRate: cfg.indexRate } as Prisma.InputJsonValue) : Prisma.DbNull;
    await this.prisma.appSettings.upsert({ where: { id: 1 }, create: { id: 1, ttsRvc: v }, update: { ttsRvc: v } });
    this.cfg = cfg;
    return this.rvc();
  }

  check(): Promise<{ ok: boolean; missing: string[]; detail: string }> {
    const c = this.checkCache;
    if (c && Date.now() - c.at < 30_000) return Promise.resolve(c);
    return new Promise((done) => {
      execFile(this.python, [this.script, '--check'], { timeout: 60_000, windowsHide: true }, (err, stdout, stderr) => {
        let ok = false;
        let missing: string[] = [];
        let detail = '';
        try {
          const r = JSON.parse(stdout.trim().split('\n').pop() ?? '{}') as { ok?: boolean; missing?: string[] };
          ok = !!r.ok;
          missing = r.missing ?? [];
        } catch {
          detail = (stderr || err?.message || 'Python 실행 실패').trim().split('\n').slice(-2).join(' ').slice(0, 300);
        }
        this.checkCache = { at: Date.now(), ok, missing, detail };
        done(this.checkCache);
      });
    });
  }

  async status() {
    return { ...(await this.check()), rvc: this.rvc(), models: await this.models(), install: 'python -m pip install -r pc-agent/requirements-voice.txt' };
  }

  async models(): Promise<VoiceModel[]> {
    await mkdir(this.voicesDir, { recursive: true });
    const out: VoiceModel[] = [];
    for (const d of await readdir(this.voicesDir, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const dir = join(this.voicesDir, d.name);
      const files = await readdir(dir);
      const pth = files.find((f) => f.toLowerCase().endsWith('.pth'));
      if (!pth) continue;
      // added_*.index 가 검색용 인덱스
      const idx = files.find((f) => /^added_.*\.index$/i.test(f)) ?? files.find((f) => f.toLowerCase().endsWith('.index')) ?? null;
      const s = await stat(join(dir, pth));
      out.push({ name: d.name, pth: join(dir, pth), index: idx ? join(dir, idx) : null, sizeMb: Math.round(s.size / 1e5) / 10 });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  private async findModel(name: string): Promise<VoiceModel> {
    const m = (await this.models()).find((x) => x.name === name);
    if (!m) throw new NotFoundException({ code: 'NO_VOICE_MODEL', message: `목소리 모델 없음: ${name}` });
    return m;
  }

  async importZip(name: string, url: string): Promise<VoiceModel> {
    if (!NAME_RE.test(name)) throw new BadRequestException({ code: 'BAD_NAME', message: '이름은 글자·숫자·-_. 공백만, 60자 이내' });
    if (!/^https:\/\/\S+$/i.test(url)) throw new BadRequestException({ code: 'BAD_URL', message: 'https 주소만' });
    await this.ensureInstalled();
    const dir = join(this.voicesDir, name);
    await this.run('import', { url, dir }, IMPORT_TIMEOUT_MS);
    return this.findModel(name);
  }

  async deleteModel(name: string): Promise<void> {
    const m = await this.findModel(name);
    if (this.cfg?.model === m.name) await this.setRvc(null);
    await rm(join(this.voicesDir, m.name), { recursive: true, force: true });
  }

  /** 서버 TTS 결과에 RVC 적용. 꺼짐·커버 작업 중·실패면 원래 음성 그대로 */
  async applyTts(src: SpeechOut): Promise<SpeechOut & { rvc?: string; rvcError?: string }> {
    const cfg = this.cfg;
    if (!cfg || this.coverRunning) return src;
    let model: VoiceModel;
    try {
      model = await this.findModel(cfg.model);
    } catch (e) {
      return { ...src, rvcError: (e as Error).message };
    }
    const id = randomUUID();
    const inFile = join(tmpdir(), `aura-rvc-${id}.${src.mime === 'audio/wav' ? 'wav' : 'mp3'}`);
    const outFile = join(tmpdir(), `aura-rvc-${id}.wav`);
    await writeFile(inFile, src.audio);
    try {
      await this.run('convert', { src: inFile, dst: outFile, model: model.pth, index: model.index, pitch: cfg.pitch, index_rate: cfg.indexRate }, TTS_RVC_TIMEOUT_MS);
      return { audio: await readFile(outFile), mime: 'audio/wav', rvc: model.name };
    } catch (e) {
      this.log.warn(`RVC 변환 실패: ${(e as Error).message}`);
      return { ...src, rvcError: (e as Error).message };
    } finally {
      unlink(inFile).catch(() => undefined);
      unlink(outFile).catch(() => undefined);
    }
  }

  // ── 노래 커버 ──

  listCovers(): CoverJob[] {
    return [...this.jobs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async startCover(input: { url?: string; file?: string; mime?: string; model: string; pitch: number; indexRate: number }): Promise<CoverJob> {
    if (!input.url && !input.file) throw new BadRequestException({ code: 'NO_SOURCE', message: '링크나 파일 필요' });
    if (input.url && !/^https:\/\/(music\.youtube\.com|(www\.|m\.)?youtube\.com|youtu\.be)\//i.test(input.url)) {
      throw new BadRequestException({ code: 'BAD_URL', message: 'YouTube / YouTube Music 링크만' });
    }
    await this.ensureInstalled();
    const model = await this.findModel(input.model);
    await mkdir(this.coversDir, { recursive: true });
    const id = randomUUID();
    let src: string | undefined;
    if (input.file) {
      const buf = Buffer.from(stripDataUrl(input.file), 'base64');
      if (buf.length < 1000) throw new BadRequestException({ code: 'NO_AUDIO', message: '음원 없음' });
      src = join(tmpdir(), `aura-cover-${id}.${input.mime?.includes('wav') ? 'wav' : 'mp3'}`);
      await writeFile(src, buf);
    }
    const job: CoverJob = {
      id,
      source: input.url ?? '업로드 파일',
      title: '',
      model: model.name,
      pitch: input.pitch,
      step: 'queued',
      createdAt: new Date().toISOString(),
    };
    this.jobs.set(id, job);
    const dst = join(this.coversDir, `${id}.mp3`);
    const work = join(tmpdir(), `aura-cover-${id}`);
    void this.run(
      'cover',
      { url: input.url, src, dst, work, model: model.pth, index: model.index, pitch: input.pitch, index_rate: input.indexRate },
      COVER_TIMEOUT_MS,
      id,
    )
      .then((r) => {
        job.step = 'done';
        job.title = String(r.title ?? '') || job.title;
        job.file = dst;
      })
      .catch((e: Error) => {
        job.step = 'error';
        job.error = e.message;
      })
      .finally(() => src && unlink(src).catch(() => undefined));
    return job;
  }

  async coverFile(id: string): Promise<{ path: string; name: string }> {
    const job = this.jobs.get(id);
    if (!job?.file || !existsSync(job.file)) throw new NotFoundException({ code: 'NO_COVER', message: '결과 없음' });
    const safe = (job.title || 'cover').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);
    return { path: job.file, name: `${safe} (${job.model}).mp3` };
  }

  async deleteCover(id: string): Promise<void> {
    const job = this.jobs.get(id);
    if (!job) return;
    if (job.step !== 'done' && job.step !== 'error') throw new BadRequestException({ code: 'BUSY', message: '작업 중' });
    if (job.file) await unlink(job.file).catch(() => undefined);
    this.jobs.delete(id);
  }

  // ── 사이드카 ──

  private async ensureInstalled(): Promise<void> {
    const c = await this.check();
    if (!c.ok) {
      throw new ServiceUnavailableException({
        code: 'VOICE_NOT_INSTALLED',
        message: `목소리 기능 미설치: ${c.missing.join(', ') || c.detail}. 설치: python -m pip install -r pc-agent/requirements-voice.txt`,
      });
    }
  }

  /** 한 번에 하나씩 */
  private run(cmd: string, args: Record<string, unknown>, timeoutMs: number, jobId?: string): Promise<Record<string, unknown>> {
    const task = this.queue.then(async () => {
      const agent = await this.proc();
      clearTimeout(this.idle);
      if (cmd === 'cover') this.coverRunning = true;
      const p = agent.send(cmd, args, timeoutMs);
      if (jobId) this.reqJob.set(agent.lastId, jobId);
      try {
        return await p;
      } finally {
        if (cmd === 'cover') this.coverRunning = false;
        this.idle = setTimeout(() => this.stop(), IDLE_MS);
        this.idle.unref();
      }
    });
    this.queue = task.catch(() => undefined);
    return task;
  }

  private onEvent(ev: { event: string; id?: number; step?: string }): void {
    if (ev.event !== 'progress' || typeof ev.id !== 'number') return;
    const job = this.jobs.get(this.reqJob.get(ev.id) ?? '');
    if (job && ev.step) job.step = ev.step as CoverStep;
  }

  private proc(): Promise<PcAgentProcess> {
    if (this.agent) return Promise.resolve(this.agent);
    if (this.starting) return this.starting;
    const p = new PcAgentProcess(this.python, this.script, (ev) => this.onEvent(ev as { event: string; id?: number; step?: string }));
    this.starting = p
      .start(60_000)
      .then(() => {
        this.agent = p;
        this.log.log('목소리 사이드카 시작');
        return p;
      })
      .finally(() => (this.starting = null));
    return this.starting;
  }

  private stop(): void {
    clearTimeout(this.idle);
    this.agent?.stop();
    this.agent = null;
  }
}
