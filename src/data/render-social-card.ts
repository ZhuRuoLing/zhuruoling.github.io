import {resolve} from 'node:path';
import sharp from 'sharp';
import {siteName} from './profile';
import {socialCardHeight, socialCardWidth} from './social-card';

interface Card {
    title: string;
    description?: string;
    date?: string;
}

const left = 88;
const textWidth = socialCardWidth - left * 2;
const fontfile = resolve('src/assets/fonts/NotoSansSC.ttf');
const segmenter = new Intl.Segmenter('zh', {granularity: 'grapheme'});
const background = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${socialCardWidth}" height="${socialCardHeight}">
  <defs><linearGradient id="bg" x2="1" y2="1" gradientUnits="objectBoundingBox">
    <stop stop-color="#101014"/><stop offset="1" stop-color="#1d2333"/>
  </linearGradient></defs>
  <path fill="url(#bg)" d="M0 0h1200v630H0z"/>
  <path fill="#9fc7f6" d="M0 0h12v630H0z"/>
  <path stroke="#374154" d="M88 514h1024"/>
</svg>`);

function escapeMarkup(value: string) {
    return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

async function textLayer(value: string, size: number, color: string, height: number, weight = 'Regular') {
    const text = value.trim().replace(/\s+/gu, ' ');
    const render = (value: string) => sharp({text: {
        text: `<span foreground="${color}">${escapeMarkup(value)}</span>`,
        font: `Noto Sans SC ${weight} ${size}`,
        fontfile,
        dpi: 72,
        width: textWidth,
        rgba: true,
    }}).png().toBuffer({resolveWithObject: true});

    const full = await render(text);
    if (full.info.height <= height) return full.data;

    const characters = Array.from(segmenter.segment(text), ({segment}) => segment);
    let low = 0;
    let high = characters.length - 1;
    let best = (await render('…')).data;
    while (low <= high) {
        const middle = Math.floor((low + high) / 2);
        const candidate = await render(`${characters.slice(0, middle).join('').trimEnd()}…`);
        if (candidate.info.height <= height) {
            best = candidate.data;
            low = middle + 1;
        } else {
            high = middle - 1;
        }
    }
    return best;
}

export async function renderSocialCard({title, description, date}: Card) {
    const [icon, brand, heading, summary, footer] = await Promise.all([
        sharp(resolve('public/icon.png')).resize(64, 64).png().toBuffer(),
        textLayer(siteName, 32, '#dce8f8', 48, 'Bold'),
        textLayer(title.trim() || siteName, 62, '#f5f8ff', 175, 'Bold'),
        description?.trim() ? textLayer(description, 31, '#bdc9da', 92) : undefined,
        textLayer(date || new URL('https://zhuruoling.github.io').hostname, 26, '#9fc7f6', 42),
    ]);

    return sharp(background).composite([
        {input: icon, left, top: 68},
        {input: brand, left: left + 86, top: 82},
        {input: heading, left, top: 194},
        ...(summary ? [{input: summary, left, top: 391}] : []),
        {input: footer, left, top: 544},
    ]).png().toBuffer();
}
