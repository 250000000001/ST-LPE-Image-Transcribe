const segmenter = globalThis.Intl?.Segmenter && new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const tokens = /[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{P}\p{S}]+|[^\S\n]+|[\s\S]/gu;
const closing = /^[、。，！？：；…）】》」』〉〕％!?.,;:%)\]]/u;
const opening = /[（【《「『〈〔(\[]$/u;

function graphemes(text) {
    return segmenter ? Array.from(segmenter.segment(text), item => item.segment) : Array.from(text);
}

export function wrapText(text, width, measure) {
    const lines = [];
    for (const paragraph of text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')) {
        let line = '';
        function append(unit) {
            if (line && measure(line + unit) > width) {
                const last = graphemes(line).at(-1) ?? '';
                // Keep CJK punctuation with its adjacent glyph when the pair fits.
                if (last.trim() && (closing.test(unit) || opening.test(last)) && measure(last + unit) <= width) {
                    const prefix = line.slice(0, -last.length);
                    if (prefix) lines.push(prefix);
                    line = last + unit;
                    return;
                }
                lines.push(line);
                line = '';
            }
            line += unit;
        }

        // Match whole words on the source string, then absorb any combining or ZWJ
        // sequence that crosses a token boundary before measuring it on canvas.
        const units = graphemes(paragraph);
        let offset = 0;
        let unitIndex = 0;
        for (const token of paragraph.matchAll(tokens)) {
            const end = token.index + token[0].length;
            let chunk = '';
            while (offset < end && unitIndex < units.length) {
                const glyph = units[unitIndex++];
                chunk += glyph;
                offset += glyph.length;
            }
            if (!chunk) continue;
            if (measure(chunk) <= width) append(chunk);
            else for (const glyph of graphemes(chunk)) append(glyph);
        }
        lines.push(line);
    }
    return lines;
}

export function paginate(lines, linesPerPage) {
    if (!Number.isInteger(linesPerPage) || linesPerPage < 1) throw new RangeError('Invalid page height');
    const pages = [];
    for (let start = 0; start < lines.length; start += linesPerPage) {
        pages.push(lines.slice(start, start + linesPerPage));
    }
    return pages;
}

function makeCanvas(width, height) {
    if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(width, height);
    return Object.assign(document.createElement('canvas'), { width, height });
}

export function layoutText(text, settings, canvasFactory = makeCanvas) {
    const width = settings.pageWidth;
    const padding = Math.ceil(settings.fontSize * 1.25);
    const lineHeight = Math.ceil(settings.fontSize * settings.lineHeight);
    const font = `${settings.fontSize}px "Segoe UI", "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif`;
    const context = canvasFactory(1, 1).getContext('2d');
    context.font = font;
    const lines = wrapText(text, width - 2 * padding, line => context.measureText(line).width);
    const pages = paginate(lines, Math.floor((1200 - 2 * padding) / lineHeight));
    return pages.map(page => ({
        lines: page, width, height: 2 * padding + lineHeight * page.length, padding, font, lineHeight,
    }));
}

export async function encodePage(page, { format, quality }, { grayscale }, canvasFactory = makeCanvas) {
    const canvas = canvasFactory(page.width, page.height);
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = grayscale ? '#fff' : '#fffaf1';
    ctx.fillRect(0, 0, page.width, page.height);
    ctx.fillStyle = grayscale ? '#000' : '#1d192b';
    ctx.font = page.font;
    ctx.textBaseline = 'middle';
    page.lines.forEach((line, index) => {
        ctx.fillText(line, page.padding, page.padding + (index + 0.5) * page.lineHeight);
    });

    const type = `image/${format}`;
    const blob = typeof canvas.convertToBlob === 'function'
        ? await canvas.convertToBlob({ type, quality })
        : await new Promise(resolve => canvas.toBlob(resolve, type, quality));
    if (!blob || blob.type !== type) throw new Error('Canvas encoder unavailable for selected format');

    const reader = new FileReader();
    const url = await new Promise((resolve, reject) => {
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Image encoding failed'));
        reader.readAsDataURL(blob);
    });
    return { url, type, width: page.width, height: page.height };
}

export function contentHash(text) {
    let hash = 0x811c9dc5;
    for (let index = 0; index < text.length; index++) {
        hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
    }
    return `${(hash >>> 0).toString(16).padStart(8, '0')}:${text.length.toString(36)}`;
}

function cacheSource(page, step, settings) {
    const text = typeof page?.text === 'string' ? page.text
        : Array.isArray(page?.lines) ? page.lines.join('\n') : JSON.stringify(page) ?? '';
    const typography = {
        fontSize: settings.fontSize, lineHeight: settings.lineHeight, pageWidth: settings.pageWidth,
        width: page?.width, height: page?.height, padding: page?.padding,
        font: page?.font, renderedLineHeight: page?.lineHeight,
    };
    return JSON.stringify([text, typography, step.format, step.quality ?? null, Boolean(settings.grayscale)]);
}

// Cache encoded pages, not layouts: each adaptive format/quality attempt stays distinct.
export function createRenderer({ layout = layoutText, encode = encodePage, maxEntries = 64 } = {}) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1) throw new RangeError('Invalid renderer cache size');
    const cache = new Map();
    let hits = 0;
    let misses = 0;

    async function cachedEncode(page, step, settings) {
        const source = cacheSource(page, step, settings);
        const hash = contentHash(source);
        const cached = cache.get(hash);
        if (cached?.source === source) {
            hits++;
            cache.delete(hash);
            cache.set(hash, cached);
            return cached.value;
        }

        misses++;
        const value = Promise.resolve().then(() => encode(page, step, settings));
        cache.set(hash, { source, value });
        while (cache.size > maxEntries) cache.delete(cache.keys().next().value);
        try {
            return await value;
        } catch (error) {
            if (cache.get(hash)?.value === value) cache.delete(hash);
            throw error;
        }
    }

    return {
        layout,
        encode: cachedEncode,
        clearCache() { cache.clear(); hits = 0; misses = 0; },
        get cacheStats() { return { hits, misses, size: cache.size, maxEntries }; },
    };
}
