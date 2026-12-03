import test from 'node:test';
import assert from 'node:assert/strict';
import { createSettings, defaults, normalizeSettings, SETTINGS_KEY } from '../src/settings.js';
import { dictionary, resolveLocale, t } from '../src/i18n.js';
import { createRenderer, wrapText, paginate } from '../src/renderer.js';
import { byteLength, compressionSteps, fitPayload, MB } from '../src/budget.js';
import { hasTranscription, planPayload, READING_INSTRUCTION } from '../src/payloadAdapter.js';

const image = { url: 'data:image/webp;base64,AAAA', type: 'image/webp' };
test('settings clamp invalid values and migrate older field names', () => {
    assert.deepEqual(normalizeSettings(), defaults);
    const old = normalizeSettings({
        imageQuality: 75, format: 'jpg', maxPayloadMB: '92', fontSize: 8, lineHeight: '2.4', pageWidth: 2300,
        popup: { x: -40, y: '200', open: true }, enabled: 'false', language: 'unknown',
    });
    assert.deepEqual([old.version, old.quality, old.format, old.maxPayloadMb, old.fontSize, old.lineHeight, old.pageWidth],
        [1, 0.75, 'jpeg', 64, 16, 2, 1600]);
    assert.deepEqual(old.floating, { x: 0, y: 200, open: true, collapsed: false });
    assert.equal(old.enabled, false);
    assert.equal(old.language, 'auto');
});

test('settings persist in SillyTavern or local storage and merge launcher updates', () => {
    let saved = JSON.stringify({ language: 'zh', popup: { x: 123 } });
    const storage = { getItem: () => saved, setItem: (_key, value) => { saved = value; } };
    const local = createSettings({ storage });
    local.update({ floating: { open: true } });
    assert.deepEqual(createSettings({ storage }).get().floating, { x: 123, y: null, open: true, collapsed: false });
    let saves = 0;
    const context = { extensionSettings: {}, saveSettingsDebounced: () => { saves++; } };
    const st = createSettings({ getContext: () => context, storage });
    st.update({ language: 'en' });
    assert.equal(context.extensionSettings[SETTINGS_KEY].language, 'en');
    assert.equal(saves, 1);
});

