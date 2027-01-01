/*
 * Virgo UI — SillyTavern / TauriTavern 纯原生扩展入口
 * - 免导入主题 JSON，通过 GitHub 链接安装扩展即刻生效
 * - 自动无损隔离旧主题 #custom-style 并执行 body:has() 流式性能优化
 * - 支持扩展面板一键开关及 URL 附加 `?classic` 逃生还原原生界面
 */

import { mountIsolation, unmountIsolation, setCustomStyleIsolated, getIsolationStats } from './core/isolation.js';
import { createVirgoRuntime } from './core/topbar.js';
import { createWelcomeManager } from './core/welcome.js';
import { createComposerManager } from './core/composer.js';
import { createFontManager, FONT_PRESETS, normalizeFontPreset, normalizeFontScope, purgeLocalFontDatabase } from './core/fonts.js';
import { createInlineColorPicker } from './core/color-picker.js';

const VERSION = '1.2.18';
const REPO_SLUG = 'Nyxprro/virgo-ui';
const SETTINGS_KEY = 'virgoUI';
const ENABLED_STORAGE_KEY = 'virgo-ui-enabled';
const BG_TRANSLUCENT_STORAGE_KEY = 'virgo-bg-translucent';
const BG_TRANSPARENCY_STORAGE_KEY = 'virgo-bg-transparency';
const FONT_PRESET_STORAGE_KEY = 'virgo-font-preset';
const FONT_SCOPE_STORAGE_KEY = 'virgo-font-scope';
const FONT_CUSTOM_INPUT_STORAGE_KEY = 'virgo-font-custom-input';
const EDGE_RAIL_ENABLED_STORAGE_KEY = 'virgo-edge-rail-enabled';
const THEME_PALETTE_STORAGE_KEY = 'virgo-theme-palette';
const CUSTOM_TEXT_COLORS_STORAGE_KEY = 'virgo-custom-text-colors';
const ALLOW_CUSTOM_CSS_STORAGE_KEY = 'virgo-allow-custom-css';
const THEME_PALETTES = [
    { id: 'default', label: '默认（由顶栏日夜控制）', baseScheme: null },
    { id: 'vintage-paper', label: '旧书暖纸', baseScheme: 'light' },
    { id: 'celadon-mist', label: '青瓷微雨', baseScheme: 'light' },
    { id: 'sakura-milk', label: '奶雾淡樱', baseScheme: 'light' },
    { id: 'vintage-espresso', label: '焦糖暖咖', baseScheme: 'dark' },
    { id: 'noir-rose', label: '丝绒柔樱', baseScheme: 'dark' },
    { id: 'smoked-rose', label: '烟熏玫瑰', baseScheme: 'dark' },
    { id: 'oled-noir', label: '极夜纯黑', baseScheme: 'dark' }
];
const TEXT_COLOR_CHANNELS = [
    { key: 'text', label: '正文', cssVar: '--virgo-chat-text', fallbackVar: '--v-text' },
    { key: 'dialogue', label: '对白', cssVar: '--virgo-chat-dialogue', fallbackVar: '--v-dialogue' },
    { key: 'italic', label: '斜体', cssVar: '--virgo-chat-italic', fallbackVar: '--v-italic' },
    { key: 'underline', label: '下划线', cssVar: '--virgo-chat-underline', fallbackVar: '--v-underline' }
];
const TEXT_COLOR_CHANNEL_MAP = new Map(TEXT_COLOR_CHANNELS.map((c) => [c.key, c]));
const VALID_COLOR_BUCKETS = new Set([
    'default-dark',
    'default-light',
    ...THEME_PALETTES.filter((p) => p.id !== 'default').map((p) => p.id)
]);
const ALL_STORAGE_KEYS = [
    ENABLED_STORAGE_KEY,
    BG_TRANSLUCENT_STORAGE_KEY,
    BG_TRANSPARENCY_STORAGE_KEY,
    FONT_PRESET_STORAGE_KEY,
    FONT_SCOPE_STORAGE_KEY,
    FONT_CUSTOM_INPUT_STORAGE_KEY,
    EDGE_RAIL_ENABLED_STORAGE_KEY,
    THEME_PALETTE_STORAGE_KEY,
    CUSTOM_TEXT_COLORS_STORAGE_KEY,
    ALLOW_CUSTOM_CSS_STORAGE_KEY,
    'virgo-edge-rail-items',
    'virgo-edge-rail-pos',
    'virgo-color-scheme',
    'virgo-bar-pinned',
    'virgo-bg-mob-cols',
    'virgo-ext-dock-open',
    'virgo-welcome-layout-desktop',
    'virgo-welcome-layout-mobile',
    'virgo-welcome-group-chars',
    'virgo-welcome-dock-pinned'
];
const DEFAULT_BG_TRANSPARENCY = 35;
const STYLE_LINK_ID = 'virgo-ui-stylesheet';
const STYLE_PATHNAME = new URL('styles/virgo.css', import.meta.url).pathname;
const BASE_URL = new URL('./', import.meta.url);

let runtime = null;
let welcomeManager = null;
let composerManager = null;
let fontManager = null;
let edgeRailManager = null;
let edgeRailLoadSeq = 0;
let edgeRailLoadingSeq = 0;
let edgeRailFactory = null;
let updaterController = null;
let updaterLoadSeq = 0;
let updaterLoadingSeq = 0;
let updaterFactory = null;
let booted = false;
let activeTeardown = null;
let customCssHintCtrl = null;
let enabled = false;
let lastFontStatus = { text: '', tone: 'muted', localMeta: null };
let entranceTimer = 0;
let pendingStyleSwapCleanup = null;
let ttBackdropApply = null;
let ttBackdropPending = null;
let ttBackdropFailures = 0;
let backdropNotifyRaf = 0;
let colorPreviewRaf = 0;
let colorChatPaintTimer = 0;
let colorCommitTimer = 0;
let lastChatColorPaintAt = -1000;
let pendingColorPreview = null;
let inlineColorPicker = null;
let activeColorChannel = null;

function isTauriTavernMobileHost() {
    const host = globalThis.__TAURITAVERN_HOST__;
    if (host) return host.kind === 'mobile';
    return Boolean(globalThis.__TAURITAVERN__);
}

function loadTauriTavernBackdrop() {
    if (!isTauriTavernMobileHost()) return null;
    if (ttBackdropApply) return Promise.resolve(ttBackdropApply);
    if (ttBackdropFailures >= 3) return null;
    if (!ttBackdropPending) {
        const backdropUrl = new URL('scripts/window-backdrop.js', document.baseURI || window.location.href).href;
        ttBackdropPending = import(backdropUrl)
            .then(mod => {
                if (typeof mod?.applyWindowBackdrop === 'function') {
                    ttBackdropApply = mod.applyWindowBackdrop;
                    return ttBackdropApply;
                }
                ttBackdropFailures++;
                return null;
            })
            .catch(() => {
                ttBackdropFailures++;
                return null;
            })
            .finally(() => {
                ttBackdropPending = null;
            });
    }
    return ttBackdropPending;
}

function cancelHostBackdropNotify() {
    if (backdropNotifyRaf) {
        window.cancelAnimationFrame(backdropNotifyRaf);
        backdropNotifyRaf = 0;
    }
}

function notifyHostBackdrop() {
    if (!isTauriTavernMobileHost() || backdropNotifyRaf) return;
    backdropNotifyRaf = window.requestAnimationFrame(() => {
        backdropNotifyRaf = 0;
        const loader = loadTauriTavernBackdrop();
        if (!loader) return;
        loader.then(apply => {
            try {
                apply?.();
            } catch {}
        });
    });
}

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

function clampTransparency(val) {
    const n = Math.round(Number(val));
    if (!Number.isFinite(n)) return DEFAULT_BG_TRANSPARENCY;
    return Math.max(0, Math.min(100, n));
}

function getThemePaletteDef(id) {
    const raw = String(id || '').trim();
    return THEME_PALETTES.find((p) => p.id === raw) || THEME_PALETTES[0];
}

function normalizeThemePalette(id) {
    return getThemePaletteDef(id).id;
}

function normalizeHexColor(val) {
    const s = String(val || '').trim();
    if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
    const shortMatch = s.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i);
    if (shortMatch) {
        return `#${shortMatch[1]}${shortMatch[1]}${shortMatch[2]}${shortMatch[2]}${shortMatch[3]}${shortMatch[3]}`.toLowerCase();
    }
    return '';
}

function cssColorToHex(raw, fallback = '#888888') {
    const direct = normalizeHexColor(raw);
    if (direct) return direct;
    const m = String(raw || '').trim().match(/^rgba?\(\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)/i);
    if (m) {
        const toHex = (n) => Math.max(0, Math.min(255, Math.round(Number(n)))).toString(16).padStart(2, '0');
        return `#${toHex(m[1])}${toHex(m[2])}${toHex(m[3])}`;
    }
    return fallback;
}

function normalizeCustomTextColors(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const [bucketId, entry] of Object.entries(raw)) {
        if (!VALID_COLOR_BUCKETS.has(bucketId)) continue;
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
        const cleanEntry = {};
        for (const ch of TEXT_COLOR_CHANNELS) {
            const hex = normalizeHexColor(entry[ch.key]);
            if (hex) cleanEntry[ch.key] = hex;
        }
        if (Object.keys(cleanEntry).length > 0) {
            out[bucketId] = cleanEntry;
        }
    }
    return out;
}

const SETTING_CODECS = {
    boolean: {
        isCached: (v) => typeof v === 'boolean',
        fromExt: (v) => (typeof v === 'boolean' ? v : undefined),
        fromLocal: (raw) => (raw === '1' ? true : raw === '0' ? false : undefined),
        toLocal: (v) => (v ? '1' : '0'),
        normalizeWrite: (v) => Boolean(v)
    },
    transparency: {
        isCached: (v) => typeof v === 'number',
        fromExt: (v) => (typeof v === 'number' && Number.isFinite(v) ? clampTransparency(v) : undefined),
        fromLocal: (raw) => (raw !== null && raw !== '' ? clampTransparency(raw) : undefined),
        toLocal: (v) => String(v),
        normalizeWrite: (v) => clampTransparency(v)
    },
    string: {
        isCached: (v) => typeof v === 'string',
        fromExt: (v) => (typeof v === 'string' ? v : undefined),
        fromLocal: (raw) => (raw !== null ? raw : undefined),
        toLocal: (v) => v,
        normalizeWrite: (v) => String(v ?? '')
    },
    jsonObject: {
        isCached: (v) => Boolean(v && typeof v === 'object' && !Array.isArray(v)),
        fromExt: (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : undefined),
        fromLocal: (raw) => {
            if (!raw) return undefined;
            try {
                const parsed = JSON.parse(raw);
                return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : undefined;
            } catch {
                return undefined;
            }
        },
        toLocal: (v) => JSON.stringify(v),
        normalizeWrite: (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {})
    }
};

