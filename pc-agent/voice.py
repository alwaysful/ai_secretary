"""AURA 목소리 사이드카. RVC v2 목소리 변환 + 노래 커버. stdin/stdout JSON 줄 통신.

요청:
  {"id":1,"cmd":"convert","src":"in.mp3","dst":"out.wav","model":"x.pth","index":"x.index","pitch":0,"index_rate":0.75}
  {"id":2,"cmd":"cover","url":"https://..." | "src":"song.mp3","dst":"out.mp3","work":"tmpdir","model":...,"pitch":0,"index_rate":0.75}
  {"id":3,"cmd":"import","url":"https://...zip","dir":"data/voices/이름"}
--check: 설치 확인만.
개인 로컬 전용. 결과물 업로드·공유 기능 없음.
"""
import glob
import json
import os
import shutil
import subprocess
import sys
import urllib.request
import zipfile

DEVICE = os.environ.get("RVC_DEVICE", "")


def out(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def progress(rid, step):
    out({"event": "progress", "id": rid, "step": step})


def check():
    miss = []
    for mod, pip in (("rvc_python", "rvc-python"), ("demucs", "demucs"), ("yt_dlp", "yt-dlp")):
        try:
            __import__(mod)
        except Exception:  # noqa: BLE001
            miss.append(pip)
    if not shutil.which("ffmpeg"):
        miss.append("ffmpeg(winget install ffmpeg)")
    print(json.dumps({"ok": not miss, "missing": miss}, ensure_ascii=False))
    return 0 if not miss else 1


def device():
    if DEVICE:
        return DEVICE
    try:
        import torch

        return "cuda:0" if torch.cuda.is_available() else "cpu:0"
    except Exception:  # noqa: BLE001
        return "cpu:0"


_rvc = None
_loaded = None


def rvc(model, index):
    """모델 바뀔 때만 다시 로드"""
    global _rvc, _loaded
    if _rvc is None:
        from rvc_python.infer import RVCInference

        _rvc = RVCInference(device=device())
    key = (model, index or "")
    if _loaded != key:
        _rvc.load_model(model, version="v2", index_path=index or "")
        _loaded = key
    return _rvc


def ffmpeg(*args):
    r = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *args], capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"ffmpeg 실패: {r.stderr.strip()[-300:]}")


def convert_file(req, src, dst):
    wav = dst + ".in.wav"
    ffmpeg("-i", src, "-ac", "1", "-ar", "44100", wav)
    try:
        r = rvc(req["model"], req.get("index"))
        r.set_params(f0up_key=int(req.get("pitch", 0)), f0method="rmvpe", index_rate=float(req.get("index_rate", 0.75)), protect=0.33)
        r.infer_file(wav, dst)
    finally:
        if os.path.exists(wav):
            os.remove(wav)


def convert(req):
    convert_file(req, req["src"], req["dst"])
    return {"dst": req["dst"]}


def download(url, work):
    import yt_dlp

    opts = {
        "format": "bestaudio/best",
        "outtmpl": os.path.join(work, "song.%(ext)s"),
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "postprocessors": [{"key": "FFmpegExtractAudio", "preferredcodec": "wav"}],
    }
    with yt_dlp.YoutubeDL(opts) as y:
        info = y.extract_info(url, download=True)
    files = glob.glob(os.path.join(work, "song.wav"))
    if not files:
        raise RuntimeError("음원 다운로드 실패")
    return files[0], str(info.get("title") or "")


def separate(src, work):
    """Demucs로 보컬 / 반주 분리"""
    r = subprocess.run(
        [sys.executable, "-m", "demucs", "--two-stems=vocals", "-n", "htdemucs", "-o", work, src],
        capture_output=True,
        text=True,
    )
    if r.returncode != 0:
        raise RuntimeError(f"demucs 실패: {r.stderr.strip()[-300:]}")
    name = os.path.splitext(os.path.basename(src))[0]
    base = os.path.join(work, "htdemucs", name)
    return os.path.join(base, "vocals.wav"), os.path.join(base, "no_vocals.wav")


def cover(req):
    rid = req.get("id")
    work = req["work"]
    os.makedirs(work, exist_ok=True)
    title = ""
    try:
        if req.get("url"):
            progress(rid, "download")
            src, title = download(req["url"], work)
        else:
            src = req["src"]
        progress(rid, "separate")
        vocals, inst = separate(src, work)
        progress(rid, "convert")
        conv = os.path.join(work, "vocals_rvc.wav")
        convert_file(req, vocals, conv)
        progress(rid, "mix")
        vol = float(req.get("vocal_gain", 1.0))
        ffmpeg(
            "-i", inst, "-i", conv,
            "-filter_complex", f"[1:a]volume={vol}[v];[0:a][v]amix=inputs=2:normalize=0[a]",
            "-map", "[a]", "-b:a", "192k", req["dst"],
        )
        return {"dst": req["dst"], "title": title}
    finally:
        shutil.rmtree(work, ignore_errors=True)


def import_zip(req):
    """zip 받아서 .pth / .index 만 꺼냄 (경로 무시 → zip slip 방지)"""
    d = req["dir"]
    os.makedirs(d, exist_ok=True)
    tmp = os.path.join(d, "_download.zip")
    try:
        urllib.request.urlretrieve(req["url"], tmp)
        got = []
        with zipfile.ZipFile(tmp) as z:
            for info in z.infolist():
                base = os.path.basename(info.filename)
                if info.is_dir() or not base.lower().endswith((".pth", ".index")):
                    continue
                with z.open(info) as s, open(os.path.join(d, base), "wb") as f:
                    shutil.copyfileobj(s, f)
                got.append(base)
        if not any(g.lower().endswith(".pth") for g in got):
            raise RuntimeError("zip에 .pth 없음")
        return {"files": got}
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)


CMDS = {"convert": convert, "cover": cover, "import": import_zip}


def main():
    if "--check" in sys.argv:
        sys.exit(check())
    out({"event": "ready"})
    for line in sys.stdin:
        try:
            req = json.loads(line)
        except ValueError:
            continue
        rid = req.get("id")
        cmd = req.get("cmd")
        try:
            if cmd == "quit":
                out({"id": rid, "ok": True})
                return
            fn = CMDS.get(cmd)
            if not fn:
                out({"id": rid, "ok": False, "error": f"unknown cmd {cmd}"})
            else:
                out({"id": rid, "ok": True, **fn(req)})
        except Exception as e:  # noqa: BLE001
            out({"id": rid, "ok": False, "error": str(e)[:500]})


if __name__ == "__main__":
    main()
