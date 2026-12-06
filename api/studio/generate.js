// api/studio/generate.js — AI Studio image generation / editing.
//
// POST /api/studio/generate
// headers: X-Studio-Key: <STUDIO_ACCESS_KEY>
// body: {
//   mode: 'create' | 'mockup' | 'edit' | 'upscale' | 'logo' | 'banner' | 'icon',
//   prompt: string,
//   images: [dataUrl, ...]   // optional reference photos (max 6)
//   aspectRatio: '1:1' | '4:3' | ... | 'auto',
//   imageSize: '1K' | '2K' | '4K',
//   enhance: boolean          // rewrite the prompt with Claude first
// }
// → { image: 'data:image/jpeg;base64,...', prompt, enhancedPrompt?, model }
//
// Uses Google's Gemini image models ("Nano Banana") through generateContent.
// Model is configurable with GEMINI_IMAGE_MODEL so you can swap when Google
// renames things (they do — often).

import sharp from 'sharp';
import { cors, sendError, requireStudioKey, rateLimit, readJson, parseDataUrl } from '../_lib/http.js';

const DEFAULT_MODEL = 'gemini-nano-banana-2.1';
const ASPECTS = new Set(['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9', '4:1', '1:4']);
const SIZES = new Set(['1K', '2K', '4K']);
const MAX_IMAGES = 6;
const MAX_RESPONSE_B64 = 4_000_000; // stay under Vercel's 4.5 MB response cap

// Mode-specific guardrails added in front of the user's prompt.
const PREAMBLES = {
  create: 'Create a high-quality, photorealistic product image for an Etsy shop.',
  mockup:
    'You are a product photographer making an Etsy listing mockup. Use the attached product photo as the hero. ' +
    'Keep the product itself EXACTLY as it is: same shape, colors, proportions, printed artwork, text and branding. ' +
    'Do not redesign, recolor, add or remove anything on the product. Only build the scene, props, surface and lighting around it.',
  edit:
    'Edit the attached photo as instructed. Change only what the instruction asks for and keep everything else, ' +
    'especially the product, identical.',
  upscale:
    'Re-render the attached image at higher resolution. Sharpen detail and remove noise and compression artifacts. ' +
    'Do NOT change composition, colors, text, or any content. The output must look like the same photo, just crisper.',
  logo:
    'Design a clean, professional shop logo. Flat vector style, centered on a plain solid background, generous padding, ' +
    'no mockup, no photo, no extra text beyond what is requested. Spell any text exactly as given.',
  banner:
    'Design a wide Etsy shop cover banner. Keep the important content in the middle third because Etsy crops the edges ' +
    'on mobile. No small text. Spell any text exactly as given.',
  icon:
    'Design a square Etsy shop icon that reads clearly at 100×100 pixels. Simple, bold, centered, solid background. ' +
    'Spell any text exactly as given.',
};

export default async function handler(req, res) {
  cors(res, 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return sendError(res, 405, 'Method not allowed');
  if (!requireStudioKey(req, res)) return;
  if (!rateLimit(req, res, { limit: 40 })) return;

  let body;
  try { body = await readJson(req); } catch { return sendError(res, 400, 'Invalid JSON body'); }

  const mode = PREAMBLES[body.mode] ? body.mode : 'create';
  const userPrompt = String(body.prompt || '').trim().slice(0, 4000);
  const aspectRatio = ASPECTS.has(body.aspectRatio) ? body.aspectRatio : null; // null = model decides ("Auto")
  const imageSize = SIZES.has(body.imageSize) ? body.imageSize : '1K';
  const images = (Array.isArray(body.images) ? body.images : []).slice(0, MAX_IMAGES).map((x) => parseDataUrl(x)).filter(Boolean);

  if (!userPrompt && mode !== 'upscale') return sendError(res, 400, 'Write a prompt first.');
  if (['mockup', 'edit', 'upscale'].includes(mode) && images.length === 0) {
    return sendError(res, 400, 'Add a product photo first.');
  }

  try {
    let finalUserPrompt = userPrompt;
    let enhancedPrompt;
    if (body.enhance && userPrompt) {
      enhancedPrompt = await enhancePrompt(userPrompt, mode, images.length);
      if (enhancedPrompt) finalUserPrompt = enhancedPrompt;
    }
    const fullPrompt = `${PREAMBLES[mode]}\n\n${finalUserPrompt || ''}`.trim();

    const out = process.env.STUDIO_MOCK === '1'
      ? await mockImage(fullPrompt, aspectRatio, images[0])
      : await geminiImage(fullPrompt, images, aspectRatio, imageSize);

    const image = await toResponseImage(out, mode === 'logo' || mode === 'icon');
    return res.status(200).json({
      image,
      prompt: fullPrompt,
      enhancedPrompt,
      model: process.env.STUDIO_MOCK === '1' ? 'mock' : (process.env.GEMINI_IMAGE_MODEL || DEFAULT_MODEL),
      note: out.text || undefined,
    });
  } catch (err) {
    console.error('[studio/generate]', err);
    return sendError(res, err.status || 500, err.message || 'Generation failed');
  }
}

async function geminiImage(prompt, images, aspectRatio, imageSize) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw Object.assign(new Error('GEMINI_API_KEY is not set on the server.'), { status: 503 });
  const model = process.env.GEMINI_IMAGE_MODEL || DEFAULT_MODEL;

  const imageConfig = { imageSize };
  if (aspectRatio) imageConfig.aspectRatio = aspectRatio;

  const parts = [
    ...images.map((img) => ({ inline_data: { mime_type: img.mime, data: img.data } })),
    { text: prompt },
  ];

  const r = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig },
      }),
    }
  );
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = data?.error?.message || `Gemini HTTP ${r.status}`;
    throw Object.assign(new Error(msg), { status: r.status === 429 ? 429 : 502 });
  }
  if (data.promptFeedback?.blockReason) {
    throw Object.assign(new Error(`Google blocked this prompt (${data.promptFeedback.blockReason}). Try rewording it.`), { status: 422 });
  }
  const cand = data.candidates?.[0];
  const outParts = cand?.content?.parts || [];
  const img = outParts.find((p) => p.inlineData?.data || p.inline_data?.data);
  const text = outParts.filter((p) => p.text).map((p) => p.text).join(' ').trim();
  if (!img) {
    const why = cand?.finishReason && cand.finishReason !== 'STOP' ? ` (${cand.finishReason})` : '';
    throw Object.assign(new Error(`No image came back${why}. ${text || 'Try a more specific prompt.'}`.trim()), { status: 422 });
  }
  const inline = img.inlineData || img.inline_data;
  return { buffer: Buffer.from(inline.data, 'base64'), mime: inline.mimeType || inline.mime_type || 'image/png', text };
}

