/*
 * 处女座 · Virgo UI — SillyTavern / TauriTavern 纯原生扩展入口
 * - 免导入主题 JSON，通过 GitHub 链接安装扩展即刻生效
 * - 自动无损隔离旧主题 #custom-style 并执行 body:has() 流式性能优化
 * - 支持扩展面板一键开关及 URL 附加 `?classic` 逃生还原原生界面
 */

import { mountIsolation, unmountIsolation, getIsolationStats } from './core/isolation.js';
import { createVirgoRuntime } from './core/topbar.js';
import { createWelcomeManager } from './core/welcome.js';
import { createComposerManager } from './core/composer.js';

const VERSION = '1.0.53';
const SETTINGS_KEY = 'virgoUI';
const ENABLED_STORAGE_KEY = 'virgo-ui-enabled';
const STYLE_LINK_ID = 'virgo-ui-stylesheet';
const STYLE_PATHNAME = new URL('styles/virgo.css', import.meta.url).pathname;
const FONT_PRECONNECT_ID = 'virgo-ui-font-preconnect';
const FONT_CDN_ORIGIN = 'https://cdn.jsdelivr.net';
const FONT_CDN_FALLBACK_ORIGIN = 'https://fastly.jsdelivr.net';
const FONT_CDN_PATH = '/npm/harmonyos-sans-sc-webfont-splitted@1.1.0/dist';
const FONT_STYLESHEETS = [
    { id: 'virgo-ui-font-stylesheet', file: 'Regular.css' },
    { id: 'virgo-ui-font-stylesheet-500', file: 'Medium.css' },
    { id: 'virgo-ui-font-stylesheet-600', file: 'Semibold.css' },
    { id: 'virgo-ui-font-stylesheet-700', file: 'Bold.css' }
];
const BASE_URL = new URL('./', import.meta.url);

function isApplePlatform() {
    const plat = navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || '';
    return /mac|iphone|ipad|ipod/i.test(plat);
}

let runtime = null;
let welcomeManager = null;
let composerManager = null;
let enabled = false;
let desiredEnabled = null;
let entranceTimer = 0;

function getContext() {
    try {
        return globalThis.SillyTavern?.getContext?.() || null;
    } catch {
        return null;
    }
}

