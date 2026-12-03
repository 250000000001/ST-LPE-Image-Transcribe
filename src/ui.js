import { MB, fitPayload } from './budget.js';
import { t } from './i18n.js';
import { limits } from './settings.js';
import { encodePage, layoutText } from './renderer.js';

const sample = [
    '暮色落在石桥上。她打开笔记，写下潮汐、月相和最后一班渡船的时间。',
    'At twilight, the stones held the day’s warmth. She wrote down the tide, the moon phase, and the last ferry.',
    '「明早见。」她把信折好，塞进旧书。\n“See you tomorrow.” She folded the letter and slipped it into the book.',
].join('\n\n');

export function createPanel({ document, settings, getLocale, getContext, onLanguage }) {
    const element = document.createElement('section');
    element.className = 'lpe-it-root lpe-it-panel';
    const bindings = [];
    const langButtons = [];
    let locale;
    let mode;
    let floatingActions;
    let telemetry;
    let preview;
    let disposed = false;

    const translate = (key, params) => t(key, params, locale);
    function add(parent, tag, className) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        parent.append(node);
        return node;
    }

    function bind(node, key, attribute = 'textContent') {
        const refresh = () => { node[attribute] = translate(typeof key === 'function' ? key() : key); };
        bindings.push(refresh);
        return node;
    }

    function button(parent, key, action, className = 'lpe-it-button') {
        const node = add(parent, 'button', className);
        node.type = 'button';
        node.addEventListener('click', action);
        return bind(node, key);
    }

    function section(key) {
        const group = add(element, 'fieldset', 'lpe-it-section');
        bind(add(group, 'legend'), key);
        return group;
    }

    function field(group, key, type, choices, hint) {
        const label = add(group, 'label', 'lpe-it-field');
        const row = add(label, 'span', 'lpe-it-field-row');
        bind(add(row, 'span'), key);
        const input = add(row, type === 'select' ? 'select' : 'input', 'lpe-it-input');
        const value = settings.get()[key];
        if (type === 'select') {
            for (const choice of choices) {
                const option = bind(add(input, 'option'), choice);
                option.value = choice;
            }
        } else {
            input.type = type;
        }

        let output;
        if (type === 'range') {
            const [min, max, step] = limits[key];
            Object.assign(input, { min, max, step });
            output = add(row, 'output', 'lpe-it-value');
        }
        if (type === 'checkbox') input.checked = value;
        else input.value = value;
        const syncOutput = () => {
            if (!output) return;
            if (key === 'maxPayloadMb') output.value = `${input.value} MB`;
            else if (key === 'fontSize' || key === 'pageWidth') output.value = `${input.value} px`;
            else output.value = Number(input.value).toLocaleString(locale, { minimumFractionDigits: 2 });
        };
        bindings.push(syncOutput);
        if (hint) {
            const note = bind(add(label, 'small', 'lpe-it-hint'), hint);
            note.id = `lpe_it_hint_${key}`;
            input.setAttribute('aria-describedby', note.id);
        }
        input.addEventListener('input', syncOutput);
        input.addEventListener('change', () => {
            settings.update({ [key]: type === 'checkbox' ? input.checked : input.value });
            if (typeof hint === 'function') {
                label.lastElementChild.textContent = translate(hint());
            }
        });
        return input;
    }

    const header = add(element, 'header', 'lpe-it-header');
    const titleGroup = add(header, 'div', 'lpe-it-heading');
    const emblem = add(titleGroup, 'span', 'lpe-it-emblem');
    emblem.textContent = '✦';
    emblem.setAttribute('aria-hidden', 'true');
    const heading = bind(add(titleGroup, 'h2'), 'title');
    heading.id = 'lpe_it_title';
    heading.tabIndex = -1;
    const badge = bind(add(titleGroup, 'span', 'lpe-it-pill'), () => mode);
    const controls = add(header, 'div', 'lpe-it-controls');
    const languages = add(controls, 'div', 'lpe-it-languages');
    languages.setAttribute('role', 'group');
    bindings.push(() => languages.setAttribute('aria-label', translate('language')));
    for (const choice of ['auto', 'en', 'zh']) {
        const item = button(languages, choice, () => {
            settings.update({ language: choice });
            refreshLocale(true);
        });
        if (choice === 'auto') bind(item, 'autoHint', 'title');
        langButtons.push([item, choice]);
    }

    const floatingControls = add(controls, 'div', 'lpe-it-controls');
    const collapse = button(floatingControls, collapseKey, () => floatingActions?.collapse());
    const close = add(floatingControls, 'button', 'lpe-it-button');
    close.type = 'button';
    close.textContent = '×';
    bind(close, 'close', 'title');
    bindings.push(() => close.setAttribute('aria-label', translate('close')));
    close.addEventListener('click', () => floatingActions?.close());
    floatingControls.hidden = true;

    const story = section('story');
    field(story, 'enabled', 'checkbox', null, 'enabledHint');
    field(story, 'scope', 'select', ['full-prompt', 'latest-user', 'user', 'conversation'], () => `scopeHint.${settings.get().scope}`);
    bind(add(story, 'p', 'lpe-it-hint'), 'payloadHint');

    const encoding = section('encoding');
    field(encoding, 'format', 'select', ['webp', 'jpeg', 'png']);
    field(encoding, 'quality', 'range', null, 'qualityHint');
    field(encoding, 'adaptiveCompression', 'checkbox', null, 'adaptiveHint');
    field(encoding, 'grayscale', 'checkbox', null, 'grayscaleHint');
    field(encoding, 'maxPayloadMb', 'range', null, 'capHint');
    field(encoding, 'overflowPolicy', 'select', ['warn-fallback', 'abort']);
    bind(add(encoding, 'p', 'lpe-it-hint'), 'cacheHint');

    const typography = section('typography');
    for (const key of ['fontSize', 'lineHeight', 'pageWidth']) field(typography, key, 'range');

    const diagnostics = section('diagnostics');
    bind(add(diagnostics, 'p', 'lpe-it-guard'), () => {
        const ctx = getContext();
        return ctx?.eventSource && ctx.eventTypes?.GENERATION_STARTED ? 'guard' : 'guardUnavailable';
    });
    bind(add(diagnostics, 'p', 'lpe-it-notice'), () => {
        const names = getContext()?.extensionNames ?? [];
        const installed = names.some(name => /destined-journey-assistant-mod/i.test(name))
            || Boolean(document.querySelector('script[src*="destined-journey-assistant-mod"], link[href*="destined-journey-assistant-mod"]'));
        return installed ? 'conflictDetected' : 'conflict';
    });
    const stats = add(diagnostics, 'dl', 'lpe-it-stats');
    bind(add(stats, 'dt'), 'processed');
    const processed = add(stats, 'dd');
    bind(add(stats, 'dt'), 'bypassed');
    const bypassed = add(stats, 'dd');
    bind(add(stats, 'dt'), 'latest');
    const latest = add(stats, 'dd');
    latest.setAttribute('role', 'status');

    const previewGroup = section('preview');
    bind(add(previewGroup, 'p', 'lpe-it-hint'), 'previewHint');
    const previewButton = button(previewGroup, 'preview', runPreview);
    const previewStatus = add(previewGroup, 'p', 'lpe-it-preview-status');
    previewStatus.setAttribute('role', 'status');
    const gallery = add(previewGroup, 'div', 'lpe-it-gallery');

    function size(bytes) {
        return bytes == null ? translate('unmeasured') : Math.abs(bytes) >= MB
            ? `${(bytes / MB).toFixed(2)} MB` : `${(bytes / 1024).toFixed(1)} KB`;
    }

    function paintTelemetry() {
        const success = telemetry?.lastProcessed;
        const skip = telemetry?.lastBypass;
        const attempt = telemetry?.lastAttempt;
        processed.textContent = success ? translate('metrics', {
            pages: success.pageCount, format: translate(success.format), step: success.step,
            quality: success.quality?.toFixed(2) ?? translate('lossless'), size: size(success.bytes), savings: size(success.savings),
        }) : translate('empty');
        bypassed.textContent = skip ? translate(`reason.${skip.reason}`) : translate('empty');
        latest.textContent = attempt ? translate(`reason.${attempt.reason ?? attempt.status}`) : translate('empty');
        if (attempt?.bytes && attempt.reason) latest.textContent += ` · ${translate('atLeast', { size: size(attempt.bytes) })}`;
    }

    function paintPreview(rebuild = false) {
        const result = preview?.status === 'processed' ? preview : null;
        if (!preview) previewStatus.textContent = '';
        else if (result) previewStatus.textContent = translate('previewResult', {
            pages: result.pageCount, format: translate(result.format), size: size(result.bytes),
            dimensions: result.images.map(image => `${image.width} × ${image.height} px`).join(', '),
        });
        else if (preview.status === 'pending') previewStatus.textContent = translate('previewPending');
        else if (preview.bytes != null) {
            previewStatus.textContent = translate('previewOverflow', { size: translate('atLeast', { size: size(preview.bytes) }) });
        } else previewStatus.textContent = translate('previewError');

        if (rebuild) {
            gallery.replaceChildren();
            for (const page of result?.images ?? []) add(gallery, 'img').src = page.url;
        }
        Array.from(gallery.children).forEach((image, index) => { image.alt = translate('pageAlt', { page: index + 1 }); });
    }

    async function runPreview() {
        const options = settings.get();
        previewButton.disabled = true;
        preview = { status: 'pending' };
        paintPreview(true);
        try {
            preview = await fitPayload({
                settings: options, pages: layoutText(sample, options), encode: encodePage,
                buildPayload: images => ({ images: images.map(page => page.url) }),
            });
        } catch {
            preview = { status: 'error' };
        } finally {
            if (!disposed) {
                paintPreview(true);
                previewButton.disabled = false;
            }
        }
    }

    function collapseKey() {
        return settings.get().floating.collapsed ? 'expand' : 'collapse';
    }

    function refreshLocale(force = false) {
        const next = getLocale();
        if (!force && locale === next) return;
        locale = next;
        element.lang = locale === 'zh' ? 'zh-CN' : 'en';
        for (const refresh of bindings) refresh();
        for (const [item, choice] of langButtons) item.setAttribute('aria-pressed', String(settings.get().language === choice));
        paintTelemetry();
        paintPreview();
        onLanguage?.();
    }

    return {
        element,
        focus: () => heading.focus(),
        setMode(next) {
            mode = next;
            if (locale) badge.textContent = translate(mode);
            else refreshLocale(true);
        },
        setFloatingActions(actions) {
            floatingActions = actions;
            floatingControls.hidden = !actions;
        },
        refreshCollapse() { collapse.textContent = translate(collapseKey()); },
        refreshLocale,
        updateTelemetry(next) {
            telemetry = next;
            if (locale) paintTelemetry();
        },
        destroy() {
            disposed = true;
            element.remove();
        },
    };
}
