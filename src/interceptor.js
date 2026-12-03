import { byteLength, fitPayload } from './budget.js';
import { hasTranscription, messageText, payloadShape, planPayload } from './payloadAdapter.js';
import { createRenderer, encodePage, layoutText } from './renderer.js';

const HOOK = Symbol.for('st-lpe-image-transcribe.fetch');
const storyTypes = new Set(['normal', 'continue', 'regenerate', 'swipe']);
const endpoint = '/api/backends/chat-completions/generate';
const aux = /(?:quiet|impersonate|dry.?run|background|auxiliary|worker|summari[sz]|summary|translat|embed|vector|objective|tracker|generate.?raw)/i;
const memory = /(?:fish[-_ ]?memory|(?:st[-_ ])?lpe[-_ ]dynamic[-_ ]memory)/i;
const clerk = /\bYou are LPE Clerk, a precise background simulation state-tracker\b/i;

function tagged(object, pattern) {
    return object && typeof object === 'object' && Object.entries(object).some(([key, value]) => (
        (value === true && pattern.test(key)) || (typeof value === 'string' && pattern.test(value))
    ));
}

export function classifyRequest(body, { headers, turn, signal } = {}) {
    const shape = payloadShape(body);
    if (!shape) return 'unsupported';
    const messages = shape === 'openai' ? body.messages : body.contents;
    const metadata = [body, body.metadata, body.meta, body.extra];
    const headerTags = [];
    for (const [key, value] of new Headers(headers)) {
        if (key.startsWith('x-') && /quiet|aux|background|dry.?run|summar|extension|source|origin|generat|worker|memory|clerk/i.test(key)
            && !['false', '0', 'off'].includes(value.toLowerCase())) headerTags.push({ [key]: value }, { [key]: true });
    }
    const sources = [...metadata.map(source => source && Object.fromEntries(Object.entries(source).filter(([key]) => (
        /^(?:type|generation_?type|source|origin|extension(?:_?id)?|caller|purpose|task|(?:is_?)?(?:quiet|background|auxiliary|dry_?run|worker|impersonate))$/i.test(key)
    )))), ...headerTags];
    const prompt = [...messages.map(messageText), messageText(body.systemInstruction), messageText(body.system_instruction)]
        .filter(Boolean);
    if (clerk.test(messageText(body.systemInstruction ?? body.system_instruction))
        || prompt.some(text => clerk.test(text) || (text.includes('<current_state_json>') && text.includes('<latest_exchange>')))
        || sources.some(source => tagged(source, /lpe[-_ ]clerk/i))) return 'clerk';
    if (sources.some(source => tagged(source, memory)) || prompt.some(text => {
        const opening = text.trimStart().split('\n', 1)[0];
        return /^(?:\[|<|you are (?:the |a )?)?\s*(?:st[-_ ])?(?:fish[-_ ]?memory|lpe[-_ ]dynamic[-_ ]memory)(?:\s*(?:[:\]>]|$)|\s+(?:assistant|worker|extension)\b)/i.test(opening)
            && !opening.startsWith('<lpe_dynamic_memory>');
    })) return 'memory';
    if (sources.some(source => tagged(source, aux))) return 'auxiliary';
    const responseType = body.response_format?.type ?? body.generationConfig?.responseMimeType
        ?? body.generation_config?.response_mime_type;
    const taskPrompt = /^(?:ignore previous instructions\.\s*)?(?:(?:you are|act as) (?:an? |the )?(?:\w+ )?(?:summari[sz]|translat|embedding|vector|objective |tracker |memory )|(?:please )?(?:summari[sz]e|translate)\b|(?:output|return|respond with)\s+(?:only\s+)?(?:a\s+)?(?:valid\s+)?JSON\b)/i;
    if (body.json_schema || body.jsonSchema || body.generationConfig?.responseSchema || body.generationConfig?.responseJsonSchema
        || body.generation_config?.response_schema || body.generation_config?.response_json_schema
        || /(?:^json|\/json$)/i.test(responseType ?? '')
        || prompt.some(text => taskPrompt.test(text.trimStart()))) return 'auxiliary';
    if (hasTranscription(body)) return 'already';
    if (!turn || turn.consumed) return 'inactive';

    // ST's main sender sets type. The custom request service often does not.
    // An explicit lifecycle signal can provide provenance for older/native bodies.
    const type = body.type ?? body.generation_type ?? body.generationType;
    if (type != null && type !== turn.type) return 'unverified';
    if (turn.signal && signal !== turn.signal) return 'unverified';
    if (type == null && !turn.signal) return 'unverified';
    return null;
}

