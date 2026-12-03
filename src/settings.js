export const SETTINGS_KEY = 'lpe_image_transcribe';

export const limits = Object.freeze({
    quality: [0.35, 1, 0.05],
    maxPayloadMb: [1, 64, 1],
    fontSize: [16, 42, 1],
    lineHeight: [1.15, 2, 0.05],
    pageWidth: [480, 1600, 40],
});

export const defaults = Object.freeze({
    version: 1,
    language: 'auto',
    enabled: false,
    scope: 'full-prompt',
    format: 'webp',
    quality: 0.75,
    adaptiveCompression: true,
    grayscale: false,
    maxPayloadMb: 28,
    overflowPolicy: 'warn-fallback',
    fontSize: 25,
    lineHeight: 1.5,
    pageWidth: 960,
    floating: Object.freeze({ x: null, y: null, open: false, collapsed: false }),
});

function number(value, fallback, min, max) {
    if (typeof value === 'string' && value.trim()) value = Number(value);
    return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function choice(value, values, fallback) {
    return values.includes(value) ? value : fallback;
}

function boolean(value, fallback) {
    return typeof value === 'boolean' ? value : fallback;
}

export function normalizeSettings(raw) {
    const data = raw ?? {};
    const floating = data.floating ?? data.popup ?? {};
    const quality = data.quality ?? data.imageQuality;
    const result = {
        version: defaults.version,
        language: choice(data.language, ['auto', 'en', 'zh'], defaults.language),
        scope: choice(data.scope, ['full-prompt', 'latest-user', 'user', 'conversation'], defaults.scope),
        format: choice(data.format === 'jpg' ? 'jpeg' : data.format, ['webp', 'jpeg', 'png'], defaults.format),
        overflowPolicy: choice(data.overflowPolicy, ['warn-fallback', 'abort'], defaults.overflowPolicy),
        enabled: boolean(data.enabled, defaults.enabled),
        adaptiveCompression: boolean(data.adaptiveCompression, defaults.adaptiveCompression),
        grayscale: boolean(data.grayscale, defaults.grayscale),
        floating: {
            x: number(floating.x, null, 0, 32768),
            y: number(floating.y, null, 0, 32768),
            open: boolean(floating.open, false),
            collapsed: boolean(floating.collapsed, false),
        },
    };
    const numeric = {
        ...data,
        quality: Number(quality) > 1 && data.version == null ? Number(quality) / 100 : quality,
        maxPayloadMb: data.maxPayloadMb ?? data.maxPayloadMB,
    };
    for (const [key, [min, max]] of Object.entries(limits)) {
        result[key] = number(numeric[key], defaults[key], min, max);
    }
    return result;
}

export function createSettings({ getContext, storage } = {}) {
    let saved;
    try { saved = JSON.parse(storage?.getItem(SETTINGS_KEY) ?? 'null'); } catch { /* storage unavailable */ }

    function readContext() {
        try { return getContext?.(); } catch { return undefined; }
    }

    let value = normalizeSettings(readContext()?.extensionSettings?.[SETTINGS_KEY] ?? saved);
    return {
        get: () => value,
        update(patch) {
            const update = { ...value, ...patch, floating: { ...value.floating, ...patch.floating } };
            value = normalizeSettings(update);
            const context = readContext();
            if (context?.extensionSettings && typeof context.saveSettingsDebounced === 'function') {
                try {
                    context.extensionSettings[SETTINGS_KEY] = value;
                    context.saveSettingsDebounced();
                    return value;
                } catch { /* fall back to local storage */ }
            }
            try { storage?.setItem(SETTINGS_KEY, JSON.stringify(value)); } catch { /* storage unavailable */ }
            return value;
        },
    };
}
