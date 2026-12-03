export const CORE_SETTINGS = 'lapis_philosophorum_engine';
const ID = 'lpe-image-transcribe';
const coreName = /(?:^|\/)st-lapisphilosophorumengine\/?$/i;

export function activeLpe({ target, document, context }) {
    if (context?.extensionSettings?.disabledExtensions?.some(name => coreName.test(name))) return null;
    if (context?.extensionSettings?.[CORE_SETTINGS]?.enabled === false) return null;
    const api = target.__lpeApi;
    if (typeof api?.registerControlCenterTab !== 'function' || api.isEnabled?.() === false) return null;
    return document.querySelector('#lpe_app_overlay, #lpe_rail') ? api : null;
}

export function createHost({ target = window, document = target.document, getContext, settings, panel, translate }) {
    let mode;
    let api;
    let title;
    let floating;
    let stopped = false;
    const controller = new AbortController();

    function sync() {
        if (stopped) return;
        const nextApi = activeLpe({ target, document, context: getContext() });
        if (mode && api !== nextApi) unmountMode();
        if (nextApi) {
            const nextTitle = translate('title');
            if (mode && title === nextTitle) return;
            api = nextApi;
            mode = 'docked';
            title = nextTitle;
            panel.setMode(mode);
            api.registerControlCenterTab({
                id: ID, title, railLabel: title, icon: 'fa-image', order: 105,
                render({ container, mode: hostMode }) {
                    if (hostMode === 'drawer') {
                        const button = document.createElement('button');
                        button.className = 'lpe-it-root lpe-it-drawer-link';
                        button.type = 'button';
                        button.textContent = translate('open');
                        button.addEventListener('click', openDock);
                        container.append(button);
                        return () => button.remove();
                    }
                    container.append(panel.element);
                    return () => { if (panel.element.parentNode === container) panel.element.remove(); };
                },
            });
            api.registerRailAction?.({
                id: ID, title, icon: 'fa-image', order: 105, onClick: openDock,
            });
        } else if (!mode) {
            api = null;
            mode = 'standalone';
            panel.setMode(mode);
            floating = mountFloating({ target, document, settings, panel, translate });
        }
    }

    function openDock() {
        api?.openControlCenter?.(ID);
    }

    function unmountMode() {
        api?.unregisterRailAction?.(ID);
        api?.unregisterControlCenterTab?.(ID);
        floating?.destroy();
        panel.element.remove();
        floating = null;
        mode = null;
        api = null;
    }

    for (const name of ['lpe:rail-ready', 'lpe:control-center-ready']) {
        target.addEventListener(name, sync, { signal: controller.signal });
    }
    const observer = new target.MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true });
    const boot = target.setTimeout(() => observer.disconnect(), 4500);
    // Core's power switch changes its settings without dispatching a public state event.
    const poll = target.setInterval(() => {
        sync();
        panel.refreshLocale();
    }, 900);
    sync();

    return {
        refreshLabels() {
            sync();
            floating?.refreshLabels();
        },
        destroy() {
            stopped = true;
            controller.abort();
            observer.disconnect();
            target.clearTimeout(boot);
            target.clearInterval(poll);
            unmountMode();
        },
    };
}

function mountFloating({ target, document, settings, panel, translate }) {
    const controller = new AbortController();
    const signal = controller.signal;
    const root = document.createElement('div');
    root.id = 'lpe_it_floating';
    root.className = 'lpe-it-root lpe-it-floating';

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'lpe-it-trigger';
    trigger.setAttribute('aria-controls', 'lpe_it_popover');
    const popover = document.createElement('div');
    popover.id = 'lpe_it_popover';
    popover.className = 'lpe-it-popover';
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-labelledby', 'lpe_it_title');
    popover.append(panel.element);
    root.append(trigger, popover);
    document.body.append(root);
    let drag;
    let dragged = false;

    function position(location = settings.get().floating) {
        const margin = 8;
        const maxX = Math.max(margin, target.innerWidth - trigger.offsetWidth - margin);
        const maxY = Math.max(margin, target.innerHeight - trigger.offsetHeight - margin);
        const x = Math.min(maxX, Math.max(margin, location.x ?? maxX - 8));
        const y = Math.min(maxY, Math.max(margin, location.y ?? maxY - 85));
        root.style.left = `${x}px`;
        root.style.top = `${y}px`;
        if (!popover.hidden) {
            const left = Math.max(margin, Math.min(x + trigger.offsetWidth - popover.offsetWidth,
                target.innerWidth - popover.offsetWidth - margin));
            const below = y + trigger.offsetHeight + 8;
            const aboveRoom = y - 8 - margin;
            const belowRoom = target.innerHeight - below - margin;
            const placeAbove = popover.scrollHeight <= aboveRoom || aboveRoom >= belowRoom;
            const room = Math.max(0, placeAbove ? aboveRoom : belowRoom);
            popover.style.maxHeight = `${room}px`;
            const top = placeAbove ? y - popover.offsetHeight - 8 : below;
            popover.style.transform = `translate(${left - x}px, ${top - y}px)`;
        }
        return { x, y };
    }

    function refreshLabels() {
        const current = settings.get().floating;
        trigger.textContent = current.collapsed ? '✦' : `✦ ${translate('title')}`;
        trigger.setAttribute('aria-label', translate('open'));
        trigger.setAttribute('aria-expanded', String(current.open));
        trigger.title = translate('drag');
        popover.hidden = !current.open;
        position();
    }

    function setOpen(open, restoreFocus = false) {
        settings.update({ floating: { open } });
        refreshLabels();
        if (open) panel.focus();
        else if (restoreFocus) trigger.focus();
    }

    panel.setFloatingActions({
        close: () => setOpen(false, true),
        collapse() {
            settings.update({ floating: { collapsed: !settings.get().floating.collapsed } });
            panel.refreshCollapse();
            refreshLabels();
        },
    });
    trigger.addEventListener('click', () => {
        if (!dragged) setOpen(!settings.get().floating.open);
        dragged = false;
    }, { signal });
    trigger.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        const rect = trigger.getBoundingClientRect();
        dragged = false;
        drag = { pointer: event.pointerId, dx: event.clientX - rect.x, dy: event.clientY - rect.y, x: event.clientX, y: event.clientY };
        trigger.setPointerCapture(event.pointerId);
    }, { signal });
    trigger.addEventListener('pointermove', event => {
        if (drag?.pointer !== event.pointerId) return;
        dragged ||= Math.hypot(event.clientX - drag.x, event.clientY - drag.y) >= 5;
        if (dragged) drag.location = position({ x: event.clientX - drag.dx, y: event.clientY - drag.dy });
    }, { signal });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        trigger.addEventListener(name, event => {
            if (drag?.pointer !== event.pointerId) return;
            if (drag.location) settings.update({ floating: drag.location });
            drag = null;
        }, { signal });
    }
    target.addEventListener('resize', () => position(), { signal });
    const resizeObserver = new target.ResizeObserver(() => { if (!drag) position(); });
    resizeObserver.observe(popover);
    target.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || event.defaultPrevented || popover.hidden) return;
        const restoreFocus = root.contains(document.activeElement);
        if (restoreFocus) event.preventDefault();
        setOpen(false, restoreFocus);
    }, { signal });

    refreshLabels();
    return {
        refreshLabels,
        destroy() {
            controller.abort();
            resizeObserver.disconnect();
            panel.setFloatingActions(null);
            root.remove();
        },
    };
}