function createPersistedSetting({
    field,
    storageKey,
    defaultValue,
    codec,
    normalizeRead = (v) => v,
    normalizeWrite = codec.normalizeWrite,
    requireNonEmptyLocal = false
}) {
    let cached = null;
    return {
        read(preferPersisted = false) {
            if (!preferPersisted && codec.isCached(cached)) return cached;
            const ctx = getContext();
            const fromExt = codec.fromExt(ctx?.extensionSettings?.[SETTINGS_KEY]?.[field]);
            if (fromExt !== undefined) {
                cached = normalizeRead(fromExt);
                return cached;
            }
            try {
                const local = window.localStorage.getItem(storageKey);
                if (!requireNonEmptyLocal || local) {
                    const fromLocal = codec.fromLocal(local);
                    if (fromLocal !== undefined) {
                        cached = normalizeRead(fromLocal);
                        return cached;
                    }
                }
            } catch {}
            cached = defaultValue;
            return defaultValue;
        },
        write(nextVal, persistToHost = true) {
            const val = normalizeWrite(nextVal);
            cached = val;
            try {
                window.localStorage.setItem(storageKey, codec.toLocal(val));
            } catch {}
            if (persistToHost) {
                const ctx = getContext();
                if (ctx?.extensionSettings) {
                    ctx.extensionSettings[SETTINGS_KEY] = {
                        ...(ctx.extensionSettings[SETTINGS_KEY] || {}),
                        [field]: val
                    };
                    ctx.saveSettingsDebounced?.();
                }
            }
            return val;
        },
        resetCache() {
            cached = null;
        }
    };
}

const settings = {
    enabled: createPersistedSetting({
        field: 'enabled',
        storageKey: ENABLED_STORAGE_KEY,
        defaultValue: true,
        codec: SETTING_CODECS.boolean
    }),
    translucentBg: createPersistedSetting({
        field: 'translucentBg',
        storageKey: BG_TRANSLUCENT_STORAGE_KEY,
        defaultValue: false,
        codec: SETTING_CODECS.boolean
    }),
    bgTransparency: createPersistedSetting({
        field: 'bgTransparency',
        storageKey: BG_TRANSPARENCY_STORAGE_KEY,
        defaultValue: DEFAULT_BG_TRANSPARENCY,
        codec: SETTING_CODECS.transparency
    }),
    edgeRailEnabled: createPersistedSetting({
        field: 'edgeRailEnabled',
        storageKey: EDGE_RAIL_ENABLED_STORAGE_KEY,
        defaultValue: false,
        codec: SETTING_CODECS.boolean
    }),
    allowCustomCss: createPersistedSetting({
        field: 'allowCustomCss',
        storageKey: ALLOW_CUSTOM_CSS_STORAGE_KEY,
        defaultValue: false,
        codec: SETTING_CODECS.boolean
    }),
    themePalette: createPersistedSetting({
        field: 'themePalette',
        storageKey: THEME_PALETTE_STORAGE_KEY,
        defaultValue: 'default',
        codec: SETTING_CODECS.string,
        normalizeRead: normalizeThemePalette,
        normalizeWrite: normalizeThemePalette,
        requireNonEmptyLocal: true
    }),
    customTextColors: createPersistedSetting({
        field: 'customTextColors',
        storageKey: CUSTOM_TEXT_COLORS_STORAGE_KEY,
        defaultValue: {},
        codec: SETTING_CODECS.jsonObject,
        normalizeRead: normalizeCustomTextColors,
        normalizeWrite: normalizeCustomTextColors,
        requireNonEmptyLocal: true
    }),
    fontPreset: createPersistedSetting({
        field: 'fontPreset',
        storageKey: FONT_PRESET_STORAGE_KEY,
        defaultValue: 'default',
        codec: SETTING_CODECS.string,
        normalizeRead: normalizeFontPreset,
        normalizeWrite: normalizeFontPreset,
        requireNonEmptyLocal: true
    }),
    fontScope: createPersistedSetting({
        field: 'fontScope',
        storageKey: FONT_SCOPE_STORAGE_KEY,
        defaultValue: 'reading',
        codec: SETTING_CODECS.string,
        normalizeRead: normalizeFontScope,
        normalizeWrite: normalizeFontScope,
        requireNonEmptyLocal: true
    }),
    fontCustomInput: createPersistedSetting({
        field: 'fontCustomInput',
        storageKey: FONT_CUSTOM_INPUT_STORAGE_KEY,
        defaultValue: '',
        codec: SETTING_CODECS.string,
        normalizeWrite: (v) => String(v || '').trim()
    })
};

function getActiveColorBucket() {
    const paletteId = settings.themePalette.read();
    if (paletteId !== 'default') {
        return { id: paletteId, label: getThemePaletteDef(paletteId).label };
    }
    let scheme = document.documentElement.getAttribute('data-virgo-scheme') || runtime?.getState?.()?.scheme || '';
    if (!scheme) {
        try {
            scheme = window.localStorage.getItem('virgo-color-scheme') || 'dark';
        } catch {
            scheme = 'dark';
        }
    }
    const isLight = scheme === 'light' ||
        (scheme === 'system' && Boolean(window.matchMedia?.('(prefers-color-scheme: light)')?.matches));
    return isLight
        ? { id: 'default-light', label: '晴空冰雾（浅色）' }
        : { id: 'default-dark', label: '暮夜灰（深色）' };
}

function getChatColorTarget() {
    return document.getElementById('chat');
}

function cancelPendingColorPreview() {
    if (colorPreviewRaf) {
        window.cancelAnimationFrame(colorPreviewRaf);
        colorPreviewRaf = 0;
    }
    if (colorChatPaintTimer) {
        window.clearTimeout(colorChatPaintTimer);
        colorChatPaintTimer = 0;
    }
    if (colorCommitTimer) {
        window.clearTimeout(colorCommitTimer);
        colorCommitTimer = 0;
    }
    pendingColorPreview = null;
}

function commitBucketColor(bucketId, channelKey, hexOrEmpty, persistToHost = true) {
    if (!VALID_COLOR_BUCKETS.has(bucketId)) return;
    const current = normalizeCustomTextColors(settings.customTextColors.read());
    const nextBucket = { ...(current[bucketId] || {}) };
    const cleanHex = normalizeHexColor(hexOrEmpty);
    if (cleanHex) {
        nextBucket[channelKey] = cleanHex;
    } else {
        delete nextBucket[channelKey];
    }
    if (Object.keys(nextBucket).length > 0) {
        current[bucketId] = nextBucket;
    } else {
        delete current[bucketId];
    }
    settings.customTextColors.write(current, persistToHost);
}

function flushPendingColorPreview(syncAfter = true) {
    const pending = pendingColorPreview;
    cancelPendingColorPreview();
    if (!pending) return;
    commitBucketColor(pending.bucketId, pending.channelKey, pending.hex, true);
    if (syncAfter) syncCustomTextColors();
}

function paintPendingChatColor() {
    const pending = pendingColorPreview;
    if (!pending || !enabled) return;
    const chatStyle = getChatColorTarget()?.style;
    if (chatStyle) {
        chatStyle.setProperty(pending.cssVar, pending.hex);
    }
    lastChatColorPaintAt = performance.now();
}

function clearCustomTextColorVars() {
    const chatStyle = getChatColorTarget()?.style;
    const rootStyle = document.documentElement.style;
    for (const ch of TEXT_COLOR_CHANNELS) {
        chatStyle?.removeProperty(ch.cssVar);
        rootStyle.removeProperty(ch.cssVar);
    }
}

function renderCustomTextColorsUI() {
    const panel = document.getElementById('virgo_ui_text_colors_panel');
    const badge = document.getElementById('virgo_ui_text_colors_badge');
    const scopeEl = document.getElementById('virgo_ui_text_colors_scope');
    const resetBtn = document.getElementById('virgo_ui_text_colors_reset');
    const pickerEl = document.getElementById('virgo_ui_color_picker');
    if (!panel) return;

    const bucket = getActiveColorBucket();
    const allColors = settings.customTextColors.read();
    const bucketColors = allColors[bucket.id] || {};
    const customCount = TEXT_COLOR_CHANNELS.reduce((n, ch) => n + (bucketColors[ch.key] ? 1 : 0), 0);

    if (badge) {
        badge.textContent = customCount > 0 ? `已自定 ${customCount} 项` : '';
        badge.hidden = customCount === 0;
    }
    if (panel.hidden) {
        if (pickerEl) pickerEl.hidden = true;
        return;
    }

    if (scopeEl) scopeEl.textContent = `仅作用于当前配色：${bucket.label}`;
    if (resetBtn) resetBtn.hidden = customCount === 0;

    let rootCs = null;
    let activeHex = '';
    for (const ch of TEXT_COLOR_CHANNELS) {
        const item = panel.querySelector(`.virgo-color-item[data-channel="${ch.key}"]`);
        if (!item) continue;
        const customHex = bucketColors[ch.key] || '';
        const isCustom = Boolean(customHex);
        const isEditing = activeColorChannel === ch.key;
        let displayHex = customHex;
        if (!displayHex) {
            if (!rootCs) rootCs = window.getComputedStyle(document.documentElement);
            displayHex = cssColorToHex(rootCs.getPropertyValue(ch.fallbackVar));
        }
        if (isEditing) activeHex = displayHex;
        item.dataset.custom = isCustom ? '1' : '0';
        item.dataset.editing = isEditing ? '1' : '0';
        const dot = item.querySelector('.virgo-color-dot');
        const btn = item.querySelector('.virgo-color-swatch-btn');
        const clearBtn = item.querySelector('.virgo-color-clear');
        if (dot) dot.style.backgroundColor = displayHex;
        if (btn) btn.setAttribute('aria-pressed', isEditing ? 'true' : 'false');
        if (clearBtn) clearBtn.hidden = !isCustom;
    }

    if (pickerEl) {
        const activeDef = activeColorChannel ? TEXT_COLOR_CHANNEL_MAP.get(activeColorChannel) : null;
        if (activeDef && inlineColorPicker) {
            pickerEl.hidden = false;
            inlineColorPicker.setColor(activeHex, activeDef.label);
        } else {
            pickerEl.hidden = true;
        }
    }
}

