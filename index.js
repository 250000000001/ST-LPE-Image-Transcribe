import { resolveLocale, t } from './src/i18n.js';
import { installInterceptor } from './src/interceptor.js';
import { CORE_SETTINGS, createHost } from './src/lpeHost.js';
import { createSettings } from './src/settings.js';
import { createPanel } from './src/ui.js';

const INSTANCE = Symbol.for('st-lpe-image-transcribe.instance');

function getContext() {
    return window.SillyTavern?.getContext?.();
}

function start() {
    if (window[INSTANCE]) return;
    const context = getContext();
    let storage;
    try { storage = window.localStorage; } catch { /* optional browser fallback */ }
    const settings = createSettings({ getContext, storage });
    function getLocale() {
        const api = window.__lpeApi;
        const core = getContext()?.extensionSettings?.[CORE_SETTINGS];
        return resolveLocale(settings.get().language, api?.getLanguage?.() ?? core?.language ?? core?.locale);
    }
    let host;
    const panel = createPanel({
        document, settings, getLocale, getContext,
        onLanguage: () => queueMicrotask(() => host?.refreshLabels()),
    });
    host = createHost({ getContext, settings, panel, translate: key => t(key, {}, getLocale()) });
    const uninstall = installInterceptor({ context, getContext, getSettings: settings.get, onTelemetry: panel.updateTelemetry });

    const instanceEvents = new AbortController();
    function destroy() {
        instanceEvents.abort();
        uninstall();
        host.destroy();
        panel.destroy();
        delete window[INSTANCE];
    }
    window[INSTANCE] = { destroy };
    window.addEventListener('pagehide', event => { if (!event.persisted) destroy(); }, { signal: instanceEvents.signal });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
else start();
