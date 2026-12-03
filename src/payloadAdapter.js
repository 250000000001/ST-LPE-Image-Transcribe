export const READING_INSTRUCTION = 'Read these image pages in order as this message’s text; continue without reprinting them.';
const LEGACY_READING_INSTRUCTION = 'LPE Image Transcribe: Read the following text image pages in order as this message’s text. Continue the task without reprinting the pages.';

export function payloadShape(body) {
    if (Array.isArray(body?.messages)) return 'openai';
    if (Array.isArray(body?.contents)) return 'gemini';
    return null;
}

export function messageText(message) {
    if (typeof message === 'string') return message;
    if (typeof message?.content === 'string') return message.content;
    const parts = message?.parts ?? message?.content;
    return Array.isArray(parts) ? parts.map(part => part?.text ?? '').join('\n') : '';
}

export function hasTranscription(body) {
    const messages = Array.isArray(body?.messages) ? body.messages : body?.contents;
    const candidates = [...(Array.isArray(messages) ? messages : []), body?.systemInstruction, body?.system_instruction];
    return candidates.some(message => [READING_INSTRUCTION, LEGACY_READING_INSTRUCTION]
        .some(instruction => messageText(message).includes(instruction)));
}

function partsFor(message, shape) {
    if (shape === 'gemini') return typeof message === 'string' ? [{ text: message }] : message?.parts;
    if (typeof message?.content === 'string') return [{ type: 'text', text: message.content }];
    return message?.content;
}

const protectedText = /<\/?(?:lpe_[\w-]+|vexa_[\w-]+|internal_states|discussion_record|destined_discussion)\b|<\|命定_/iu;

export function planPayload(body, scope) {
    const shape = payloadShape(body);
    if (!shape || hasTranscription(body)) return null;

    const key = shape === 'openai' ? 'messages' : 'contents';
    const messages = body[key];
    const assistant = shape === 'openai' ? 'assistant' : 'model';
    const latestUser = messages.findLastIndex(message => message?.role === 'user');
    const fullPrompt = scope === 'full-prompt';
    const slots = [];
    const camel = shape === 'gemini' && (Object.hasOwn(body, 'systemInstruction')
        || messages.some(message => Array.isArray(message?.parts) && message.parts.some(part => part?.inlineData)));

    function select(message, index, system = false) {
        if (message?.tool_calls || message?.function_call || message?.prefix) return null;
        if (!system) {
            if (fullPrompt) {
                if (!['system', 'developer', 'user', assistant].includes(message?.role)) return null;
            } else {
                if (message?.role !== 'user' && !(scope === 'conversation' && message?.role === assistant)) return null;
                if (scope === 'latest-user' && index !== latestUser) return null;
            }
            // Continuation providers may require the last assistant message as a text prefill.
            if (message?.role === assistant && index === messages.length - 1) return null;
        }

        const parts = partsFor(message, shape);
        if (!Array.isArray(parts)) return null;
        const indices = new Map();
        for (const [partIndex, part] of parts.entries()) {
            if (!part?.text?.trim?.() || protectedText.test(part.text)) continue;
            const fields = shape === 'openai' ? ['type', 'text'] : ['text'];
            if (shape === 'openai' && part.type !== 'text') continue;
            if (Object.keys(part).some(field => !fields.includes(field))) continue;
            indices.set(partIndex, slots.push(part.text) - 1);
        }
        return indices.size ? { parts, indices } : null;
    }

    // Gemini system instructions precede contents in the effective prompt.
    const systemKeys = fullPrompt && shape === 'gemini'
        ? ['systemInstruction', 'system_instruction'].filter(field => Object.hasOwn(body, field)) : [];
    const systems = systemKeys.map(field => select(body[field], -1, true));
    const selected = messages.map((message, index) => select(message, index));
    if (!slots.length) return null;

    function imagePart({ url, type }, useCamel = camel) {
        if (shape === 'openai') return { type: 'image_url', image_url: { url } };
        const data = url.slice(url.indexOf(',') + 1);
        return useCamel ? { inlineData: { mimeType: type, data } } : { inline_data: { mime_type: type, data } };
    }

    function rebuild(message, selection, useCamel, imageGroups) {
        const { parts, indices } = selection;
        const updated = parts.flatMap((part, partIndex) => {
            if (!indices.has(partIndex)) return [part];
            return [{ ...(shape === 'openai' ? { type: 'text' } : {}), text: READING_INSTRUCTION },
                ...imageGroups[indices.get(partIndex)].map(image => imagePart(image, useCamel))];
        });
        if (typeof message === 'string') return { parts: updated };
        return { ...message, [shape === 'openai' ? 'content' : 'parts']: updated };
    }

    return {
        slots,
        build(imageGroups) {
            const nextMessages = messages.map((message, index) => selected[index]
                ? rebuild(message, selected[index], camel, imageGroups) : message);
            const next = { ...body, [key]: nextMessages };
            systemKeys.forEach((field, index) => {
                if (systems[index]) next[field] = rebuild(body[field], systems[index], field === 'systemInstruction', imageGroups);
            });
            return next;
        },
    };
}