/** Re-encode so the JSON response stays under Vercel's body limit. */
async function toResponseImage({ buffer, mime }, preferPng) {
  if (preferPng) {
    const png = await sharp(buffer).png({ compressionLevel: 9 }).toBuffer();
    const b64 = png.toString('base64');
    if (b64.length < MAX_RESPONSE_B64) return `data:image/png;base64,${b64}`;
  }
  for (const quality of [92, 85, 75, 65]) {
    const jpg = await sharp(buffer).flatten({ background: '#ffffff' }).jpeg({ quality, mozjpeg: true }).toBuffer();
    const b64 = jpg.toString('base64');
    if (b64.length < MAX_RESPONSE_B64) return `data:image/jpeg;base64,${b64}`;
  }
  // Last resort: shrink.
  const small = await sharp(buffer).resize({ width: 2048, height: 2048, fit: 'inside' }).jpeg({ quality: 80 }).toBuffer();
  return `data:image/jpeg;base64,${small.toString('base64')}`;
}

async function enhancePrompt(prompt, mode, imageCount) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key || process.env.STUDIO_MOCK === '1') return null; // enhancement is optional
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: process.env.STUDIO_TEXT_MODEL || 'claude-haiku-5-5',
        max_tokens: 400,
        system:
          'You rewrite short requests into vivid, specific prompts for an image model that makes Etsy product photos. ' +
          'Describe setting, surface, props, lighting, camera angle and mood in 2-4 sentences. ' +
          'Never invent changes to the product itself. Keep any quoted text exactly. Reply with the prompt only.',
        messages: [{ role: 'user', content: `Task type: ${mode}. Reference photos attached: ${imageCount}.\nRequest: ${prompt}` }],
      }),
    });
    if (!r.ok) return null;
    const data = await r.json();
    return data.content?.map((c) => c.text || '').join('').trim() || null;
  } catch {
    return null;
  }
}

// ---- Mock mode (STUDIO_MOCK=1): free placeholder images for UI testing ----
function dims(aspect) {
  if (!aspect) return [1024, 1024];
  const [w, h] = aspect.split(':').map(Number);
  return w >= h ? [1024, Math.round((1024 * h) / w)] : [Math.round((1024 * w) / h), 1024];
}
async function mockImage(prompt, aspect, firstImage) {
  const [w, h] = dims(aspect);
  const hue = [...prompt].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  const safe = prompt.replace(/[<&>]/g, ' ').slice(-90);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="hsl(${hue},55%,82%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360},45%,62%)"/>
    </linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <text x="50%" y="${h - 40}" font-family="sans-serif" font-size="${Math.max(14, Math.round(w / 48))}" text-anchor="middle" fill="#222" opacity="0.7">MOCK · ${safe}</text>
  </svg>`;
  let img = sharp(Buffer.from(svg));
  if (firstImage) {
    const inner = await sharp(Buffer.from(firstImage.data, 'base64'))
      .resize({ width: Math.round(w * 0.55), height: Math.round(h * 0.6), fit: 'inside' })
      .toBuffer();
    img = img.composite([{ input: inner, gravity: 'centre' }]);
  }
  return { buffer: await img.png().toBuffer(), mime: 'image/png' };
}
