export const READING_INSTRUCTION = 'LPE Image Transcribe: Read the following text image pages in order as this message’s text. Continue the task without reprinting the pages.';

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
    return Array.isArray(messages) && messages.some(message => messageText(message).includes(READING_INSTRUCTION));
}

function partsFor(message, shape) {
    if (shape === 'gemini') return message?.parts;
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
    const slots = [];
    const camel = shape === 'gemini' && (Object.hasOwn(body, 'systemInstruction')
        || messages.some(message => Array.isArray(message?.parts) && message.parts.some(part => part?.inlineData)));
    const selected = messages.map((message, index) => {
        if (message?.tool_calls || message?.function_call || message?.prefix) return null;
        if (message?.role !== 'user' && !(scope === 'conversation' && message?.role === assistant)) return null;
        if (scope === 'latest-user' && index !== latestUser) return null;
        // Continuation providers may require the last assistant message as a text prefill.
        if (message.role === assistant && index === messages.length - 1) return null;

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
    });
    if (!slots.length) return null;

    function imagePart({ url, type }) {
        if (shape === 'openai') return { type: 'image_url', image_url: { url } };
        const data = url.slice(url.indexOf(',') + 1);
        return camel ? { inlineData: { mimeType: type, data } } : { inline_data: { mime_type: type, data } };
    }

    return {
        slots,
        build(imageGroups) {
            const next = messages.map((message, index) => {
                if (!selected[index]) return message;
                const { parts, indices } = selected[index];
                const updated = parts.flatMap((part, partIndex) => {
                    if (!indices.has(partIndex)) return [part];
                    return [{ ...(shape === 'openai' ? { type: 'text' } : {}), text: READING_INSTRUCTION },
                        ...imageGroups[indices.get(partIndex)].map(imagePart)];
                });
                return { ...message, [shape === 'openai' ? 'content' : 'parts']: updated };
            });
            return { ...body, [key]: next };
        },
    };
}
