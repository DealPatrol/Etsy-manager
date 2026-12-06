// studio/presets.js — every prompt template and option list lives here so you
// can tune wording without touching app logic.

export const SIZES = [
  { id: 'auto', label: 'Auto', ratio: null },
  { id: '4:3', label: 'Etsy thumbnail', ratio: '4:3', hint: 'Best for listing photo #1' },
  { id: '1:1', label: 'Square', ratio: '1:1' },
  { id: '4:5', label: 'Portrait', ratio: '4:5' },
  { id: '3:4', label: 'Portrait tall', ratio: '3:4' },
  { id: '2:3', label: 'Tall', ratio: '2:3' },
  { id: '3:2', label: 'Wide', ratio: '3:2' },
  { id: '5:4', label: 'Landscape', ratio: '5:4' },
  { id: '16:9', label: 'Widescreen', ratio: '16:9' },
  { id: '9:16', label: 'Story / Pin', ratio: '9:16' },
  { id: '4:1', label: 'Etsy banner', ratio: '4:1' },
];

// Quick actions on the Create screen: prefill the prompt box.
export const QUICK_ACTIONS = [
  {
    id: 'logo', label: 'Shop logo', icon: 'store', mode: 'logo', size: '1:1',
    prompt: 'A logo for my Etsy shop "{shop}". Clean, modern and memorable. Keep the shop name spelled exactly.',
  },
  {
    id: 'lifestyle', label: 'Lifestyle scene', icon: 'image', mode: 'mockup', size: '4:3', needsPhoto: true,
    prompt: 'Place my product in a bright, cozy lifestyle scene that shows how a customer would use it at home. Natural window light, soft shadows.',
  },
  {
    id: 'holiday', label: 'Holiday look', icon: 'sparkle', mode: 'mockup', size: '4:3', needsPhoto: true,
    prompt: 'Restyle the scene around my product for the holidays: warm string lights, pine sprigs, wrapped gifts, cozy festive mood. Product stays exactly the same.',
  },
  {
    id: 'upscale', label: 'Upscale', icon: 'expand', mode: 'upscale', size: 'auto', imageSize: '2K', needsPhoto: true,
    prompt: 'Upscale this photo to high resolution and sharpen it.',
  },
];

// Mockup scenes (Listing mockup tool).
export const MOCKUP_STYLES = [
  { id: 'lifestyle', label: 'Lifestyle', swatch: ['#d9b99b', '#8a6a4f'],
    prompt: 'On a light oak table in a sunlit Scandinavian living room, a ceramic mug and a linen napkin nearby, soft natural window light from the left, shallow depth of field.' },
  { id: 'flatlay', label: 'Flat lay', swatch: ['#ece6dc', '#6b5d4f'],
    prompt: 'Overhead flat-lay on a textured cream linen surface, styled with a few dried flowers, kraft paper and a pencil, even soft daylight, crisp top-down angle.' },
  { id: 'gift', label: 'Gift-ready', swatch: ['#c9a27e', '#5e7a8a'],
    prompt: 'Presented as a gift: kraft paper wrapping, twine bow, a small handwritten tag, on a warm wooden surface with soft bokeh lights behind.' },
  { id: 'seasonal', label: 'Seasonal', swatch: ['#e89a5b', '#5a3e2b'],
    prompt: 'A warm autumn styling: a lit amber candle, dried orange slices and cinnamon sticks, cozy knit blanket in the background, golden-hour light.' },
  { id: 'wallart', label: 'Wall art in a room', swatch: ['#c7b9d6', '#6d5a7d'],
    prompt: 'The artwork framed in a thin natural-wood frame with white mat, hanging on a warm white wall above a minimalist sofa, a plant to the side, realistic scale and soft daylight. The artwork itself must be unchanged.' },
  { id: 'model', label: 'On a model', swatch: ['#b8cbb3', '#4d6b48'],
    prompt: 'Worn or held by a person (face cropped out of frame), casual neutral clothing, natural outdoor light, lifestyle photography, product clearly in focus.' },
  { id: 'digital', label: 'Digital product', swatch: ['#2f4a6d', '#e8e2d6'],
    prompt: 'Shown as a digital download: displayed on a modern tablet and a printed sheet beside it on a clean white desk with a coffee cup, bright and professional.' },
  { id: 'studio', label: 'Clean studio', swatch: ['#f4f4f2', '#bdbdb8'],
    prompt: 'Professional e-commerce studio shot on a seamless pure white background, soft even lighting, subtle natural shadow under the product, centered.' },
];

// Edit photo tool.
export const EDIT_PRESETS = [
  { id: 'whitebg', label: 'White background', prompt: 'Remove the background and replace it with a clean pure white studio background with a soft natural shadow under the product.' },
  { id: 'retouch', label: 'Clean up', prompt: 'Retouch the photo: remove dust, scratches, stray threads and distracting specks. Fix white balance. Keep everything else identical.' },
  { id: 'light', label: 'Fix lighting', prompt: 'Correct the lighting: brighten the shadows, balance exposure and make the colors true-to-life, like a professional product photo.' },
  { id: 'bg', label: 'New background', prompt: 'Replace the background with: ' },
  { id: 'remove', label: 'Remove object', prompt: 'Remove this from the photo and fill the area naturally: ' },
  { id: 'color', label: 'Recolor variant', prompt: 'Show the same product in this color instead, keeping material, texture and lighting identical: ' },
];

// Shop Kit vibes.
export const KIT_VIBES = [
  { id: 'minimal', label: 'Minimal', words: 'minimal, lots of whitespace, refined sans-serif, muted neutral palette' },
  { id: 'boho', label: 'Boho', words: 'boho, terracotta and sage palette, organic wavy shapes, warm and earthy' },
  { id: 'playful', label: 'Playful', words: 'playful, bright friendly colors, rounded shapes, cheerful' },
  { id: 'vintage', label: 'Vintage', words: 'vintage, retro badge style, cream paper texture, classic serif lettering' },
  { id: 'luxe', label: 'Luxe', words: 'luxurious, black and gold, elegant serif, high-end boutique feel' },
  { id: 'cottage', label: 'Cottagecore', words: 'cottagecore, soft florals, pastel greens and pinks, hand-drawn feel' },
];

// Exact Etsy asset sizes produced by Shop Kit (cropped client-side).
export const KIT_ASSETS = [
  { id: 'banner', label: 'Shop banner', w: 3360, h: 840, source: 'banner' },
  { id: 'mini', label: 'Mini banner', w: 1600, h: 213, source: 'banner' },
  { id: 'receipt', label: 'Order receipt banner', w: 760, h: 100, source: 'banner' },
  { id: 'icon', label: 'Shop icon', w: 500, h: 500, source: 'icon' },
  { id: 'logo', label: 'Logo (square)', w: 1024, h: 1024, source: 'icon' },
];

export const VIDEO_TRANSITIONS = [
  { id: 'fade', label: 'Fade' },
  { id: 'slide', label: 'Slide' },
  { id: 'zoom', label: 'Ken Burns' },
];
