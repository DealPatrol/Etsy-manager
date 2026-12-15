// studio/video.js — listing video (slideshow) renderer. Runs fully in the
// browser: live canvas preview + export with MediaRecorder (MP4 when the
// browser supports it, WebM otherwise). No server cost.

export const VIDEO_ASPECTS = {
  '1:1': [1080, 1080],
  '4:5': [1080, 1350],
  '16:9': [1920, 1080],
};

const TRANSITION_S = 0.6;

export function createSlideshow(canvas) {
  const ctx = canvas.getContext('2d');
  let opts = { images: [], perSlide: 2.5, transition: 'fade', title: '', bg: '#f4efe8', aspect: '1:1' };
  let raf = 0;
  let t0 = 0;

  function setOptions(next) {
    opts = { ...opts, ...next };
    const [w, h] = VIDEO_ASPECTS[opts.aspect] || VIDEO_ASPECTS['1:1'];
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }

  const duration = () => Math.max(1, opts.images.length) * opts.perSlide;

  function drawImage(img, { alpha = 1, dx = 0, scale = 1 } = {}) {
    if (!img) return;
    const W = canvas.width, H = canvas.height;
    ctx.save();
    ctx.globalAlpha = alpha;
    // Blurred cover background so any photo shape fills the frame nicely.
    const cs = Math.max(W / img.naturalWidth, H / img.naturalHeight) * 1.1;
    ctx.filter = 'blur(40px) brightness(1.05)';
    ctx.drawImage(img, (W - img.naturalWidth * cs) / 2 + dx, (H - img.naturalHeight * cs) / 2, img.naturalWidth * cs, img.naturalHeight * cs);
    ctx.filter = 'none';
    // Sharp "contain" foreground.
    const s = Math.min(W / img.naturalWidth, H / img.naturalHeight) * 0.92 * scale;
    const w = img.naturalWidth * s, h = img.naturalHeight * s;
    ctx.shadowColor = 'rgba(0,0,0,.18)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 12;
    ctx.drawImage(img, (W - w) / 2 + dx, (H - h) / 2, w, h);
    ctx.restore();
  }

  function drawTitle(alpha) {
    if (!opts.title || alpha <= 0) return;
    const W = canvas.width, H = canvas.height;
    const fs = Math.round(W / 18);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `700 ${fs}px Georgia, 'Times New Roman', serif`;
    const tw = Math.min(ctx.measureText(opts.title).width, W * 0.86);
    const bh = fs * 1.9, bw = tw + fs * 1.6;
    const x = (W - bw) / 2, y = H - bh - H * 0.07;
    ctx.fillStyle = 'rgba(255,255,255,.88)';
    ctx.beginPath(); ctx.roundRect(x, y, bw, bh, bh / 2); ctx.fill();
    ctx.fillStyle = '#1f1a17'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(opts.title, W / 2, y + bh / 2 + 2, W * 0.86);
    ctx.restore();
  }

  function drawAt(t) {
    const W = canvas.width, H = canvas.height;
    ctx.fillStyle = opts.bg; ctx.fillRect(0, 0, W, H);
    const imgs = opts.images;
    if (!imgs.length) {
      ctx.fillStyle = '#9a8f85'; ctx.font = `500 ${Math.round(W / 30)}px system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.fillText('Add photos to preview your video', W / 2, H / 2);
      return;
    }
    const per = opts.perSlide;
    const i = Math.min(imgs.length - 1, Math.floor(t / per));
    const local = t - i * per;
    const p = Math.min(1, local / TRANSITION_S); // progress of transition into slide i
    const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
    const kb = opts.transition === 'zoom' ? 1 + 0.08 * (local / per) : 1;

    if (i > 0 && p < 1) {
      const prev = imgs[i - 1];
      const prevKb = opts.transition === 'zoom' ? 1.08 : 1;
      if (opts.transition === 'slide') {
        drawImage(prev, { dx: -W * ease });
        drawImage(imgs[i], { dx: W * (1 - ease), scale: kb });
      } else {
        drawImage(prev, { scale: prevKb });
        drawImage(imgs[i], { alpha: ease, scale: kb });
      }
    } else {
      drawImage(imgs[i], { scale: kb });
    }
    // Title shows on the first slide and fades out.
    const titleAlpha = t < per - 0.4 ? Math.min(1, t / 0.4) : Math.max(0, (per - t) / 0.4);
    drawTitle(titleAlpha);
  }

  function play() {
    stop();
    t0 = performance.now();
    const loop = (now) => {
      const t = ((now - t0) / 1000) % duration();
      drawAt(t);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
  }
  function stop() { cancelAnimationFrame(raf); raf = 0; }

  /** Record one pass in real time. Keep the tab visible while it runs. */
  async function exportVideo(onProgress = () => {}) {
    stop();
    const dur = duration();
    const types = ['video/mp4;codecs=avc3.42E01F', 'video/mp4;codecs=avc1.42E01F', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
    const mimeType = types.find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m));
    if (!mimeType) throw new Error('This browser cannot record video. Use Chrome or Edge.');
    // Keep the file under ~3 MB so it fits through the upload endpoint.
    const bps = Math.min(4_000_000, Math.floor((3_000_000 * 8) / dur));
    const stream = canvas.captureStream(30);
    const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: bps });
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise((resolve) => { rec.onstop = resolve; });
    drawAt(0);
    rec.start(250);
    const start = performance.now();
    await new Promise((resolve) => {
      const step = () => {
        const t = (performance.now() - start) / 1000;
        if (t >= dur) { drawAt(dur - 0.001); resolve(); return; }
        drawAt(t); onProgress(t / dur);
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    await new Promise((r) => setTimeout(r, 150));
    rec.stop();
    await done;
    stream.getTracks().forEach((tr) => tr.stop());
    const type = mimeType.split(';')[0];
    return { blob: new Blob(chunks, { type }), ext: type === 'video/mp4' ? 'mp4' : 'webm', duration: dur };
  }

  return { setOptions, drawAt, play, stop, exportVideo, duration, get options() { return opts; } };
}