function syncCustomTextColors() {
    if (!enabled) {
        cancelPendingColorPreview();
        clearCustomTextColorVars();
        renderCustomTextColorsUI();
        return;
    }
    const bucket = getActiveColorBucket();
    if (pendingColorPreview && pendingColorPreview.bucketId !== bucket.id) {
        flushPendingColorPreview(false);
    }
    const allColors = settings.customTextColors.read();
    const bucketColors = allColors[bucket.id] || {};
    const chatStyle = getChatColorTarget()?.style;
    if (chatStyle) {
        for (const ch of TEXT_COLOR_CHANNELS) {
            const hex = bucketColors[ch.key];
            if (hex) {
                chatStyle.setProperty(ch.cssVar, hex);
            } else {
                chatStyle.removeProperty(ch.cssVar);
            }
        }
    }
    renderCustomTextColorsUI();
}

function previewActiveBucketColor(channelKey, hexOrEmpty, swatchRefs = null) {
    const ch = TEXT_COLOR_CHANNEL_MAP.get(channelKey);
    const cleanHex = normalizeHexColor(hexOrEmpty);
    if (!ch || !cleanHex) return;

    const bucket = getActiveColorBucket();
    if (pendingColorPreview && (pendingColorPreview.bucketId !== bucket.id || pendingColorPreview.channelKey !== channelKey)) {
        flushPendingColorPreview(false);
    }
    pendingColorPreview = {
        bucketId: bucket.id,
        channelKey,
        cssVar: ch.cssVar,
        hex: cleanHex
    };

    // 1. 拖动期间仅在 rAF 内极轻更新当前色点（零 getComputedStyle、零 localStorage 同步写盘）
    if (!colorPreviewRaf) {
        colorPreviewRaf = window.requestAnimationFrame(() => {
            colorPreviewRaf = 0;
            const pending = pendingColorPreview;
            if (!pending) return;
            if (swatchRefs?.dot) {
                swatchRefs.dot.style.backgroundColor = pending.hex;
            }
            if (swatchRefs?.item && swatchRefs.item.dataset.custom !== '1') {
                swatchRefs.item.dataset.custom = '1';
                if (swatchRefs.clearBtn) swatchRefs.clearBtn.hidden = false;
                const savedBucket = settings.customTextColors.read()[pending.bucketId] || {};
                const nextCount = TEXT_COLOR_CHANNELS.reduce(
                    (n, c) => n + (c.key === pending.channelKey || savedBucket[c.key] ? 1 : 0),
                    0
                );
                const badge = document.getElementById('virgo_ui_text_colors_badge');
                const resetBtn = document.getElementById('virgo_ui_text_colors_reset');
                if (badge) {
                    badge.textContent = `已自定 ${nextCount} 项`;
                    badge.hidden = false;
                }
                if (resetBtn) resetBtn.hidden = false;
            }
        });
    }

    // 2. 节流刷新 #chat 局部自定义变量（直接点击 0ms 即刻生效，连续拖动 ~80ms 限流避免全屏重排与毛玻璃重绘堆积）
    if (enabled) {
        const now = performance.now();
        const elapsed = now - lastChatColorPaintAt;
        if (elapsed >= 80) {
            if (colorChatPaintTimer) {
                window.clearTimeout(colorChatPaintTimer);
                colorChatPaintTimer = 0;
            }
            paintPendingChatColor();
        } else if (!colorChatPaintTimer) {
            colorChatPaintTimer = window.setTimeout(() => {
                colorChatPaintTimer = 0;
                paintPendingChatColor();
            }, 80 - elapsed);
        }
    }

    // 3. 停手尾防抖落盘（兜底部分移动端 WebView 关闭取色器时不派发 change 的情况）
    if (colorCommitTimer) window.clearTimeout(colorCommitTimer);
    colorCommitTimer = window.setTimeout(() => {
        colorCommitTimer = 0;
        flushPendingColorPreview(true);
    }, 220);
}

function updateActiveBucketColor(channelKey, hexOrEmpty, persistToHost = true) {
    const bucket = getActiveColorBucket();
    if (pendingColorPreview && (pendingColorPreview.bucketId !== bucket.id || pendingColorPreview.channelKey !== channelKey)) {
        flushPendingColorPreview(false);
    } else {
        cancelPendingColorPreview();
    }
    commitBucketColor(bucket.id, channelKey, hexOrEmpty, persistToHost);
    syncCustomTextColors();
}

function resetActiveBucketColors() {
    cancelPendingColorPreview();
    const bucket = getActiveColorBucket();
    const current = normalizeCustomTextColors(settings.customTextColors.read());
    if (!Object.hasOwn(current, bucket.id)) {
        syncCustomTextColors();
        return;
    }
    delete current[bucket.id];
    settings.customTextColors.write(current, true);
    syncCustomTextColors();
}

function syncTranslucentBg() {
    const root = document.documentElement;
    const wasTranslucent = root.getAttribute('data-virgo-bg-translucent') === '1';
    if (!enabled || !settings.translucentBg.read()) {
        root.removeAttribute('data-virgo-bg-translucent');
        root.style.removeProperty('--virgo-bg-mask-pct');
        root.style.removeProperty('--virgo-bg-mask-opacity');
        if (wasTranslucent) notifyHostBackdrop();
        return;
    }
    const transparency = settings.bgTransparency.read();
    const maskPct = 100 - transparency;
    const maskOpacity = String(Math.round(maskPct) / 100);
    root.setAttribute('data-virgo-bg-translucent', '1');
    root.style.setProperty('--virgo-bg-mask-pct', `${maskPct}%`);
    root.style.setProperty('--virgo-bg-mask-opacity', maskOpacity);
    if (!wasTranslucent) notifyHostBackdrop();
}

function cancelEdgeRailLoad() {
    edgeRailLoadSeq++;
    edgeRailLoadingSeq = 0;
}

function destroyUpdater({ resetUi = false } = {}) {
    updaterLoadSeq++;
    updaterLoadingSeq = 0;
    updaterController?.destroy?.();
    updaterController = null;
    if (resetUi) {
        const btn = document.getElementById('virgo_ui_update_btn');
        const icon = btn?.querySelector('i');
        const label = btn?.querySelector('.virgo-update-label');
        const status = document.getElementById('virgo_ui_update_status');
        if (btn) {
            btn.dataset.state = 'idle';
            btn.disabled = false;
        }
        if (label) label.textContent = '检查更新';
        if (icon) icon.className = 'fa-solid fa-arrows-rotate';
        if (status) {
            status.textContent = '';
            status.hidden = true;
            status.removeAttribute('data-tone');
        }
    }
}

function syncEdgeRail() {
    if (enabled && settings.edgeRailEnabled.read()) {
        if (edgeRailManager) {
            edgeRailManager.refresh();
            return;
        }
        if (edgeRailFactory) {
            try {
                edgeRailManager = edgeRailFactory();
                edgeRailManager?.refresh({ restartRebind: true });
            } catch (err) {
                console.error('[Virgo UI] 初始化侧边微光轨失败:', err);
            }
            return;
        }
        if (edgeRailLoadingSeq === edgeRailLoadSeq && edgeRailLoadingSeq !== 0) {
            return;
        }
        const seq = ++edgeRailLoadSeq;
        edgeRailLoadingSeq = seq;
        import('./core/storage-box.js')
            .then((mod) => {
                if (edgeRailLoadingSeq === seq) edgeRailLoadingSeq = 0;
                if (typeof mod?.createEdgeRailManager !== 'function') {
                    throw new Error('createEdgeRailManager export missing');
                }
                edgeRailFactory = mod.createEdgeRailManager;
                if (seq !== edgeRailLoadSeq || !enabled || !settings.edgeRailEnabled.read() || edgeRailManager) {
                    return;
                }
                edgeRailManager = edgeRailFactory();
                edgeRailManager?.refresh({ restartRebind: true });
            })
            .catch((err) => {
                if (edgeRailLoadingSeq === seq) edgeRailLoadingSeq = 0;
                console.error('[Virgo UI] 加载侧边微光轨模块失败:', err);
            });
    } else {
        cancelEdgeRailLoad();
        if (edgeRailManager) {
            edgeRailManager.destroy();
            edgeRailManager = null;
        }
    }
}

function renderFontStatusUI() {
    const statusEl = document.getElementById('virgo_ui_font_status');
    const localPill = document.getElementById('virgo_ui_font_local_pill');
    const localName = document.getElementById('virgo_ui_font_local_name');
    const meta = lastFontStatus.localMeta;
    if (localPill && localName) {
        if (meta?.name) {
            localName.textContent = meta.name;
            localName.title = meta.name;
            localPill.hidden = false;
        } else {
            localPill.hidden = true;
            localName.textContent = '';
        }
    }
    if (statusEl) {
        if (lastFontStatus.text && settings.fontPreset.read() === 'custom') {
            statusEl.textContent = lastFontStatus.text;
            statusEl.dataset.tone = lastFontStatus.tone || 'muted';
            statusEl.hidden = false;
        } else {
            statusEl.textContent = '';
            statusEl.hidden = true;
        }
    }
}

function ensureFontManager() {
    if (!fontManager) {
        fontManager = createFontManager({
            onStatusChange: (status) => {
                lastFontStatus = status || { text: '', tone: 'muted', localMeta: null };
                renderFontStatusUI();
            }
        });
    }
    return fontManager;
}

function applyFonts(force = false) {
    if (!enabled) return;
    void ensureFontManager().apply({
        preset: settings.fontPreset.read(),
        scope: settings.fontScope.read(),
        customInput: settings.fontCustomInput.read(),
        force
    });
}

function mountFontStylesheets() {
    applyFonts(false);
}

function unmountFontStylesheets(removeNode = false) {
    fontManager?.unmount(removeNode);
}

function getVersionedStylesheetHref() {
    const url = new URL('styles/virgo.css', BASE_URL);
    url.searchParams.set('v', VERSION);
    return url.href;
}

function isVirgoStylesheetLink(link) {
    if (!(link instanceof HTMLLinkElement)) return false;
    if (link.id === STYLE_LINK_ID) return true;
    if (link.rel !== 'stylesheet') return false;
    const rawHref = link.getAttribute('href') || link.href || '';
    if (!rawHref) return false;
    try {
        const url = new URL(rawHref, window.location.href);
        return url.pathname === STYLE_PATHNAME || /\/styles\/virgo\.css$/i.test(url.pathname);
    } catch {
        return false;
    }
}

function hasCurrentStylesheetVersion(link) {
    if (!(link instanceof HTMLLinkElement)) return false;
    const rawHref = link.getAttribute('href') || link.href || '';
    if (!rawHref) return false;
    try {
        const url = new URL(rawHref, window.location.href);
        return url.searchParams.get('v') === VERSION;
    } catch {
        return false;
    }
}