export function installInterceptor({
    target = window, context, getContext = () => context, getSettings, onTelemetry = () => {},
    layout = layoutText, encode = encodePage, warn = console.warn,
}) {
    const previous = target.fetch;
    if (target[HOOK]?.active || previous[HOOK]?.active) return () => {};
    const renderer = createRenderer({ layout, encode });

    const source = context?.eventSource;
    const events = context?.eventTypes;
    const listeners = [];
    let turn = null;
    let warned = false;
    let requestNumber = 0;
    let lastProcessed = null;
    let lastBypass = null;
    let lastAttempt = null;

    function listen(key, callback) {
        if (!events?.[key] || !source?.on) return;
        source.on(events[key], callback);
        listeners.push([events[key], callback]);
    }

    listen('GENERATION_STARTED', (type, params = {}, dryRun) => {
        turn = !dryRun && !params.dryRun && !params.quiet_prompt && !params.quietToLoud
            && !params.quietImage && !params.background && !params.auxiliary && storyTypes.has(type)
            ? { type, signal: params.signal, previousProcessor: getContext()?.streamingProcessor, expires: Date.now() + 300_000 }
            : null;
    });
    for (const key of ['GENERATION_ENDED', 'GENERATION_STOPPED', 'CHAT_CHANGED']) listen(key, () => { turn = null; });

    function report(id, entry) {
        if (!marker.active) return;
        if (entry.status === 'processed') {
            if (!lastProcessed || id >= lastProcessed.id) lastProcessed = { ...entry, id };
        } else if (!lastBypass || id >= lastBypass.id) {
            lastBypass = { ...entry, id };
        }
        if (!lastAttempt || id >= lastAttempt.id) lastAttempt = { ...entry, id };
        try { onTelemetry({ lastProcessed, lastBypass, lastAttempt }); } catch { /* UI diagnostics are optional */ }
    }

    async function hooked(...args) {
        const forward = () => Reflect.apply(previous, this, args);
        if (!marker.active) return forward();

        const [input, init] = args;
        const request = input instanceof Request ? input : null;
        let url;
        try { url = new URL(request?.url ?? input, target.location.href); } catch { return forward(); }
        if (url.origin !== target.location.origin || url.pathname !== endpoint
            || String(init?.method ?? request?.method ?? 'GET').toUpperCase() !== 'POST') return forward();

        const id = ++requestNumber;
        const settings = getSettings();
        let updated;
        let abort = false;
        let ticket = null;
        try {
            const candidate = turn;
            const headers = init?.headers ?? request?.headers;
            const signal = init && 'signal' in init ? init.signal : request?.signal;
            const requestHeaders = new Headers(headers);
            let reason = settings.enabled ? null : 'disabled';
            if (!reason && (requestHeaders.has('content-encoding') || signal?.aborted)) reason = 'unsupported';
            if (!reason) {
                const original = init?.body ?? (request && await request.clone().text());
                if (typeof original !== 'string') reason = 'unsupported';
                if (!reason) {
                    const body = JSON.parse(original);
                    const current = candidate === turn && candidate?.expires >= Date.now() ? candidate : null;
                    const processor = current && body.stream === true ? getContext()?.streamingProcessor : null;
                    const streamingSignal = processor && processor !== current.previousProcessor
                        && processor.type === current.type && !processor.isFinished && !processor.isStopped
                        ? processor.abortController?.signal : null;
                    const provenance = streamingSignal ? { ...current, signal: streamingSignal } : current;
                    reason = classifyRequest(body, { turn: provenance, headers, signal });
                    if (!reason) {
                        ticket = current;
                        ticket.consumed = true;
                        const plan = planPayload(body, settings.scope);
                        if (plan) {
                            const layouts = plan.slots.map(text => renderer.layout(text, settings));
                            const result = await fitPayload({
                                settings, pages: layouts.flat(), originalBytes: byteLength(original),
                                encode(page, step, options) {
                                    signal?.throwIfAborted();
                                    return renderer.encode(page, step, options);
                                },
                                buildPayload(images) {
                                    let offset = 0;
                                    return plan.build(layouts.map(group => {
                                        const start = offset;
                                        offset += group.length;
                                        return images.slice(start, offset);
                                    }));
                                },
                            });
                            if (!marker.active || turn !== ticket || signal?.aborted || !getSettings().enabled) {
                                reason = 'cancelled';
                            } else if (result.status === 'processed') {
                                // Keep the original Request and all fetch options. Override only its body.
                                updated = [input, { ...init, body: result.body }, ...args.slice(2)];
                                const { body: _body, images: _images, ...metrics } = result;
                                report(id, metrics);
                            } else {
                                abort = result.status === 'abort';
                                report(id, { ...result, reason: result.status });
                            }
                        } else {
                            reason = 'nothing';
                        }
                    }
                }
            }
            if (reason) report(id, { status: 'skipped', reason });
        } catch {
            const cancelled = !marker.active || (ticket && turn !== ticket) || init?.signal?.aborted || request?.signal.aborted;
            if (!cancelled && !warned) {
                warned = true;
                warn('[LPE-IT] Request preparation failed. Sending the original request.');
            }
            report(id, { status: 'skipped', reason: cancelled ? 'cancelled' : 'error' });
        }
        if (abort) throw new DOMException('LPE Image Transcribe payload cap exceeded', 'AbortError');
        return updated ? Reflect.apply(previous, this, updated) : forward();
    }

    const marker = { active: true };
    Object.defineProperty(hooked, HOOK, { value: marker });
    Object.defineProperty(target, HOOK, { value: marker, configurable: true });
    target.fetch = hooked;

    return () => {
        if (!marker.active) return;
        marker.active = false;
        turn = null;
        if (target.fetch === hooked) target.fetch = previous;
        if (target[HOOK] === marker) delete target[HOOK];
        for (const [event, callback] of listeners) {
            (source.removeListener ?? source.off)?.call(source, event, callback);
        }
    };
}