test('English and Chinese dictionaries have full key and placeholder parity', () => {
    assert.deepEqual(Object.keys(dictionary.en), Object.keys(dictionary.zh));
    for (const [key, en] of Object.entries(dictionary.en)) {
        const zh = dictionary.zh[key];
        assert.ok(en && zh, key);
        const placeholders = value => [...value.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();
        assert.deepEqual(placeholders(en), placeholders(zh), key);
        const params = Object.fromEntries(placeholders(en).map(field => [field, '<value>']));
        for (const locale of ['en', 'zh']) assert.doesNotMatch(t(key, params, locale), /\{\w+\}/, key);
    }
    assert.equal(t('pageAlt', { page: 3 }, 'zh'), '示例第 3 页');
    assert.equal(resolveLocale('auto', 'en', 'zh-CN'), 'en');
    assert.equal(resolveLocale('auto', undefined, 'zh-SG'), 'zh');
    assert.equal(resolveLocale('en', 'zh-CN', 'zh-CN'), 'en');
    assert.equal(resolveLocale('auto', undefined, 'de-DE'), 'en');
});

test('line layout wraps CJK punctuation, Latin words and grapheme clusters, then paginates', () => {
    const width = text => Array.from(text).length;
    assert.deepEqual(wrapText('山河湖。\nHello world\n\n天', 6, width), ['山河湖。', 'Hello ', 'world', '', '天']);
    assert.deepEqual(wrapText('山河湖。', 3, width), ['山河', '湖。']);
    const graphemeWidth = text => [...new Intl.Segmenter().segment(text)].length;
    assert.deepEqual(wrapText('A👩‍🚀B', 2, graphemeWidth), ['A👩‍🚀', 'B']);
    assert.deepEqual(paginate(['one', 'two', 'three'], 2), [['one', 'two'], ['three']]);
});

test('renderer LRU reuses identical content and keys text, typography, format, quality, and grayscale', async () => {
    let calls = 0;
    const renderer = createRenderer({
        maxEntries: 16,
        async encode(_page, step) {
            calls++;
            return { ...image, type: `image/${step.format}`, calls };
        },
    });
    const page = { lines: ['same text'], width: 960, height: 200, padding: 32, font: '25px sans-serif', lineHeight: 38 };
    const step = { format: 'webp', quality: 0.75 };
    const first = await renderer.encode(page, step, defaults);
    assert.strictEqual(await renderer.encode(page, step, defaults), first);
    assert.equal(calls, 1);
    for (const [nextPage, nextStep, settings] of [
        [{ ...page, lines: ['different text'] }, step, defaults],
        [page, step, { ...defaults, fontSize: 26 }],
        [page, { ...step, format: 'jpeg' }, defaults],
        [page, { ...step, quality: 0.65 }, defaults],
        [page, step, { ...defaults, grayscale: true }],
    ]) await renderer.encode(nextPage, nextStep, settings);
    assert.equal(calls, 6);
    assert.strictEqual(await renderer.encode(page, step, defaults), first);
    assert.equal(renderer.cacheStats.hits, 2);

    let evictions = 0;
    const lru = createRenderer({ maxEntries: 2, encode: async () => ({ ...image, call: ++evictions }) });
    const pages = ['A', 'B', 'C'].map(text => ({ ...page, lines: [text] }));
    await lru.encode(pages[0], step, defaults);
    await lru.encode(pages[1], step, defaults);
    await lru.encode(pages[0], step, defaults); // Refresh A; B becomes least recently used.
    await lru.encode(pages[2], step, defaults);
    await lru.encode(pages[1], step, defaults);
    assert.equal(evictions, 4);
    assert.equal(lru.cacheStats.size, 2);
});

test('cached adaptive attempts stay distinct, are reused, and still enforce the MB cap', async () => {
    let calls = 0;
    const renderer = createRenderer({
        async encode(_page, step) {
            calls++;
            const type = `image/${step.format}`;
            return { type, url: `data:${type};base64,${'A'.repeat(step.quality > 0.55 ? MB : 100)}` };
        },
    });
    const options = {
        settings: { ...defaults, maxPayloadMb: 1 }, pages: [{ lines: ['cached page'] }],
        encode: renderer.encode, buildPayload: images => ({ images: images.map(item => item.url) }),
    };
    const first = await fitPayload(options);
    assert.equal(first.status, 'processed');
    assert.equal(first.step, 3);
    assert.ok(first.bytes <= MB);
    assert.equal(calls, 3);
    const second = await fitPayload(options);
    assert.equal(second.body, first.body);
    assert.equal(calls, 3);
    assert.equal(renderer.cacheStats.hits, 3);
});

test('adaptive compression steps down and counts exact UTF-8 request bytes and existing media', async () => {
    const settings = { ...defaults, maxPayloadMb: 1 };
    const attempts = [];
    const result = await fitPayload({
        settings, pages: [1], originalBytes: 80,
        async encode(_page, step) {
            attempts.push(step.quality);
            return { ...image, url: image.url + 'A'.repeat(step.quality > 0.55 ? MB : 100) };
        },
        buildPayload: images => ({ existing: '静'.repeat(20), images: images.map(item => item.url) }),
    });
    assert.deepEqual(attempts, [0.75, 0.65, 0.55]);
    assert.equal(result.status, 'processed');
    assert.equal(result.step, 3);
    assert.equal(result.bytes, byteLength(result.body));
    assert.equal(result.savings, 80 - result.bytes);
    assert.deepEqual(compressionSteps({ ...settings, format: 'png' }).slice(0, 2), [
        { format: 'png', quality: null }, { format: 'webp', quality: 0.75 },
    ]);
});

test('both overflow policies enforce the cap on the complete request', async () => {
    for (const [overflowPolicy, status] of [['warn-fallback', 'overflow'], ['abort', 'abort']]) {
        const result = await fitPayload({
            settings: { ...defaults, maxPayloadMb: 1, overflowPolicy, adaptiveCompression: false },
            pages: [1, 2], encode: async () => image,
            buildPayload: images => ({ context: '旧'.repeat(MB / 3 + 1), images }),
        });
        assert.equal(result.status, status);
        assert.ok(result.bytes > MB);
        assert.equal(result.body, undefined);
    }
});

test('OpenAI parts preserve media order, system text, tools, and assistant prefill without mutating inputs', () => {
    const existing = { type: 'image_url', image_url: { url: 'data:image/png;base64,ZZZZ' } };
    const body = {
        stream: true, type: 'continue',
        messages: [
            { role: 'system', content: 'instructions' },
            { role: 'assistant', content: 'previous reply' },
            { role: 'user', content: [{ type: 'text', text: 'latest' }, existing] },
            { role: 'tool', content: 'tool output' },
            { role: 'assistant', content: 'prefill' },
        ],
    };
    const before = structuredClone(body);
    const plan = planPayload(body, 'conversation');
    assert.deepEqual(plan.slots, ['previous reply', 'latest']);
    const output = plan.build([[image], [image]]);
    assert.deepEqual(body, before);
    assert.equal(output.stream, true);
    assert.equal(output.messages[2].content[1].image_url.url, image.url);
    assert.strictEqual(output.messages[2].content[2], existing);
    for (const i of [0, 3, 4]) assert.strictEqual(output.messages[i], body.messages[i]);
    assert.equal(hasTranscription(output), true);
    assert.equal(planPayload(output, 'conversation'), null);
    assert.deepEqual(planPayload(body, 'latest-user').slots, ['latest']);
});

test('full-prompt OpenAI transcription includes system and history while preserving media, tools, stream, and prefill', () => {
    const existing = { type: 'image_url', image_url: { url: 'data:image/png;base64,ZZZZ' } };
    const toolCall = { role: 'assistant', content: 'calling', tool_calls: [{ id: 'call-1' }] };
    const toolResult = { role: 'tool', content: 'tool output' };
    const prefill = { role: 'assistant', content: 'prefill' };
    const body = {
        stream: true, tools: [{ type: 'function', function: { name: 'lookup' } }],
        messages: [
            { role: 'system', content: 'system rules' },
            { role: 'user', content: 'first question' },
            { role: 'assistant', content: 'previous reply' },
            toolResult, toolCall,
            { role: 'user', content: [{ type: 'text', text: 'latest' }, existing] },
            prefill,
        ],
    };
    const before = structuredClone(body);
    const plan = planPayload(body, 'full-prompt');
    assert.deepEqual(plan.slots, ['system rules', 'first question', 'previous reply', 'latest']);
    const output = plan.build(plan.slots.map(() => [image]));
    assert.deepEqual(body, before);
    assert.strictEqual(output.tools, body.tools);
    assert.equal(output.stream, true);
    for (const index of [0, 1, 2]) {
        assert.equal(output.messages[index].content[0].text, READING_INSTRUCTION);
        assert.deepEqual(output.messages[index].content[1], { type: 'image_url', image_url: { url: image.url } });
    }
    assert.strictEqual(output.messages[3], toolResult);
    assert.strictEqual(output.messages[4], toolCall);
    assert.deepEqual(output.messages[5].content[1], { type: 'image_url', image_url: { url: image.url } });
    assert.strictEqual(output.messages[5].content[2], existing);
    assert.strictEqual(output.messages[6], prefill);
    assert.deepEqual(planPayload({ messages: [{ role: 'developer', content: 'developer rules' }] }, 'full-prompt').slots,
        ['developer rules']);
});

test('Gemini native parts preserve existing inline data and support snake and camel case', () => {
    const body = {
        contents: [{ role: 'user', parts: [{ text: 'latest' }, { inline_data: { mime_type: 'image/png', data: 'BBBB' } }] }],
        system_instruction: { parts: [{ text: 'system' }] },
    };
    const plan = planPayload(body, 'user');
    const result = plan.build([[image]]);
    assert.deepEqual(result.contents[0].parts[1], { inline_data: { mime_type: 'image/webp', data: 'AAAA' } });
    assert.strictEqual(result.contents[0].parts[2], body.contents[0].parts[1]);
    assert.strictEqual(result.system_instruction, body.system_instruction);
    const camel = { contents: [{ role: 'user', parts: [{ text: 'latest' }] }], systemInstruction: body.system_instruction };
    assert.deepEqual(planPayload(camel, 'user').build([[image]]).contents[0].parts[1],
        { inlineData: { mimeType: 'image/webp', data: 'AAAA' } });
});

test('full-prompt Gemini transcription converts camel and snake system instructions with matching inline data', () => {
    for (const [field, inlineKey, mimeKey] of [
        ['systemInstruction', 'inlineData', 'mimeType'],
        ['system_instruction', 'inline_data', 'mime_type'],
    ]) {
        const existing = { [inlineKey]: { [mimeKey]: 'image/png', data: 'BBBB' } };
        const body = {
            stream: true, tools: [{ functionDeclarations: [] }],
            [field]: { parts: [{ text: 'system rules' }] },
            contents: [{ role: 'user', parts: [{ text: 'latest' }, existing] }],
        };
        const before = structuredClone(body);
        const plan = planPayload(body, 'full-prompt');
        assert.deepEqual(plan.slots, ['system rules', 'latest']);
        const output = plan.build([[image], [image]]);
        assert.deepEqual(body, before);
        assert.strictEqual(output.tools, body.tools);
        assert.equal(output.stream, true);
        assert.equal(output[field].parts[0].text, READING_INSTRUCTION);
        assert.deepEqual(output[field].parts[1], { [inlineKey]: { [mimeKey]: 'image/webp', data: 'AAAA' } });
        assert.equal(output.contents[0].parts[0].text, READING_INSTRUCTION);
        assert.deepEqual(output.contents[0].parts[1], { [inlineKey]: { [mimeKey]: 'image/webp', data: 'AAAA' } });
        assert.strictEqual(output.contents[0].parts[2], body.contents[0].parts[1]);
        assert.equal(hasTranscription(output), true);
        assert.equal(planPayload(output, 'full-prompt'), null);
    }
});
