import { PointerEvent, useRef, useState } from 'react';

/** 화면·창 하나 골라서 한 장 찍기 (getDisplayMedia) */
export async function grabScreen(): Promise<string> {
  if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('이 브라우저는 화면 캡처 미지원. Win+Shift+S 후 Ctrl+V 사용');
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
  try {
    const v = document.createElement('video');
    v.srcObject = stream;
    v.muted = true;
    await v.play();
    await new Promise((r) => setTimeout(r, 300));
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d')!.drawImage(v, 0, 0);
    return c.toDataURL('image/png');
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

type Box = { x: number; y: number; w: number; h: number };

/** 캡처 화면에서 드래그로 영역 고르기 → 잘린 이미지 Blob */
export function CropOverlay(props: { src: string; onDone: (b: Blob) => void; onCancel: () => void }) {
  const img = useRef<HTMLImageElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const [box, setBox] = useState<Box | null>(null);

  const pos = (e: PointerEvent) => {
    const r = img.current!.getBoundingClientRect();
    return { x: Math.max(0, Math.min(r.width, e.clientX - r.left)), y: Math.max(0, Math.min(r.height, e.clientY - r.top)) };
  };
  const down = (e: PointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    start.current = pos(e);
    setBox({ ...start.current, w: 0, h: 0 });
  };
  const move = (e: PointerEvent) => {
    if (!start.current) return;
    const p = pos(e);
    const s = start.current;
    setBox({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) });
  };
  const up = () => {
    start.current = null;
  };

  const done = () => {
    const el = img.current!;
    const k = el.naturalWidth / el.getBoundingClientRect().width;
    const b = box && box.w > 5 && box.h > 5 ? box : { x: 0, y: 0, w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height };
    const c = document.createElement('canvas');
    c.width = Math.round(b.w * k);
    c.height = Math.round(b.h * k);
    c.getContext('2d')!.drawImage(el, b.x * k, b.y * k, b.w * k, b.h * k, 0, 0, c.width, c.height);
    c.toBlob((blob) => blob && props.onDone(blob), 'image/png');
  };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,.75)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, padding: 16 }}>
      <div style={{ position: 'relative', maxWidth: '100%', maxHeight: '80vh', touchAction: 'none' }} onPointerDown={down} onPointerMove={move} onPointerUp={up}>
        <img ref={img} src={props.src} alt="캡처" draggable={false} style={{ display: 'block', maxWidth: '100%', maxHeight: '80vh', userSelect: 'none', cursor: 'crosshair' }} />
        {box && <div style={{ position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h, border: '2px solid #4ea1ff', background: 'rgba(78,161,255,.15)', pointerEvents: 'none' }} />}
      </div>
      <div className="chips">
        <span className="muted" style={{ color: '#fff' }}>
          수식 부분 드래그
        </span>
        <button className="primary" onClick={done}>
          {box && box.w > 5 ? '이 영역 사용' : '전체 사용'}
        </button>
        <button className="ghost" onClick={props.onCancel}>
          취소
        </button>
      </div>
    </div>
  );
}