function isClassicEscape() {
    return /(?:^|[?&#])classic(?:=1|=true|&|$)/i.test(window.location.search + window.location.hash);
}

function readEnabledSetting(preferPersisted = false) {
    if (!preferPersisted && typeof desiredEnabled === 'boolean') return desiredEnabled;
    const ctx = getContext();
    const extSetting = ctx?.extensionSettings?.[SETTINGS_KEY]?.enabled;
    if (typeof extSetting === 'boolean') {
        desiredEnabled = extSetting;
        return extSetting;
    }
    try {
        const local = window.localStorage.getItem(ENABLED_STORAGE_KEY);
        if (local === '0') {
            desiredEnabled = false;
            return false;
        }
        if (local === '1') {
            desiredEnabled = true;
            return true;
        }
    } catch {}
    desiredEnabled = true;
    return true;
}

function writeEnabledSetting(nextVal) {
    const boolVal = Boolean(nextVal);
    desiredEnabled = boolVal;
    try {
        window.localStorage.setItem(ENABLED_STORAGE_KEY, boolVal ? '1' : '0');
    } catch {}
    const ctx = getContext();
    if (ctx?.extensionSettings) {
        ctx.extensionSettings[SETTINGS_KEY] = {
            ...(ctx.extensionSettings[SETTINGS_KEY] || {}),
            enabled: boolVal
        };
        ctx.saveSettingsDebounced?.();
    }
}

function mountFontStylesheets() {
    if (!document.head || isApplePlatform()) return;

    let preconnect = document.getElementById(FONT_PRECONNECT_ID);
    if (!preconnect) {
        preconnect = document.createElement('link');
        preconnect.id = FONT_PRECONNECT_ID;
        preconnect.rel = 'preconnect';
        preconnect.href = FONT_CDN_ORIGIN;
        preconnect.crossOrigin = 'anonymous';
        preconnect.dataset.virgoFont = '1';
        preconnect.dataset.virgoStyle = '1';
        document.head.appendChild(preconnect);
    }

    for (const entry of FONT_STYLESHEETS) {
        let link = document.getElementById(entry.id);
        if (!link) {
            link = document.createElement('link');
            link.id = entry.id;
            link.rel = 'stylesheet';
            link.href = `${FONT_CDN_ORIGIN}${FONT_CDN_PATH}/${entry.file}`;
            link.crossOrigin = 'anonymous';
            link.media = 'print';
            link.dataset.virgoFont = '1';
            link.dataset.virgoStyle = '1';
            const onLoad = () => {
                link.dataset.virgoLoaded = '1';
                link.removeEventListener('load', onLoad);
                link.removeEventListener('error', onError);
                if (enabled && !link.disabled) {
                    link.media = 'all';
                }
            };
            const onError = () => {
                if (link.dataset.virgoLoaded === '1') return;
                if (link.dataset.virgoFallbackTried !== '1') {
                    link.dataset.virgoFallbackTried = '1';
                    link.href = `${FONT_CDN_FALLBACK_ORIGIN}${FONT_CDN_PATH}/${entry.file}`;
                    return;
                }
                link.removeEventListener('load', onLoad);
                link.removeEventListener('error', onError);
                link.remove();
            };
            link.addEventListener('load', onLoad);
            link.addEventListener('error', onError);
            document.head.appendChild(link);
        }
        link.disabled = false;
        if (link.sheet) link.sheet.disabled = false;
        if (link.dataset.virgoLoaded === '1') {
            link.media = 'all';
        }
    }
}

function unmountFontStylesheets(removeNode = false) {
    for (const entry of FONT_STYLESHEETS) {
        const link = document.getElementById(entry.id);
        if (!link) continue;
        if (removeNode) {
            link.remove();
        } else {
            link.disabled = true;
            if (link.sheet) link.sheet.disabled = true;
        }
    }
    if (removeNode) {
        document.getElementById(FONT_PRECONNECT_ID)?.remove();
    }
}

function findStylesheetLink() {
    const byId = document.getElementById(STYLE_LINK_ID);
    if (byId instanceof HTMLLinkElement) return byId;
    const links = document.querySelectorAll('head link[rel="stylesheet"]');
    for (const link of links) {
        if (!(link instanceof HTMLLinkElement)) continue;
        try {
            const url = new URL(link.href, window.location.href);
            if (url.pathname === STYLE_PATHNAME || /\/styles\/virgo\.css$/i.test(url.pathname)) {
                link.dataset.virgoStyle = '1';
                link.dataset.virgoHostCss = '1';
                return link;
            }
        } catch {}
    }
    return null;
}

function clearEntranceFade() {
    if (entranceTimer) {
        window.clearTimeout(entranceTimer);
        entranceTimer = 0;
    }
    document.documentElement.removeAttribute('data-virgo-entering');
}

function playEntranceFade() {
    if (!enabled) return;
    clearEntranceFade();
    document.documentElement.setAttribute('data-virgo-entering', '1');
    entranceTimer = window.setTimeout(() => {
        entranceTimer = 0;
        document.documentElement.removeAttribute('data-virgo-entering');
    }, 240);
}

function mountStylesheet() {
    let link = findStylesheetLink();
    const onStyleReady = () => {
        if (!enabled) return;
        playEntranceFade();
        runtime?.refresh();
        welcomeManager?.refresh();
        composerManager?.refresh();
    };
    if (!link) {
        link = document.createElement('link');
        link.id = STYLE_LINK_ID;
        link.rel = 'stylesheet';
        link.dataset.virgoStyle = '1';
        link.href = new URL(`styles/virgo.css?v=${VERSION}`, BASE_URL).href;
        link.addEventListener('load', onStyleReady, { once: true });
        document.head.appendChild(link);
    } else {
        link.dataset.virgoStyle = '1';
        if (!link.sheet) {
            link.addEventListener('load', onStyleReady, { once: true });
        }
    }
    link.disabled = false;
    if (link.sheet) link.sheet.disabled = false;
    document.documentElement.setAttribute('data-virgo-active', '1');
    if (link.sheet) playEntranceFade();
    mountFontStylesheets();
}

function unmountStylesheet(removeNode = false) {
    clearEntranceFade();
    document.documentElement.removeAttribute('data-virgo-active');
    unmountFontStylesheets(removeNode);
    const link = findStylesheetLink();
    if (!link) return;
    if (removeNode && link.dataset.virgoHostCss !== '1') {
        link.remove();
    } else {
        link.disabled = true;
        if (link.sheet) link.sheet.disabled = true;
    }
}

function enableVirgo() {
    if (enabled || isClassicEscape()) return;
    enabled = true;
    try {
        mountStylesheet();
        mountIsolation();
        runtime = createVirgoRuntime();
        welcomeManager = createWelcomeManager();
        composerManager = createComposerManager();
    } catch (err) {
        console.error('[处女座] 启用失败，已自动回滚还原:', err);
        disableVirgo();
    }
}

function disableVirgo() {
    if (!enabled) return;
    enabled = false;
    composerManager?.destroy();
    composerManager = null;
    welcomeManager?.destroy();
    welcomeManager = null;
    runtime?.destroy();
    runtime = null;
    unmountStylesheet();
    unmountIsolation();
}

function syncVirgo() {
    if (!isClassicEscape() && readEnabledSetting()) {
        enableVirgo();
    } else {
        disableVirgo();
        unmountStylesheet();
    }
}

function mountExtensionPanelCard() {
    if (document.getElementById('virgo-ext-card')) return true;
    const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (!host) return false;

    const card = document.createElement('div');
    card.id = 'virgo-ext-card';
    card.className = 'inline-drawer';
    card.innerHTML = `
        <div class="inline-drawer-toggle inline-drawer-header">
            <b>处女座 · Virgo UI <small style="font-weight:400;opacity:0.62;margin-left:4px;">v${VERSION}</small></b>
            <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
        </div>
        <div class="inline-drawer-content">
            <label class="checkbox_label" for="virgo_ui_enable_checkbox" style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input id="virgo_ui_enable_checkbox" type="checkbox" ${readEnabledSetting() ? 'checked' : ''} />
                <span>启用 处女座 · Virgo UI</span>
            </label>
            <small style="display:block;margin-top:6px;opacity:0.76;line-height:1.5;">
                桌面端移至屏幕顶部唤出悬浮顶栏（快捷键 <code>Alt + T</code> 固定），手机端轻点顶部微光横条唤出；
                取消勾选或在地址栏附加 <code>?classic</code> 可即时无痕恢复原生界面。
            </small>
        </div>
    `;
    host.prepend(card);

    const checkbox = card.querySelector('#virgo_ui_enable_checkbox');
    checkbox?.addEventListener('change', () => {
        writeEnabledSetting(checkbox.checked);
        syncVirgo();
    });

    return true;
}

function boot() {
    // 清理可能重复加载的旧实例
    window.__VIRGO_UI__?.destroy?.();

    const ctx = getContext();
    let panelObserver = null;

    const onAppReady = () => {
        mountExtensionPanelCard();
        syncVirgo();
        runtime?.refresh();
        welcomeManager?.refresh();
        composerManager?.refresh();
    };

    const onSettingsUpdated = () => {
        const next = readEnabledSetting(true);
        const cb = document.getElementById('virgo_ui_enable_checkbox');
        if (cb) cb.checked = next;
        syncVirgo();
    };

    syncVirgo();

    if (!mountExtensionPanelCard() && document.body) {
        panelObserver = new MutationObserver(() => {
            if (mountExtensionPanelCard()) {
                panelObserver?.disconnect();
                panelObserver = null;
            }
        });
        panelObserver.observe(document.body, { childList: true, subtree: true });
    }

    const onComposerSync = () => {
        if (!enabled) return;
        window.requestAnimationFrame(() => composerManager?.refresh());
    };

    if (ctx?.eventSource && ctx?.eventTypes) {
        if (ctx.eventTypes.APP_READY) ctx.eventSource.on(ctx.eventTypes.APP_READY, onAppReady);
        if (ctx.eventTypes.SETTINGS_UPDATED) ctx.eventSource.on(ctx.eventTypes.SETTINGS_UPDATED, onSettingsUpdated);
        if (ctx.eventTypes.MESSAGE_SENT) ctx.eventSource.on(ctx.eventTypes.MESSAGE_SENT, onComposerSync);
        if (ctx.eventTypes.CHAT_CHANGED) ctx.eventSource.on(ctx.eventTypes.CHAT_CHANGED, onComposerSync);
    }

    window.__VIRGO_UI__ = {
        version: VERSION,
        enable: () => {
            writeEnabledSetting(true);
            syncVirgo();
        },
        disable: () => {
            writeEnabledSetting(false);
            syncVirgo();
        },
        stats: () => ({
            version: VERSION,
            enabled,
            classicEscape: isClassicEscape(),
            isolation: getIsolationStats(),
            runtime: runtime?.getState?.() || null
        }),
        destroy: () => {
            panelObserver?.disconnect();
            panelObserver = null;
            if (ctx?.eventSource && ctx?.eventTypes) {
                if (ctx.eventTypes.APP_READY) ctx.eventSource.removeListener(ctx.eventTypes.APP_READY, onAppReady);
                if (ctx.eventTypes.SETTINGS_UPDATED) ctx.eventSource.removeListener(ctx.eventTypes.SETTINGS_UPDATED, onSettingsUpdated);
                if (ctx.eventTypes.MESSAGE_SENT) ctx.eventSource.removeListener(ctx.eventTypes.MESSAGE_SENT, onComposerSync);
                if (ctx.eventTypes.CHAT_CHANGED) ctx.eventSource.removeListener(ctx.eventTypes.CHAT_CHANGED, onComposerSync);
            }
            disableVirgo();
            unmountStylesheet(true);
            document.getElementById('virgo-ext-card')?.remove();
        }
    };
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
    boot();
}
