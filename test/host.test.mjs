import test from 'node:test';
import assert from 'node:assert/strict';
import { activeLpe, createHost, CORE_SETTINGS } from '../src/lpeHost.js';
import { createSettings } from '../src/settings.js';

class Element extends EventTarget {
    children = [];
    style = {};
    offsetWidth = 40;
    offsetHeight = 40;
    setAttribute() {}
    append(...children) {
        for (const child of children) {
            child.remove();
            child.parentNode = this;
            this.children.push(child);
        }
    }
    remove() {
        if (!this.parentNode) return;
        const parent = this.parentNode;
        parent.children = parent.children.filter(node => node !== this);
        this.parentNode = null;
    }
}

function harness() {
    const target = Object.assign(new EventTarget(), {
        MutationObserver: class { observe() {} disconnect() {} },
        ResizeObserver: class { observe() {} disconnect() {} },
        innerWidth: 900, innerHeight: 600, setTimeout, clearTimeout, setInterval, clearInterval,
    });
    const body = new Element();
    const dock = new Element();
    const document = { body, mounted: false, querySelector: () => document.mounted, createElement: () => new Element() };
    const context = { extensionSettings: { disabledExtensions: [], [CORE_SETTINGS]: { enabled: true } } };
    let tab, cleanup;
    const api = {
        registerControlCenterTab(spec) { tab = spec; },
        unregisterControlCenterTab() { cleanup?.(); tab = null; },
        openControlCenter() { cleanup = tab.render({ container: dock, mode: 'overlay' }); },
    };
    return { target, document, context, api, dock };
}

test('native host requires the active Core API, mounted shell and enabled state', () => {
    const state = harness();
    assert.equal(activeLpe(state), null);
    state.target.__lpeApi = state.api;
    assert.equal(activeLpe(state), null);
    state.document.mounted = true;
    assert.equal(activeLpe(state), state.api);
    state.context.extensionSettings[CORE_SETTINGS].enabled = false;
    assert.equal(activeLpe(state), null);
    state.context.extensionSettings[CORE_SETTINGS].enabled = true;
    state.context.extensionSettings.disabledExtensions.push('third-party/ST-LapisPhilosophorumEngine');
    assert.equal(activeLpe(state), null);
});

test('late rail-ready migrates one panel to the native tab and disable remounts standalone', () => {
    const state = harness();
    const { target, document, context, api, dock } = state;
    const modes = [];
    const panel = { element: new Element(), setMode: mode => modes.push(mode), setFloatingActions() {}, refreshLocale() {} };
    const host = createHost({ ...state, settings: createSettings(), getContext: () => context, panel, translate: key => key });
    try {
        assert.equal(document.body.children[0].id, 'lpe_it_floating');
        document.mounted = true;
        target.__lpeApi = api;
        target.dispatchEvent(new Event('lpe:rail-ready'));
        target.dispatchEvent(new Event('lpe:rail-ready'));
        assert.equal(document.body.children.length, 0);
        api.openControlCenter();
        assert.deepEqual(dock.children, [panel.element]);
        context.extensionSettings[CORE_SETTINGS].enabled = false;
        target.dispatchEvent(new Event('lpe:rail-ready'));
        assert.equal(dock.children.length, 0);
        assert.deepEqual(modes, ['standalone', 'docked', 'standalone']);
        assert.equal(document.body.children.length, 1);
    } finally { host.destroy(); }
    assert.equal(document.body.children.length, 0);
    target.dispatchEvent(new Event('lpe:rail-ready'));
    assert.equal(document.body.children.length, 0);
});
