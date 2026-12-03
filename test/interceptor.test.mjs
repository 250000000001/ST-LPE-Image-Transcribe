import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { classifyRequest, installInterceptor } from '../src/interceptor.js';
import { READING_INSTRUCTION } from '../src/payloadAdapter.js';
import { defaults, normalizeSettings } from '../src/settings.js';
import { MB } from '../src/budget.js';

const endpoint = '/api/backends/chat-completions/generate';
const image = { type: 'image/webp', url: 'data:image/webp;base64,AAAA' };
const body = { type: 'normal', stream: true, messages: [{ role: 'user', content: 'Hello 世界' }] };

function fixture(options = {}) {
    const events = new EventEmitter();
    const eventTypes = { GENERATION_STARTED: 'start', GENERATION_ENDED: 'end', GENERATION_STOPPED: 'stop' };
    const calls = [];
    const statuses = [];
    const warnings = [];
    const rawReply = 'data: {"delta":"<lpe_receipt>unchanged</lpe_receipt>"}\n\ndata: [DONE]\n\n';
    let response;
    const upstream = function (...args) {
        calls.push({ receiver: this, args });
        response = new Response(rawReply, { headers: { 'content-type': 'text/event-stream' } });
        return response;
    };
    const target = { location: new URL('https://story.invalid'), fetch: upstream };
    const dependencies = {
        target, context: { eventSource: events, eventTypes },
        getSettings: () => normalizeSettings({ ...defaults, enabled: true, ...options.settings }),
        layout: () => [{}],
        encode: options.encode ?? (async () => image),
        warn: message => warnings.push(message),
        onTelemetry: next => statuses.push(next),
    };
    const uninstall = installInterceptor(dependencies);
    const start = (type = 'normal', params = {}, dryRun = false) => events.emit('start', type, params, dryRun);
    const send = async (payload = body, headers) => {
        const init = Object.freeze({ method: 'POST', body: JSON.stringify(payload), headers });
        const reply = await target.fetch(endpoint, init);
        return { untouched: calls.at(-1).args[1] === init, init, reply, wire: JSON.parse(calls.at(-1).args[1].body) };
    };
    return { target, dependencies, upstream, calls, statuses, warnings, uninstall, start, send, events,
        rawReply, response: () => response };
}

test('Clerk, both memory extensions, quiet, utility and structured JSON calls bypass an active story turn', async t => {
    const f = fixture();
    t.after(f.uninstall);
    f.start();
    for (const [payload, headers, reason] of [
        [{ ...body, messages: [{ role: 'system', content: 'You are LPE Clerk, a precise background simulation state-tracker for a fictional RPG.' }] }, {}, 'clerk'],
        [{ ...body, messages: [{ role: 'user', content: '<current_state_json>{}</current_state_json><latest_exchange>test</latest_exchange>' }] }, {}, 'clerk'],
        [body, { 'X-Extension': 'fish-memory' }, 'memory'],
        [{ ...body, metadata: { extension: 'ST-LPE-Dynamic-Memory' } }, {}, 'memory'],
        [{ ...body, type: 'quiet', stream: false }, {}, 'auxiliary'],
        [body, { 'X-Quiet': 'true' }, 'auxiliary'],
        [body, { 'X-Background-Request': 'true' }, 'auxiliary'],
        [{ ...body, response_format: { type: 'json_schema' } }, {}, 'auxiliary'],
        [{ ...body, messages: [{ role: 'system', content: 'You are a translation assistant.' }] }, {}, 'auxiliary'],
        [{ messages: body.messages, stream: false }, {}, 'unverified'],
    ]) {
        assert.equal((await f.send(payload, headers)).untouched, true);
        assert.equal(f.statuses.at(-1).lastBypass.reason, reason);
    }
    assert.equal((await f.send()).untouched, false);
});

test('Clerk, named memory extensions, and quiet Gemini system instructions bypass full-prompt mode', async t => {
    const f = fixture();
    t.after(f.uninstall);
    f.start();
    const gemini = (field, text, type = 'normal') => ({
        type, stream: true, [field]: { parts: [{ text }] },
        contents: [{ role: 'user', parts: [{ text: 'story' }] }],
    });
    for (const [payload, reason] of [
        [gemini('systemInstruction', 'You are LPE Clerk, a precise background simulation state-tracker for a fictional RPG.'), 'clerk'],
        [gemini('system_instruction', 'ST-LPE-Dynamic-Memory assistant'), 'memory'],
        [gemini('systemInstruction', 'You are fish-memory assistant'), 'memory'],
        [gemini('system_instruction', 'ordinary system rules', 'quiet'), 'auxiliary'],
    ]) {
        assert.equal((await f.send(payload)).untouched, true);
        assert.equal(f.statuses.at(-1).lastBypass.reason, reason);
    }
});

