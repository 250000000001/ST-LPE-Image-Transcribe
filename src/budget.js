export const MB = 1024 ** 2;
const utf8 = new TextEncoder();
export const byteLength = text => utf8.encode(text).byteLength;

export function compressionSteps({ format, quality, adaptiveCompression }) {
    const steps = [{ format, quality: format === 'png' ? null : quality }];
    if (!adaptiveCompression) return steps;
    const target = format === 'png' ? 'webp' : format;
    if (format === 'png') steps.push({ format: target, quality });
    for (let next = Math.round((quality - 0.1) * 100) / 100; next > 0.35; next = Math.round((next - 0.1) * 100) / 100) {
        steps.push({ format: target, quality: next });
    }
    if (quality > 0.35) steps.push({ format: target, quality: 0.35 });
    if (format === 'png') steps.push({ format: 'jpeg', quality: 0.35 });
    return steps;
}

// buildPayload inserts encoded images into the complete JSON. An empty URL
// lets us count exact JSON overhead once before encoding, including base64 envelopes.
export async function fitPayload({ settings, pages, encode, buildPayload, originalBytes = null }) {
    const cap = Math.floor(settings.maxPayloadMb * MB);
    const steps = compressionSteps(settings);
    const placeholder = { url: 'data:image/webp;base64,', type: 'image/webp' };
    const overhead = byteLength(JSON.stringify(buildPayload(pages.map(() => placeholder))));
    let bytes = overhead;
    for (const [index, step] of steps.entries()) {
        let estimate = overhead;
        const images = [];
        for (const page of pages) {
            const image = await encode(page, step, settings);
            // Image data URLs are ASCII. Subtracting the placeholder length also
            // accounts for MIME differences in both supported request shapes.
            estimate += image.url.length - placeholder.url.length;
            if (estimate > cap) break;
            images.push(image);
        }
        bytes = estimate;
        if (images.length < pages.length) continue;
        const body = JSON.stringify(buildPayload(images));
        bytes = byteLength(body);
        if (bytes <= cap) {
            return { status: 'processed', body, images, bytes, pageCount: pages.length,
                format: step.format, quality: step.quality, step: index + 1,
                savings: originalBytes === null ? null : originalBytes - bytes };
        }
    }
    return { status: settings.overflowPolicy === 'abort' ? 'abort' : 'overflow', bytes, pageCount: pages.length };
}