function readActiveCssVersion() {
    try {
        const raw = window.getComputedStyle(document.documentElement).getPropertyValue('--v-css-version');
        return String(raw || '').trim().replace(/^["']|["']$/g, '');
    } catch {
        return '';
    }
}

function findAllStylesheetLinks() {
    const found = [];
    const seen = new Set();
    const byId = document.getElementById(STYLE_LINK_ID);
    if (byId instanceof HTMLLinkElement) {
        byId.dataset.virgoStyle = '1';
        byId.dataset.virgoManagedCss = '1';
        found.push(byId);
        seen.add(byId);
    }
    const links = document.querySelectorAll('head link[rel="stylesheet"]');
    for (const link of links) {
        if (seen.has(link) || !isVirgoStylesheetLink(link)) continue;
        link.dataset.virgoStyle = '1';
        if (link.id !== STYLE_LINK_ID && link.dataset.virgoManagedCss !== '1') {
            link.dataset.virgoHostCss = '1';
        }
        found.push(link);
        seen.add(link);
    }
    return found;
}

function findStylesheetLink() {
    const links = findAllStylesheetLinks();
    if (!links.length) return null;
    return (
        links.find((link) => link.id === STYLE_LINK_ID && hasCurrentStylesheetVersion(link)) ||
        links.find((link) => hasCurrentStylesheetVersion(link)) ||
        links.find((link) => link.id === STYLE_LINK_ID) ||
        links[0]
    );
}

function clearPendingStyleSwap() {
    const cleanup = pendingStyleSwapCleanup;
    pendingStyleSwapCleanup = null;
    cleanup?.();
}

function setStylesheetEnabled(link, on) {
    if (!(link instanceof HTMLLinkElement)) return;
    if (on) {
        if (link.disabled) link.disabled = false;
        if (link.sheet) link.sheet.disabled = false;
    } else if (link.sheet) {
        link.sheet.disabled = true;
    } else {
        link.disabled = true;
    }
}

function retireStaleStylesheetLinks(staleLinks) {
    for (const stale of staleLinks) {
        if (!(stale instanceof HTMLLinkElement)) continue;
        if (stale.sheet) stale.sheet.disabled = true;
        stale.disabled = true;
        delete stale.dataset.virgoLoaded;
        if (stale.dataset.virgoHostCss !== '1') {
            stale.remove();
        }
    }
}

function createVersionedStylesheetLink(anchorLink = null) {
    const link = document.createElement('link');
    link.id = STYLE_LINK_ID;
    link.rel = 'stylesheet';
    link.dataset.virgoStyle = '1';
    link.dataset.virgoManagedCss = '1';
    link.href = getVersionedStylesheetHref();
    if (anchorLink && anchorLink.parentNode === document.head) {
        anchorLink.after(link);
    } else {
        document.head.appendChild(link);
    }
    return link;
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
    clearPendingStyleSwap();
    document.documentElement.setAttribute('data-virgo-active', '1');
    const existingLinks = findAllStylesheetLinks();
    const currentLink = findStylesheetLink();
    let entrancePlayed = false;

    const triggerEntranceOnce = () => {
        if (entrancePlayed || !enabled) return;
        entrancePlayed = true;
        playEntranceFade();
    };

    const onStyleReady = () => {
        if (!enabled) return;
        triggerEntranceOnce();
        runtime?.refresh();
        welcomeManager?.refresh();
        composerManager?.refresh();
        edgeRailManager?.refresh({ restartRebind: true });
        syncCustomTextColors();
        notifyHostBackdrop();
    };

    const bindPendingLoad = (targetLink, staleLinks = [], { removeOnAbort = false, fallbackLink = null } = {}) => {
        const detach = () => {
            targetLink.removeEventListener('load', onLoad);
            targetLink.removeEventListener('error', onError);
        };
        const onLoad = () => {
            if (pendingStyleSwapCleanup === cancelPending) pendingStyleSwapCleanup = null;
            detach();
            targetLink.dataset.virgoLoaded = '1';
            if (!enabled) {
                setStylesheetEnabled(targetLink, false);
                retireStaleStylesheetLinks(staleLinks);
                return;
            }
            setStylesheetEnabled(targetLink, true);
            retireStaleStylesheetLinks(staleLinks);
            onStyleReady();
        };
        const onError = () => {
            if (pendingStyleSwapCleanup === cancelPending) pendingStyleSwapCleanup = null;
            detach();
            if (targetLink.dataset.virgoLoaded !== '1' && targetLink.dataset.virgoHostCss !== '1') {
                targetLink.remove();
            }
            if (!enabled || !fallbackLink) return;
            if (fallbackLink.sheet) {
                onStyleReady();
            } else {
                const onFallbackLoad = () => {
                    if (pendingStyleSwapCleanup === cancelFallback) pendingStyleSwapCleanup = null;
                    if (enabled) onStyleReady();
                };
                const cancelFallback = () => fallbackLink.removeEventListener('load', onFallbackLoad);
                pendingStyleSwapCleanup = cancelFallback;
                fallbackLink.addEventListener('load', onFallbackLoad, { once: true });
            }
        };
        const cancelPending = () => {
            detach();
            if (removeOnAbort && targetLink.dataset.virgoLoaded !== '1' && !targetLink.sheet) {
                targetLink.remove();
            }
        };
        pendingStyleSwapCleanup = cancelPending;
        targetLink.addEventListener('load', onLoad, { once: true });
        targetLink.addEventListener('error', onError, { once: true });
    };

    const swapToVersionedLink = (fallbackLink, staleLinks) => {
        for (const stale of staleLinks) {
            if (stale.id === STYLE_LINK_ID) {
                stale.removeAttribute('id');
            }
            if (stale === fallbackLink) {
                setStylesheetEnabled(stale, true);
                if (stale.sheet) {
                    triggerEntranceOnce();
                }
            } else {
                setStylesheetEnabled(stale, false);
            }
        }
        const freshLink = createVersionedStylesheetLink(fallbackLink);
        setStylesheetEnabled(freshLink, true);
        bindPendingLoad(freshLink, staleLinks, { removeOnAbort: true, fallbackLink });
    };

    if (!currentLink) {
        const freshLink = createVersionedStylesheetLink();
        setStylesheetEnabled(freshLink, true);
        bindPendingLoad(freshLink, [], { removeOnAbort: true });
    } else if (hasCurrentStylesheetVersion(currentLink)) {
        currentLink.dataset.virgoStyle = '1';
        setStylesheetEnabled(currentLink, true);
        const staleLinks = existingLinks.filter((link) => link !== currentLink);
        if (currentLink.sheet) {
            currentLink.dataset.virgoLoaded = '1';
            retireStaleStylesheetLinks(staleLinks);
            triggerEntranceOnce();
        } else {
            let fallbackLink = null;
            for (const stale of staleLinks) {
                setStylesheetEnabled(stale, true);
                if (!fallbackLink) fallbackLink = stale;
                if (stale.sheet) {
                    triggerEntranceOnce();
                }
            }
            bindPendingLoad(currentLink, staleLinks, { removeOnAbort: false, fallbackLink });
        }
    } else {
        // 宿主预注入或旧版 <link> 缺失/不匹配 ?v=${VERSION}：
        // 先确保 data-virgo-active="1" 且 currentLink 已启用，通过 CSS 变量指纹 --v-css-version 判断是否已是当前版本；
        // 版本一致则直接复用宿主预载样式表（零二次请求与重解析）；不一致才保留旧表无闪热替换 ?v=${VERSION}。
        const otherLinks = existingLinks.filter((link) => link !== currentLink);
        for (const other of otherLinks) {
            setStylesheetEnabled(other, false);
        }
        setStylesheetEnabled(currentLink, true);

        if (currentLink.sheet) {
            if (readActiveCssVersion() === VERSION) {
                currentLink.dataset.virgoLoaded = '1';
                retireStaleStylesheetLinks(otherLinks);
                triggerEntranceOnce();
            } else {
                swapToVersionedLink(currentLink, existingLinks.slice());
            }
        } else {
            // 宿主 <link> 尚在加载中：等待 load 后再验指纹，不匹配才热替换；加载失败则兜底挂载受管 ?v=${VERSION}
            const detachHostWait = () => {
                currentLink.removeEventListener('load', onHostLoad);
                currentLink.removeEventListener('error', onHostError);
            };
            const onHostLoad = () => {
                if (pendingStyleSwapCleanup === cancelHostWait) pendingStyleSwapCleanup = null;
                detachHostWait();
                if (!enabled) {
                    setStylesheetEnabled(currentLink, false);
                    return;
                }
                document.documentElement.setAttribute('data-virgo-active', '1');
                setStylesheetEnabled(currentLink, true);
                if (readActiveCssVersion() === VERSION) {
                    currentLink.dataset.virgoLoaded = '1';
                    retireStaleStylesheetLinks(otherLinks);
                    onStyleReady();
                } else {
                    swapToVersionedLink(currentLink, existingLinks.slice());
                }
            };
            const onHostError = () => {
                if (pendingStyleSwapCleanup === cancelHostWait) pendingStyleSwapCleanup = null;
                detachHostWait();
                if (!enabled) return;
                swapToVersionedLink(null, existingLinks.slice());
            };
            const cancelHostWait = () => {
                detachHostWait();
            };
            pendingStyleSwapCleanup = cancelHostWait;
            currentLink.addEventListener('load', onHostLoad, { once: true });
            currentLink.addEventListener('error', onHostError, { once: true });
        }
    }

    mountFontStylesheets();
}

function unmountStylesheet(removeNode = false) {
    clearPendingStyleSwap();
    clearEntranceFade();
    document.documentElement.removeAttribute('data-virgo-active');
    document.documentElement.removeAttribute('data-virgo-palette');
    clearCustomTextColorVars();
    unmountFontStylesheets(removeNode);
    const links = findAllStylesheetLinks();
    for (const link of links) {
        if (removeNode) {
            if (link.sheet) link.sheet.disabled = true;
            link.disabled = true;
            delete link.dataset.virgoLoaded;
            if (link.dataset.virgoHostCss !== '1') {
                link.remove();
            }
        } else {
            setStylesheetEnabled(link, false);
        }
    }
}

function syncCustomCssIsolation() {
    if (!enabled) return;
    setCustomStyleIsolated(!settings.allowCustomCss.read());
}

function enableVirgo() {
    if (enabled || isClassicEscape()) return;
    enabled = true;
    try {
        mountStylesheet();
        mountIsolation({ isolateCustomStyle: !settings.allowCustomCss.read() });
        syncTranslucentBg();
        runtime = createVirgoRuntime({
            onBackdropChange: notifyHostBackdrop,
            initialPalette: getThemePaletteDef(settings.themePalette.read()),
            onPaletteResetToDefault: () => {
                settings.themePalette.write('default');
                const sel = document.getElementById('virgo_ui_theme_palette');
                if (sel) sel.value = 'default';
            },
            onThemeChange: () => {
                syncCustomTextColors();
            }
        });
        syncCustomTextColors();
        welcomeManager = createWelcomeManager({
            onBackdropChange: () => {
                notifyHostBackdrop();
                const enteringChat = document.documentElement.getAttribute('data-virgo-welcome') !== '1';
                edgeRailManager?.refresh({ restartRebind: enteringChat });
            }
        });
        composerManager = createComposerManager();
        syncEdgeRail();
        notifyHostBackdrop();
    } catch (err) {
        console.error('[Virgo UI] 启用失败，已自动回滚还原:', err);
        disableVirgo();
    }
}

function disableVirgo({ notifyBackdrop = true } = {}) {
    cancelEdgeRailLoad();
    if (!enabled) return false;
    enabled = false;
    const steps = [
        cancelPendingColorPreview,
        syncTranslucentBg,
        clearCustomTextColorVars,
        () => { const m = edgeRailManager; edgeRailManager = null; m?.destroy(); },
        () => { const m = composerManager; composerManager = null; m?.destroy(); },
        () => { const m = welcomeManager; welcomeManager = null; m?.destroy(); },
        () => { const m = runtime; runtime = null; m?.destroy(); },
        unmountStylesheet,
        unmountIsolation,
        ...(notifyBackdrop ? [notifyHostBackdrop] : [])
    ];
    for (const step of steps) {
        try {
            step();
        } catch (err) {
            console.error('[Virgo UI] 卸载子步骤失败，已继续清理其余状态:', err);
        }
    }
    return true;
}

function syncVirgo() {
    if (!isClassicEscape() && settings.enabled.read()) {
        enableVirgo();
    } else {
        disableVirgo();
        unmountStylesheet();
    }
}

function getExtensionFolderName() {
    const parts = BASE_URL.pathname.split('/').filter(Boolean);
    const raw = parts[parts.length - 1] || '';
    try {
        return decodeURIComponent(raw);
    } catch {
        return raw;
    }
}

function isHostExtensionDisabled() {
    const list = getContext()?.extensionSettings?.disabledExtensions;
    if (!Array.isArray(list) || !list.length) return false;
    const folder = getExtensionFolderName();
    if (!folder) return false;
    return list.includes(`third-party/${folder}`) || list.includes(folder);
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
            <b>Virgo UI <small class="virgo-card-version" style="font-weight:400;opacity:0.62;margin-left:4px;">v${VERSION}</small></b>
            <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
        </div>
        <div class="inline-drawer-content">
            <div class="virgo-card-top-row" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                <label class="checkbox_label" for="virgo_ui_enable_checkbox" style="display:flex;align-items:center;gap:8px;cursor:pointer;margin:0;">
                    <input id="virgo_ui_enable_checkbox" type="checkbox" ${settings.enabled.read() ? 'checked' : ''} />
                    <span>启用 Virgo UI</span>
                </label>
                <button type="button" id="virgo_ui_update_btn" class="menu_button virgo-update-btn" data-state="idle">
                    <i class="fa-solid fa-arrows-rotate" aria-hidden="true"></i>
                    <span class="virgo-update-label">检查更新</span>
                </button>
            </div>
            <div id="virgo_ui_update_status" class="virgo-update-status" role="status" aria-live="polite" hidden></div>
            <div class="virgo-card-bg-row">
                <label class="checkbox_label" for="virgo_ui_bg_translucent" style="display:flex;align-items:center;gap:8px;cursor:pointer;margin:0;">
                    <input id="virgo_ui_bg_translucent" type="checkbox" ${settings.translucentBg.read() ? 'checked' : ''} />
                    <span>透显聊天背景壁纸</span>
                </label>
            </div>
            <div id="virgo_ui_bg_opacity_row" class="virgo-card-slider-row" ${settings.translucentBg.read() ? '' : 'hidden'}>
                <label class="virgo-card-slider-label" for="virgo_ui_bg_transparency">背景透明度</label>
                <input id="virgo_ui_bg_transparency" type="range" min="0" max="100" step="1" value="${settings.bgTransparency.read()}" />
                <span id="virgo_ui_bg_transparency_val" class="virgo-card-slider-val">${settings.bgTransparency.read()}%</span>
            </div>
            <div class="virgo-card-bg-row virgo-card-rail-row">
                <label class="checkbox_label" for="virgo_ui_edge_rail" style="display:flex;align-items:center;gap:8px;cursor:pointer;margin:0;">
                    <input id="virgo_ui_edge_rail" type="checkbox" ${settings.edgeRailEnabled.read() ? 'checked' : ''} />
                    <span>侧边微光轨（悬浮窗收纳）</span>
                </label>
            </div>
            <div class="virgo-card-palette-section">
                <div class="virgo-card-font-row">
                    <label class="virgo-card-field-label" for="virgo_ui_theme_palette">主题配色</label>
                    <select id="virgo_ui_theme_palette">
                        ${THEME_PALETTES.map(p => `<option value="${p.id}"${settings.themePalette.read() === p.id ? ' selected' : ''}>${p.label}</option>`).join('')}
                    </select>
                </div>
                <div class="virgo-text-colors-wrap">
                    <button type="button" id="virgo_ui_text_colors_toggle" class="virgo-text-colors-toggle" aria-expanded="false" aria-controls="virgo_ui_text_colors_panel">
                        <span class="virgo-text-colors-title">自定义正文色</span>
                        <span class="virgo-text-colors-toggle-right">
                            <span id="virgo_ui_text_colors_badge" class="virgo-text-colors-badge" hidden></span>
                            <span class="virgo-text-colors-chevron" aria-hidden="true"></span>
                        </span>
                    </button>
                    <div id="virgo_ui_text_colors_panel" class="virgo-text-colors-panel" hidden>
                        <div class="virgo-text-colors-head">
                            <span id="virgo_ui_text_colors_scope" class="virgo-text-colors-scope"></span>
                            <button type="button" id="virgo_ui_text_colors_reset" class="virgo-text-colors-reset" hidden>恢复默认</button>
                        </div>
                        <div class="virgo-text-colors-grid">
                            ${TEXT_COLOR_CHANNELS.map(ch => `
                                <div class="virgo-color-item" data-channel="${ch.key}" data-custom="0" data-editing="0">
                                    <div class="virgo-color-swatch-box">
                                        <button type="button" class="virgo-color-swatch-btn" data-channel="${ch.key}" title="调整「${ch.label}」颜色" aria-label="调整${ch.label}颜色" aria-pressed="false">
                                            <span class="virgo-color-dot"></span>
                                        </button>
                                        <button type="button" class="virgo-color-clear" data-channel="${ch.key}" title="恢复「${ch.label}」默认色" aria-label="恢复${ch.label}默认色" hidden>×</button>
                                    </div>
                                    <span class="virgo-color-label">${ch.label}</span>
                                </div>`).join('')}
                        </div>
                        <div id="virgo_ui_color_picker" class="virgo-cp" hidden></div>
                    </div>
                </div>
            </div>
            <div class="virgo-card-font-section">
                <div class="virgo-card-font-row">
                    <label class="virgo-card-field-label" for="virgo_ui_font_preset">阅读字体</label>
                    <select id="virgo_ui_font_preset">
                        ${FONT_PRESETS.map(p => `<option value="${p.id}"${settings.fontPreset.read() === p.id ? ' selected' : ''}>${p.label}</option>`).join('')}
                    </select>
                </div>
                <div id="virgo_ui_font_scope_row" class="virgo-card-font-subrow" ${['wenkai', 'serif', 'custom'].includes(settings.fontPreset.read()) ? '' : 'hidden'}>
                    <label class="checkbox_label" for="virgo_ui_font_reading_only" style="display:flex;align-items:center;gap:8px;cursor:pointer;margin:0;">
                        <input id="virgo_ui_font_reading_only" type="checkbox" ${settings.fontScope.read() !== 'global' ? 'checked' : ''} />
                        <span>仅替换聊天正文（保持界面整齐）</span>
                    </label>
                </div>
                <div id="virgo_ui_font_custom_box" class="virgo-card-font-custom" ${settings.fontPreset.read() === 'custom' ? '' : 'hidden'}>
                    <div class="virgo-font-upload-row">
                        <input id="virgo_ui_font_file" type="file" hidden accept=".ttf,.otf,.woff,.woff2,.ttc,font/ttf,font/otf,font/woff,font/woff2,application/x-font-ttf,application/x-font-opentype,application/font-woff,application/font-woff2,application/octet-stream" />
                        <button type="button" id="virgo_ui_font_upload_btn" class="menu_button virgo-font-btn">
                            <i class="fa-solid fa-upload" aria-hidden="true"></i>
                            <span>导入本地字体</span>
                        </button>
                        <div id="virgo_ui_font_local_pill" class="virgo-font-local-pill" hidden>
                            <span id="virgo_ui_font_local_name" class="virgo-font-local-name"></span>
                            <button type="button" id="virgo_ui_font_remove_btn" class="virgo-font-remove-btn" title="移除本地字体" aria-label="移除本地字体">×</button>
                        </div>
                    </div>
                    <div class="virgo-font-input-row">
                        <input id="virgo_ui_font_custom_input" type="text" placeholder="字体名 / 在线 CSS 链接" autocomplete="off" />
                        <button type="button" id="virgo_ui_font_apply_btn" class="menu_button virgo-font-btn">应用</button>
                    </div>
                    <div id="virgo_ui_font_status" class="virgo-font-status" role="status" aria-live="polite" hidden></div>
                </div>
            </div>
            <div class="virgo-card-bg-row virgo-card-custom-css-row" style="position:relative;display:flex;align-items:center;gap:4px;">
                <label class="checkbox_label" for="virgo_ui_allow_custom_css" style="display:flex;align-items:center;gap:8px;cursor:pointer;margin:0;">
                    <input id="virgo_ui_allow_custom_css" type="checkbox" ${settings.allowCustomCss.read() ? 'checked' : ''} />
                    <span>允许酒馆自定义 CSS 生效</span>
                </label>
                <button type="button" id="virgo_ui_custom_css_hint_btn" class="virgo-info-btn" aria-label="关于允许酒馆自定义 CSS 的说明" aria-expanded="false" aria-describedby="virgo_ui_custom_css_hint_tip" style="display:inline-flex;align-items:center;justify-content:center;background:transparent;border:none;padding:0;margin:0;cursor:pointer;">
                    <span class="virgo-info-badge" aria-hidden="true" style="display:inline-flex;align-items:center;justify-content:center;width:15px;height:15px;border-radius:999px;border:1px solid currentColor;font-size:10.5px;font-weight:700;line-height:1;">!</span>
                </button>
                <div id="virgo_ui_custom_css_hint_tip" class="virgo-info-tip" role="tooltip" hidden style="position:absolute;left:0;right:0;bottom:calc(100% + 6px);z-index:20;padding:8px 10px;border-radius:10px;background-color:var(--SmartThemeBlurTintColor,rgba(24,25,30,0.94));border:1px solid var(--SmartThemeBorderColor,rgba(255,255,255,0.16));color:var(--SmartThemeBodyColor,inherit);font-size:12px;line-height:1.5;font-weight:400;box-sizing:border-box;box-shadow:0 8px 24px rgba(0,0,0,0.28);">
                    默认关闭以隔离旧 JSON 主题，避免样式冲突；仅在使用原生界面并自行编写微调 CSS 时开启。
                </div>
            </div>
        </div>
    `;
    host.prepend(card);

    const checkbox = card.querySelector('#virgo_ui_enable_checkbox');
    checkbox?.addEventListener('change', () => {
        settings.enabled.write(checkbox.checked);
        syncVirgo();
    });

    const bgCheckbox = card.querySelector('#virgo_ui_bg_translucent');
    const bgSliderRow = card.querySelector('#virgo_ui_bg_opacity_row');
    const bgSlider = card.querySelector('#virgo_ui_bg_transparency');
    const bgVal = card.querySelector('#virgo_ui_bg_transparency_val');

    bgCheckbox?.addEventListener('change', () => {
        const on = bgCheckbox.checked;
        settings.translucentBg.write(on);
        if (bgSliderRow) bgSliderRow.hidden = !on;
        syncTranslucentBg();
    });

    bgSlider?.addEventListener('input', () => {
        const val = settings.bgTransparency.write(bgSlider.value, false);
        if (bgVal) bgVal.textContent = `${val}%`;
        syncTranslucentBg();
    });

    bgSlider?.addEventListener('change', () => {
        const val = settings.bgTransparency.write(bgSlider.value, true);
        if (bgVal) bgVal.textContent = `${val}%`;
        syncTranslucentBg();
    });

    const railCheckbox = card.querySelector('#virgo_ui_edge_rail');
    railCheckbox?.addEventListener('change', () => {
        settings.edgeRailEnabled.write(railCheckbox.checked);
        syncEdgeRail();
    });

    const customCssCheckbox = card.querySelector('#virgo_ui_allow_custom_css');
    customCssCheckbox?.addEventListener('change', () => {
        settings.allowCustomCss.write(customCssCheckbox.checked);
        syncCustomCssIsolation();
    });

    customCssHintCtrl?.destroy?.();
    customCssHintCtrl = null;
    const customCssHintBtn = card.querySelector('#virgo_ui_custom_css_hint_btn');
    const customCssHintTip = card.querySelector('#virgo_ui_custom_css_hint_tip');
    if (customCssHintBtn && customCssHintTip) {
        let pinned = false;
        let hovered = false;
        let focused = false;
        const syncTip = () => {
            const open = pinned || hovered || focused;
            customCssHintTip.hidden = !open;
            customCssHintBtn.classList.toggle('is-open', open);
            customCssHintBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
        };
        const closeTip = () => {
            if (!pinned && !hovered && !focused) return;
            pinned = false;
            hovered = false;
            focused = false;
            syncTip();
        };
        const onEnter = (e) => {
            if (e.pointerType !== 'mouse') return;
            hovered = true;
            syncTip();
        };
        const onLeave = (e) => {
            if (e.pointerType !== 'mouse') return;
            hovered = false;
            syncTip();
        };
        const onFocus = () => {
            focused = true;
            syncTip();
        };
        const onBlur = () => {
            focused = false;
            syncTip();
        };
        const onClick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            pinned = !pinned;
            if (!pinned) {
                hovered = false;
                focused = false;
            }
            syncTip();
        };
        const onDocDown = (e) => {
            if (!pinned && !hovered && !focused) return;
            if (customCssHintBtn.contains(e.target) || customCssHintTip.contains(e.target)) return;
            closeTip();
        };
        const onDocKey = (e) => {
            if (e.key !== 'Escape') return;
            if (e.isComposing || e.keyCode === 229) return;
            closeTip();
        };
        customCssHintBtn.addEventListener('pointerenter', onEnter);
        customCssHintBtn.addEventListener('pointerleave', onLeave);
        customCssHintBtn.addEventListener('focus', onFocus);
        customCssHintBtn.addEventListener('blur', onBlur);
        customCssHintBtn.addEventListener('click', onClick);
        document.addEventListener('pointerdown', onDocDown, true);
        document.addEventListener('keydown', onDocKey);
        customCssHintCtrl = {
            close: closeTip,
            destroy: () => {
                closeTip();
                customCssHintBtn.removeEventListener('pointerenter', onEnter);
                customCssHintBtn.removeEventListener('pointerleave', onLeave);
                customCssHintBtn.removeEventListener('focus', onFocus);
                customCssHintBtn.removeEventListener('blur', onBlur);
                customCssHintBtn.removeEventListener('click', onClick);
                document.removeEventListener('pointerdown', onDocDown, true);
                document.removeEventListener('keydown', onDocKey);
            }
        };
    }

    const paletteSelect = card.querySelector('#virgo_ui_theme_palette');
    paletteSelect?.addEventListener('change', () => {
        flushPendingColorPreview(false);
        const nextPalette = settings.themePalette.write(paletteSelect.value);
        if (enabled) {
            runtime?.setPalette?.(getThemePaletteDef(nextPalette));
        } else {
            renderCustomTextColorsUI();
        }
    });

    const textColorsToggle = card.querySelector('#virgo_ui_text_colors_toggle');
    const textColorsPanel = card.querySelector('#virgo_ui_text_colors_panel');
    const textColorsReset = card.querySelector('#virgo_ui_text_colors_reset');
    const colorPickerHost = card.querySelector('#virgo_ui_color_picker');

    const swatchRefMap = new Map();
    card.querySelectorAll('.virgo-color-item').forEach((item) => {
        const chKey = item.dataset.channel;
        if (!chKey) return;
        swatchRefMap.set(chKey, {
            item,
            dot: item.querySelector('.virgo-color-dot') || null,
            clearBtn: item.querySelector('.virgo-color-clear') || null
        });
    });

    inlineColorPicker?.destroy?.();
    inlineColorPicker = null;
    const ensureInlineColorPicker = () => {
        if (inlineColorPicker) return inlineColorPicker;
        if (!colorPickerHost) return null;
        inlineColorPicker = createInlineColorPicker(colorPickerHost, {
            onInput: (hex) => {
                if (!activeColorChannel) return;
                previewActiveBucketColor(activeColorChannel, hex, swatchRefMap.get(activeColorChannel) || null);
            },
            onCommit: (hex) => {
                if (!activeColorChannel) return;
                updateActiveBucketColor(activeColorChannel, hex, true);
            }
        });
        return inlineColorPicker;
    };

    textColorsToggle?.addEventListener('click', () => {
        if (!textColorsPanel) return;
        flushPendingColorPreview(false);
        const willOpen = textColorsPanel.hidden;
        textColorsPanel.hidden = !willOpen;
        textColorsToggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        if (!willOpen) {
            activeColorChannel = null;
            if (colorPickerHost) colorPickerHost.hidden = true;
        }
        renderCustomTextColorsUI();
    });

    textColorsReset?.addEventListener('click', () => {
        resetActiveBucketColors();
    });

    card.querySelectorAll('.virgo-color-swatch-btn').forEach((btn) => {
        const chKey = btn.dataset.channel;
        if (!chKey) return;
        btn.addEventListener('click', () => {
            flushPendingColorPreview(false);
            activeColorChannel = activeColorChannel === chKey ? null : chKey;
            if (activeColorChannel) ensureInlineColorPicker();
            renderCustomTextColorsUI();
        });
    });

    card.querySelectorAll('.virgo-color-clear').forEach((btn) => {
        const chKey = btn.dataset.channel;
        if (!chKey) return;
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            updateActiveBucketColor(chKey, '', true);
        });
    });

    renderCustomTextColorsUI();

    const fontSelect = card.querySelector('#virgo_ui_font_preset');
    const fontScopeRow = card.querySelector('#virgo_ui_font_scope_row');
    const fontReadingOnly = card.querySelector('#virgo_ui_font_reading_only');
    const fontCustomBox = card.querySelector('#virgo_ui_font_custom_box');
    const fontFileInput = card.querySelector('#virgo_ui_font_file');
    const fontUploadBtn = card.querySelector('#virgo_ui_font_upload_btn');
    const fontRemoveBtn = card.querySelector('#virgo_ui_font_remove_btn');
    const fontCustomInput = card.querySelector('#virgo_ui_font_custom_input');
    const fontApplyBtn = card.querySelector('#virgo_ui_font_apply_btn');

    if (fontCustomInput) {
        fontCustomInput.value = settings.fontCustomInput.read();
    }

    const syncFontVisibility = (preset) => {
        const def = FONT_PRESETS.find(p => p.id === preset);
        if (fontScopeRow) fontScopeRow.hidden = !def?.supportsScope;
        if (fontCustomBox) fontCustomBox.hidden = preset !== 'custom';
        renderFontStatusUI();
    };

    fontSelect?.addEventListener('change', () => {
        const nextPreset = settings.fontPreset.write(fontSelect.value);
        syncFontVisibility(nextPreset);
        applyFonts(true);
    });

    fontReadingOnly?.addEventListener('change', () => {
        settings.fontScope.write(fontReadingOnly.checked ? 'reading' : 'global');
        applyFonts(true);
    });

    const commitCustomFontInput = () => {
        const val = fontCustomInput?.value ?? '';
        settings.fontCustomInput.write(val);
        if (settings.fontPreset.read() !== 'custom') {
            settings.fontPreset.write('custom');
            if (fontSelect) fontSelect.value = 'custom';
            syncFontVisibility('custom');
        }
        applyFonts(true);
    };

    fontApplyBtn?.addEventListener('click', commitCustomFontInput);
    fontCustomInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            commitCustomFontInput();
        }
    });

    fontUploadBtn?.addEventListener('click', () => {
        if (fontFileInput) {
            fontFileInput.value = '';
            fontFileInput.click();
        }
    });

    fontFileInput?.addEventListener('change', async () => {
        const file = fontFileInput.files?.[0];
        if (!file) return;
        const uploadLabel = fontUploadBtn?.querySelector('span');
        if (fontUploadBtn) fontUploadBtn.disabled = true;
        if (uploadLabel) uploadLabel.textContent = '导入中…';
        try {
            const res = await ensureFontManager().importLocalFile(file);
            if (res.ok && settings.fontPreset.read() === 'custom') {
                if (fontCustomInput) fontCustomInput.value = '';
                settings.fontCustomInput.write('');
                applyFonts(true);
            }
        } finally {
            if (fontUploadBtn) fontUploadBtn.disabled = false;
            if (uploadLabel) uploadLabel.textContent = '导入本地字体';
        }
    });

    fontRemoveBtn?.addEventListener('click', async () => {
        await ensureFontManager().removeLocalFile();
        applyFonts(true);
    });

    // 异步回填已保存的本地字体文件名徽标
    void ensureFontManager().getLocalMeta().then((meta) => {
        if (meta && !lastFontStatus.localMeta) {
            lastFontStatus = { ...lastFontStatus, localMeta: meta };
            renderFontStatusUI();
        }
    });
    renderFontStatusUI();

    const updateBtn = card.querySelector('#virgo_ui_update_btn');
    const updateIcon = updateBtn?.querySelector('i');
    const updateLabel = updateBtn?.querySelector('.virgo-update-label');
    const updateStatus = card.querySelector('#virgo_ui_update_status');

    destroyUpdater();
    const updaterElements = {
        button: updateBtn,
        icon: updateIcon,
        label: updateLabel,
        status: updateStatus
    };

    const createCardUpdater = (factory) => factory({
        version: VERSION,
        repoSlug: REPO_SLUG,
        baseUrl: BASE_URL,
        getExtensionFolderName,
        getContext,
        elements: updaterElements
    });

    updateBtn?.addEventListener('click', async () => {
        if (updaterController) {
            updaterController.handleClick();
            return;
        }
        if (updaterLoadingSeq === updaterLoadSeq && updaterLoadingSeq !== 0) return;
        if (updaterFactory) {
            try {
                updaterController = createCardUpdater(updaterFactory);
                updaterController?.handleClick();
            } catch (err) {
                console.error('[Virgo UI] 初始化更新模块失败:', err);
            }
            return;
        }
        const seq = ++updaterLoadSeq;
        updaterLoadingSeq = seq;
        updateBtn.dataset.state = 'checking';
        updateBtn.disabled = true;
        if (updateLabel) updateLabel.textContent = '检查中…';
        if (updateIcon) updateIcon.className = 'fa-solid fa-arrows-rotate fa-spin';
        if (updateStatus) {
            updateStatus.textContent = '';
            updateStatus.hidden = true;
            updateStatus.removeAttribute('data-tone');
        }
        try {
            const mod = await import('./core/updater.js');
            if (updaterLoadingSeq === seq) updaterLoadingSeq = 0;
            if (typeof mod?.createUpdaterController !== 'function') {
                throw new Error('createUpdaterController export missing');
            }
            updaterFactory = mod.createUpdaterController;
            if (seq !== updaterLoadSeq || !updateBtn.isConnected) return;
            updaterController = createCardUpdater(updaterFactory);
            updaterController?.handleClick();
        } catch (err) {
            if (updaterLoadingSeq === seq) updaterLoadingSeq = 0;
            console.error('[Virgo UI] 加载更新模块失败:', err);
            if (seq === updaterLoadSeq && updateBtn.isConnected) {
                updateBtn.dataset.state = 'idle';
                updateBtn.disabled = false;
                if (updateLabel) updateLabel.textContent = '重试检查';
                if (updateIcon) updateIcon.className = 'fa-solid fa-arrows-rotate';
                if (updateStatus) {
                    updateStatus.textContent = '加载更新模块失败，请确认网络状态后重试。';
                    updateStatus.dataset.tone = 'danger';
                    updateStatus.hidden = false;
                }
            }
        }
    });

    return true;
}

function boot() {
    if (booted) {
        mountExtensionPanelCard();
        syncVirgo();
        return;
    }
    // 清理可能重复加载的旧实例
    window.__VIRGO_UI__?.destroy?.();

    booted = true;
    const ctx = getContext();
    let panelObserver = null;

    const syncBgControlsUI = (preferPersisted = false) => {
        const nextBg = settings.translucentBg.read(preferPersisted);
        const bgCb = document.getElementById('virgo_ui_bg_translucent');
        const bgRow = document.getElementById('virgo_ui_bg_opacity_row');
        if (bgCb) bgCb.checked = nextBg;
        if (bgRow) bgRow.hidden = !nextBg;
        const nextTrans = settings.bgTransparency.read(preferPersisted);
        const bgSl = document.getElementById('virgo_ui_bg_transparency');
        const bgVl = document.getElementById('virgo_ui_bg_transparency_val');
        if (bgSl) bgSl.value = String(nextTrans);
        if (bgVl) bgVl.textContent = `${nextTrans}%`;
        syncTranslucentBg();
    };

    const syncFontControlsUI = (preferPersisted = false) => {
        const preset = settings.fontPreset.read(preferPersisted);
        const scope = settings.fontScope.read(preferPersisted);
        const customInput = settings.fontCustomInput.read(preferPersisted);
        const sel = document.getElementById('virgo_ui_font_preset');
        const scopeRow = document.getElementById('virgo_ui_font_scope_row');
        const scopeCb = document.getElementById('virgo_ui_font_reading_only');
        const customBox = document.getElementById('virgo_ui_font_custom_box');
        const customEl = document.getElementById('virgo_ui_font_custom_input');
        const def = FONT_PRESETS.find(p => p.id === preset);
        if (sel) sel.value = preset;
        if (scopeCb) scopeCb.checked = scope !== 'global';
        if (scopeRow) scopeRow.hidden = !def?.supportsScope;
        if (customBox) customBox.hidden = preset !== 'custom';
        if (customEl && document.activeElement !== customEl) customEl.value = customInput;
        renderFontStatusUI();
        applyFonts(false);
    };

    const syncEdgeRailControlsUI = (preferPersisted = false) => {
        const nextRail = settings.edgeRailEnabled.read(preferPersisted);
        const railCb = document.getElementById('virgo_ui_edge_rail');
        if (railCb) railCb.checked = nextRail;
        syncEdgeRail();
    };

    const syncCustomCssControlsUI = (preferPersisted = false) => {
        const nextAllow = settings.allowCustomCss.read(preferPersisted);
        const cb = document.getElementById('virgo_ui_allow_custom_css');
        if (cb) cb.checked = nextAllow;
        syncCustomCssIsolation();
    };

    const syncThemePaletteControlsUI = (preferPersisted = false) => {
        const nextPalette = settings.themePalette.read(preferPersisted);
        const paletteSel = document.getElementById('virgo_ui_theme_palette');
        if (paletteSel) paletteSel.value = nextPalette;
        if (preferPersisted) {
            cancelPendingColorPreview();
            settings.customTextColors.read(true);
        }
        if (enabled) {
            runtime?.setPalette?.(getThemePaletteDef(nextPalette));
        }
        syncCustomTextColors();
    };

    const syncEnabledControlsUI = (preferPersisted = false) => {
        const next = settings.enabled.read(preferPersisted);
        const cb = document.getElementById('virgo_ui_enable_checkbox');
        if (cb) cb.checked = next;
        syncVirgo();
    };

    const onAppReady = () => {
        mountExtensionPanelCard();
        syncEnabledControlsUI(true);
        syncBgControlsUI(true);
        syncEdgeRailControlsUI(true);
        syncCustomCssControlsUI(true);
        syncThemePaletteControlsUI(true);
        syncFontControlsUI(true);
        runtime?.refresh();
        welcomeManager?.refresh();
        composerManager?.refresh();
        edgeRailManager?.refresh({ restartRebind: true });
        syncCustomTextColors();
        notifyHostBackdrop();
    };

    const onSettingsUpdated = () => {
        syncEnabledControlsUI(true);
        syncBgControlsUI(true);
        syncEdgeRailControlsUI(true);
        syncCustomCssControlsUI(true);
        syncThemePaletteControlsUI(true);
        syncFontControlsUI(true);
        runtime?.refresh();
        if (enabled) edgeRailManager?.refresh({ restartRebind: true });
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
        window.requestAnimationFrame(() => {
            if (!enabled) return;
            composerManager?.refresh();
            runtime?.syncTimestamps?.();
            runtime?.syncDefaultAvatars?.(false);
            edgeRailManager?.refresh();
        });
    };

    const onChatChanged = () => {
        if (!enabled) return;
        window.requestAnimationFrame(() => {
            if (!enabled) return;
            composerManager?.refresh();
            runtime?.syncTimestamps?.();
            runtime?.syncDefaultAvatars?.(false);
            syncCustomTextColors();
            edgeRailManager?.refresh({ restartRebind: true });
        });
    };

    const onPresetChanged = () => {
        if (!enabled) return;
        window.requestAnimationFrame(() => {
            if (!enabled) return;
            edgeRailManager?.refresh({ restartRebind: true });
        });
    };

    const onChatTimestampSync = () => {
        if (!enabled) return;
        runtime?.syncTimestamps?.();
        runtime?.syncDefaultAvatars?.(false);
    };

    const onAvatarSync = () => {
        if (!enabled) return;
        runtime?.syncDefaultAvatars?.(true);
    };

    if (ctx?.eventSource && ctx?.eventTypes) {
        if (ctx.eventTypes.APP_READY) ctx.eventSource.on(ctx.eventTypes.APP_READY, onAppReady);
        if (ctx.eventTypes.SETTINGS_UPDATED) ctx.eventSource.on(ctx.eventTypes.SETTINGS_UPDATED, onSettingsUpdated);
        if (ctx.eventTypes.MESSAGE_SENT) ctx.eventSource.on(ctx.eventTypes.MESSAGE_SENT, onComposerSync);
        if (ctx.eventTypes.CHAT_CHANGED) ctx.eventSource.on(ctx.eventTypes.CHAT_CHANGED, onChatChanged);
        if (ctx.eventTypes.PRESET_CHANGED) ctx.eventSource.on(ctx.eventTypes.PRESET_CHANGED, onPresetChanged);
        if (ctx.eventTypes.OAI_PRESET_CHANGED_AFTER) ctx.eventSource.on(ctx.eventTypes.OAI_PRESET_CHANGED_AFTER, onPresetChanged);
        if (ctx.eventTypes.MESSAGE_RECEIVED) ctx.eventSource.on(ctx.eventTypes.MESSAGE_RECEIVED, onChatTimestampSync);
        if (ctx.eventTypes.MESSAGE_SWIPED) ctx.eventSource.on(ctx.eventTypes.MESSAGE_SWIPED, onChatTimestampSync);
        if (ctx.eventTypes.MESSAGE_EDITED) ctx.eventSource.on(ctx.eventTypes.MESSAGE_EDITED, onChatTimestampSync);
        if (ctx.eventTypes.MORE_MESSAGES_LOADED) ctx.eventSource.on(ctx.eventTypes.MORE_MESSAGES_LOADED, onChatTimestampSync);
        if (ctx.eventTypes.PERSONA_CHANGED) ctx.eventSource.on(ctx.eventTypes.PERSONA_CHANGED, onAvatarSync);
        if (ctx.eventTypes.PERSONA_RENAMED) ctx.eventSource.on(ctx.eventTypes.PERSONA_RENAMED, onAvatarSync);
        if (ctx.eventTypes.PERSONA_UPDATED) ctx.eventSource.on(ctx.eventTypes.PERSONA_UPDATED, onAvatarSync);
        if (ctx.eventTypes.PERSONA_CREATED) ctx.eventSource.on(ctx.eventTypes.PERSONA_CREATED, onAvatarSync);
        if (ctx.eventTypes.CHARACTER_EDITED) ctx.eventSource.on(ctx.eventTypes.CHARACTER_EDITED, onAvatarSync);
    }

    const teardown = () => {
        if (!booted && activeTeardown !== teardown) return;
        destroyUpdater();
        panelObserver?.disconnect();
        panelObserver = null;
        if (ctx?.eventSource && ctx?.eventTypes) {
            if (ctx.eventTypes.APP_READY) ctx.eventSource.removeListener(ctx.eventTypes.APP_READY, onAppReady);
            if (ctx.eventTypes.SETTINGS_UPDATED) ctx.eventSource.removeListener(ctx.eventTypes.SETTINGS_UPDATED, onSettingsUpdated);
            if (ctx.eventTypes.MESSAGE_SENT) ctx.eventSource.removeListener(ctx.eventTypes.MESSAGE_SENT, onComposerSync);
            if (ctx.eventTypes.CHAT_CHANGED) ctx.eventSource.removeListener(ctx.eventTypes.CHAT_CHANGED, onChatChanged);
            if (ctx.eventTypes.PRESET_CHANGED) ctx.eventSource.removeListener(ctx.eventTypes.PRESET_CHANGED, onPresetChanged);
            if (ctx.eventTypes.OAI_PRESET_CHANGED_AFTER) ctx.eventSource.removeListener(ctx.eventTypes.OAI_PRESET_CHANGED_AFTER, onPresetChanged);
            if (ctx.eventTypes.MESSAGE_RECEIVED) ctx.eventSource.removeListener(ctx.eventTypes.MESSAGE_RECEIVED, onChatTimestampSync);
            if (ctx.eventTypes.MESSAGE_SWIPED) ctx.eventSource.removeListener(ctx.eventTypes.MESSAGE_SWIPED, onChatTimestampSync);
            if (ctx.eventTypes.MESSAGE_EDITED) ctx.eventSource.removeListener(ctx.eventTypes.MESSAGE_EDITED, onChatTimestampSync);
            if (ctx.eventTypes.MORE_MESSAGES_LOADED) ctx.eventSource.removeListener(ctx.eventTypes.MORE_MESSAGES_LOADED, onChatTimestampSync);
            if (ctx.eventTypes.PERSONA_CHANGED) ctx.eventSource.removeListener(ctx.eventTypes.PERSONA_CHANGED, onAvatarSync);
            if (ctx.eventTypes.PERSONA_RENAMED) ctx.eventSource.removeListener(ctx.eventTypes.PERSONA_RENAMED, onAvatarSync);
            if (ctx.eventTypes.PERSONA_UPDATED) ctx.eventSource.removeListener(ctx.eventTypes.PERSONA_UPDATED, onAvatarSync);
            if (ctx.eventTypes.PERSONA_CREATED) ctx.eventSource.removeListener(ctx.eventTypes.PERSONA_CREATED, onAvatarSync);
            if (ctx.eventTypes.CHARACTER_EDITED) ctx.eventSource.removeListener(ctx.eventTypes.CHARACTER_EDITED, onAvatarSync);
        }
        cancelHostBackdropNotify();
        const needBackdropRestore =
            disableVirgo({ notifyBackdrop: false }) ||
            document.documentElement.hasAttribute('data-virgo-active');
        cancelPendingColorPreview();
        inlineColorPicker?.destroy?.();
        inlineColorPicker = null;
        activeColorChannel = null;
        unmountStylesheet(true);
        if (needBackdropRestore) notifyHostBackdrop();
        fontManager = null;
        lastFontStatus = { text: '', tone: 'muted', localMeta: null };
        customCssHintCtrl?.destroy?.();
        customCssHintCtrl = null;
        document.getElementById('virgo-ext-card')?.remove();
        booted = false;
        if (activeTeardown === teardown) activeTeardown = null;
    };
    activeTeardown = teardown;

    window.__VIRGO_UI__ = {
        version: VERSION,
        enable: () => {
            settings.enabled.write(true);
            syncVirgo();
        },
        disable: () => {
            settings.enabled.write(false);
            syncVirgo();
        },
        stats: () => ({
            version: VERSION,
            enabled,
            classicEscape: isClassicEscape(),
            isolation: getIsolationStats(),
            runtime: runtime?.getState?.() || null
        }),
        destroy: teardown
    };
}

// SillyTavern 原生扩展生命周期 hooks（manifest.json -> hooks）
export function enable() {
    boot();
}

export function disable() {
    if (activeTeardown) {
        activeTeardown();
    } else {
        destroyUpdater();
        cancelHostBackdropNotify();
        const needBackdropRestore =
            disableVirgo({ notifyBackdrop: false }) ||
            document.documentElement.hasAttribute('data-virgo-active');
        cancelPendingColorPreview();
        inlineColorPicker?.destroy?.();
        inlineColorPicker = null;
        activeColorChannel = null;
        unmountStylesheet(true);
        if (needBackdropRestore) notifyHostBackdrop();
        fontManager = null;
        lastFontStatus = { text: '', tone: 'muted', localMeta: null };
        customCssHintCtrl?.destroy?.();
        customCssHintCtrl = null;
        document.getElementById('virgo-ext-card')?.remove();
        booted = false;
    }
}

export function dispose() {
    disable();
    if (window.__VIRGO_UI__?.version === VERSION) {
        try {
            delete window.__VIRGO_UI__;
        } catch {
            window.__VIRGO_UI__ = undefined;
        }
    }
}

export async function clean() {
    // 1. 清理内存中自定义 FontFace 并彻底删除 IndexedDB 本地字体库（零空间残留）
    try {
        await fontManager?.removeLocalFile?.();
    } catch {}
    await purgeLocalFontDatabase();

    // 2. 清理全部 Virgo UI 写入的 localStorage 键
    for (const key of ALL_STORAGE_KEYS) {
        try {
            window.localStorage.removeItem(key);
        } catch {}
    }

    // 3. 清理酒馆 extensionSettings.virgoUI（不重写入任何默认值）
    const ctx = getContext();
    if (ctx?.extensionSettings && Object.hasOwn(ctx.extensionSettings, SETTINGS_KEY)) {
        delete ctx.extensionSettings[SETTINGS_KEY];
        ctx.saveSettingsDebounced?.();
    }

    // 4. 重置内存缓存并在当前仍启用时刷新界面回默认态（零回写存储）
    for (const setting of Object.values(settings)) {
        setting.resetCache();
    }
    lastFontStatus = { text: '', tone: 'muted', localMeta: null };

    // 中止任何进行中的更新检查/定时重置并清理侧边微光轨未落地挂载（零回写存储）
    destroyUpdater({ resetUi: true });
    cancelEdgeRailLoad();
    edgeRailManager?.destroy();
    edgeRailManager = null;

    const paletteSel = document.getElementById('virgo_ui_theme_palette');
    if (paletteSel) paletteSel.value = 'default';
    cancelPendingColorPreview();
    inlineColorPicker?.destroy?.();
    inlineColorPicker = null;
    activeColorChannel = null;
    clearCustomTextColorVars();
    const tcToggle = document.getElementById('virgo_ui_text_colors_toggle');
    const tcPanel = document.getElementById('virgo_ui_text_colors_panel');
    const cpHost = document.getElementById('virgo_ui_color_picker');
    if (cpHost) cpHost.hidden = true;
    if (tcPanel) tcPanel.hidden = true;
    if (tcToggle) tcToggle.setAttribute('aria-expanded', 'false');

    const customCssCb = document.getElementById('virgo_ui_allow_custom_css');
    if (customCssCb) customCssCb.checked = false;
    customCssHintCtrl?.close?.();

    if (enabled) {
        const bgCb = document.getElementById('virgo_ui_bg_translucent');
        const bgRow = document.getElementById('virgo_ui_bg_opacity_row');
        const bgSl = document.getElementById('virgo_ui_bg_transparency');
        const bgVl = document.getElementById('virgo_ui_bg_transparency_val');
        const railCb = document.getElementById('virgo_ui_edge_rail');
        if (bgCb) bgCb.checked = false;
        if (bgRow) bgRow.hidden = true;
        if (bgSl) bgSl.value = String(DEFAULT_BG_TRANSPARENCY);
        if (bgVl) bgVl.textContent = `${DEFAULT_BG_TRANSPARENCY}%`;
        if (railCb) railCb.checked = false;
        syncTranslucentBg();
        syncCustomCssIsolation();

        const sel = document.getElementById('virgo_ui_font_preset');
        const scopeRow = document.getElementById('virgo_ui_font_scope_row');
        const scopeCb = document.getElementById('virgo_ui_font_reading_only');
        const customBox = document.getElementById('virgo_ui_font_custom_box');
        const customEl = document.getElementById('virgo_ui_font_custom_input');
        runtime?.setPalette?.(THEME_PALETTES[0], { resetScheme: true });
        renderCustomTextColorsUI();
        if (sel) sel.value = 'default';
        if (scopeCb) scopeCb.checked = true;
        if (scopeRow) scopeRow.hidden = true;
        if (customBox) customBox.hidden = true;
        if (customEl) customEl.value = '';
        renderFontStatusUI();
        applyFonts(true);
    } else {
        document.documentElement.removeAttribute('data-virgo-palette');
        renderCustomTextColorsUI();
    }
}

const initOnLoad = () => {
    // 若扩展已被宿主禁用（例如禁用态下被动态 import 调用 clean/delete/enable hook），避免自动挂载闪屏
    if (isHostExtensionDisabled()) return;
    boot();
};

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initOnLoad, { once: true });
} else {
    initOnLoad();
}