test('quiet, impersonation, dry runs, stopped and ended turns leave the gate closed', async t => {
    const f = fixture();
    t.after(f.uninstall);
    assert.equal((await f.send()).untouched, true);
    for (const [type, params, dryRun] of [
        ['quiet'], ['impersonate'], ['normal', {}, true], ['normal', { background: true }],
    ]) {
        f.start(type, params, dryRun);
        assert.equal((await f.send()).untouched, true);
    }
    for (const name of ['end', 'stop']) {
        f.start();
        f.events.emit(name);
        assert.equal((await f.send()).untouched, true);
    }
    assert.equal(classifyRequest({ ...body, type: undefined }, { turn: { type: 'normal', signal: 'matching' }, signal: 'wrong' }), 'unverified');
});

test('fetch preserves caller input, receiver, upstream wrapper and the exact streaming response', async t => {
    const f = fixture();
    t.after(f.uninstall);
    f.start();
    const { reply, wire, untouched, init } = await f.send();
    assert.equal(untouched, false);
    assert.equal(wire.stream, true);
    assert.equal(JSON.parse(init.body).messages[0].content, 'Hello 世界');
    assert.equal(wire.messages[0].content[0].text, READING_INSTRUCTION);
    assert.equal(wire.messages[0].content[1].image_url.url, image.url);
    assert.equal(f.calls[0].receiver, f.target);
    assert.equal(reply, f.response());
    assert.equal(await reply.text(), f.rawReply);
    assert.equal(f.statuses.at(-1).lastProcessed.pageCount, 1);
    const { wire: second } = await f.send();
    assert.equal(second.messages[0].content, body.messages[0].content);
});

test('repeated story requests reuse renderer output without changing the payload or stream', async t => {
    let encodes = 0;
    const f = fixture({ encode: async () => ({ ...image, encode: ++encodes }) });
    t.after(f.uninstall);
    f.start();
    const first = await f.send();
    f.start();
    const second = await f.send();
    assert.equal(first.untouched, false);
    assert.equal(second.untouched, false);
    assert.equal(encodes, 1);
    assert.equal(f.calls[0].args[1].body, f.calls[1].args[1].body);
    assert.equal(second.wire.stream, true);
    assert.equal(second.wire.messages[0].content[0].text, READING_INSTRUCTION);
});

test('Request bodies remain readable, encoded requests bypass chained hooks, teardown restores the predecessor', async t => {
    const f = fixture();
    t.after(f.uninstall);
    const current = f.target.fetch;
    installInterceptor(f.dependencies)();
    assert.equal(f.target.fetch, current);
    f.start();
    const request = new Request(new URL(endpoint, f.target.location), { method: 'POST', body: JSON.stringify(body) });
    await f.target.fetch(request);
    assert.equal(request.bodyUsed, false);
    assert.equal(await request.text(), JSON.stringify(body));
    assert.equal(f.calls[0].args[0], request);
    const encoded = JSON.parse(f.calls[0].args[1].body);
    f.start();
    assert.equal((await f.send(encoded)).untouched, true);
    assert.equal(f.statuses.at(-1).lastBypass.reason, 'already');
    f.uninstall();
    assert.equal(f.target.fetch, f.upstream);
    assert.equal(f.events.listenerCount('start'), 0);
});

test('errors warn once, while overflow forwards original text or hard-aborts by policy', async t => {
    const faulty = fixture({ encode: () => { throw Error('encoder failure'); } });
    t.after(faulty.uninstall);
    for (let count = 0; count < 2; count++) {
        faulty.start();
        assert.equal((await faulty.send()).untouched, true);
    }
    assert.equal(faulty.warnings.length, 1);
    for (const overflowPolicy of ['warn-fallback', 'abort']) {
        const f = fixture({
            settings: { overflowPolicy, maxPayloadMb: 1, adaptiveCompression: false },
            encode: async () => ({ ...image, url: image.url + 'A'.repeat(MB) }),
        });
        t.after(f.uninstall);
        f.start();
        if (overflowPolicy === 'abort') {
            await assert.rejects(f.send(), { name: 'AbortError' });
            assert.equal(f.calls.length, 0);
        } else assert.equal((await f.send()).untouched, true);
    }
});

test('a later fetch wrapper stays installed and repeated installation adds no listeners', async t => {
    const f = fixture();
    t.after(f.uninstall);
    const first = f.target.fetch;
    const outer = function (...args) { return Reflect.apply(first, this, args); };
    f.target.fetch = outer;
    const duplicate = installInterceptor(f.dependencies);
    assert.equal(f.events.listenerCount('start'), 1);
    assert.equal(f.target.fetch, outer);
    duplicate();
    f.uninstall();
    assert.equal(f.target.fetch, outer);
    assert.equal(f.events.listenerCount('start'), 0);
    assert.equal((await f.send()).untouched, true);
});
