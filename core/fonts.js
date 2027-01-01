/*
 * Virgo UI — 双端按需字体引擎（预设分片 WebFont + 系统放行 + 自定义本地导入/字体名/在线 CSS）
 * 特性：
 * - 零 @import 阻塞：全部内置分片字体以 media="print" -> "all" 异步挂载，带 cdn.jsdelivr.net -> fastly.jsdelivr.net 双源容灾
 * - 按需加载：仅挂载当前选中的预设；默认档在 Apple 平台零外部请求，系统档完全放行设备/第三方字体脚本
 * - 本地导入：支持电脑与手机双端导入 .ttf / .otf / .woff / .woff2（IndexedDB 持久化 + FontFace API 离主线程加载，无痕模式自动降级为本次会话有效）
 * - 在线 CSS：支持粘贴分片 CSS 链接并自动从 cssRules / document.fonts / URL 参数识别 font-family，亦支持「字体名 | 链接」显式指定
 * - 停用无痕：卸载时完整移除所有挂载样式与自定义 FontFace，100% 恢复宿主原状
 */

const CDN_PRIMARY = 'https://cdn.jsdelivr.net';
const CDN_FALLBACK = 'https://fastly.jsdelivr.net';
const PRECONNECT_ID = 'virgo-ui-font-preconnect';
const CUSTOM_CSS_LINK_ID = 'virgo-ui-custom-font-css';
const CUSTOM_FACE_NAME = 'VirgoCustomFont';

const IDB_NAME = 'virgo-ui-fonts';
const IDB_STORE = 'fonts';
const IDB_KEY = 'custom-primary';
const MAX_LOCAL_FONT_BYTES = 35 * 1024 * 1024; // 35 MB

const GENERIC_FAMILIES = new Set([
    'serif', 'sans-serif', 'monospace', 'cursive', 'fantasy',
    'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded',
    'emoji', 'math', 'fangsong'
]);

const BUILTIN_FONT_NAMES = new Set([
    'harmonyos sans sc',
    'lxgw wenkai',
    'source han serif cn vf',
    CUSTOM_FACE_NAME.toLowerCase()
]);

export const FONT_PRESETS = [
    {
        id: 'default',
        label: '默认（苹方 / 鸿蒙黑体）',
        supportsScope: false,
        skipOnApple: true,
        cdnSheets: [
            { id: 'virgo-ui-font-harmony-400', path: '/npm/harmonyos-sans-sc-webfont-splitted@1.1.0/dist/Regular.css' },
            { id: 'virgo-ui-font-harmony-500', path: '/npm/harmonyos-sans-sc-webfont-splitted@1.1.0/dist/Medium.css' },
            { id: 'virgo-ui-font-harmony-600', path: '/npm/harmonyos-sans-sc-webfont-splitted@1.1.0/dist/Semibold.css' },
            { id: 'virgo-ui-font-harmony-700', path: '/npm/harmonyos-sans-sc-webfont-splitted@1.1.0/dist/Bold.css' }
        ]
    },
    {
        id: 'wenkai',
        label: '霞鹜文楷（温润手写风）',
        supportsScope: true,
        skipOnApple: false,
        cdnSheets: [
            { id: 'virgo-ui-font-wenkai-400', path: '/npm/lxgw-wenkai-webfont@1.7.0/lxgwwenkai-regular.css' },
            { id: 'virgo-ui-font-wenkai-700', path: '/npm/lxgw-wenkai-webfont@1.7.0/lxgwwenkai-bold.css' }
        ]
    },
    {
        id: 'serif',
        label: '思源宋体（出版书页风）',
        supportsScope: true,
        skipOnApple: false,
        cdnSheets: [
            { id: 'virgo-ui-font-serif-vf', path: '/npm/@chinese-fonts/syst@3.0.0/dist/SourceHanSerifCN/result.css' }
        ]
    },
    {
        id: 'system',
        label: '跟随系统（放行第三方字体）',
        supportsScope: false,
        skipOnApple: false,
        cdnSheets: []
    },
    {
        id: 'custom',
        label: '自定义（本地 / 字体名 / 链接）',
        supportsScope: true,
        skipOnApple: false,
        cdnSheets: []
    }
];

const VALID_PRESET_IDS = new Set(FONT_PRESETS.map(p => p.id));

export function normalizeFontPreset(val) {
    return VALID_PRESET_IDS.has(val) ? val : 'default';
}

export function normalizeFontScope(val) {
    return val === 'global' ? 'global' : 'reading';
}

function isApplePlatform() {
    const plat = navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || '';
    return /mac|iphone|ipad|ipod/i.test(plat);
}

function formatFileSize(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '';
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function sanitizeFamilyToken(raw) {
    const cleaned = String(raw || '')
        .replace(/["'`;{}<>\\()]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleaned) return '';
    if (GENERIC_FAMILIES.has(cleaned.toLowerCase())) return cleaned.toLowerCase();
    return `"${cleaned}"`;
}

function buildCustomFamilyStack(rawNames) {
    const parts = String(rawNames || '')
        .split(/[,，]/)
        .map(sanitizeFamilyToken)
        .filter(Boolean);
    if (!parts.length) return '';
    return `${parts.join(', ')}, var(--v-default-font-stack)`;
}

function normalizeSafeHttpUrl(rawUrl) {
    try {
        const u = new URL(String(rawUrl || '').trim());
        const isLocal = /^(?:localhost|127\.0\.0\.1|\[::1\])$/i.test(u.hostname);
        return (u.protocol === 'https:' || (u.protocol === 'http:' && isLocal)) ? u.href : '';
    } catch {
        return '';
    }
}

function isDirectFontFileUrl(urlStr) {
    try {
        const u = new URL(urlStr);
        return /\.(?:woff2?|ttf|otf)$/i.test(u.pathname);
    } catch {
        return false;
    }
}

function parseCustomInput(rawInput) {
    const trimmed = String(rawInput || '').trim();
    if (!trimmed) return { kind: 'empty' };

    // 兼容用户直接粘贴多行 Google Fonts <link>（跳过 rel="preconnect"，优先提取 rel="stylesheet"）或 @import 片段
    const linkTags = [...trimmed.matchAll(/<link\b[^>]*>/gi)].map(m => m[0]);
    if (linkTags.length) {
        const ordered = [
            ...linkTags.filter(t => /\brel\s*=\s*["'][^"']*stylesheet[^"']*["']/i.test(t)),
            ...linkTags.filter(t => !/\brel\s*=\s*["'][^"']*preconnect[^"']*["']/i.test(t))
        ];
        for (const tag of ordered) {
            const hrefMatch = tag.match(/\bhref\s*=\s*["']([^"']+)["']/i);
            if (!hrefMatch) continue;
            const safeUrl = normalizeSafeHttpUrl(hrefMatch[1]);
            if (safeUrl) {
                return {
                    kind: isDirectFontFileUrl(safeUrl) ? 'font-url' : 'url',
                    explicitFamily: '',
                    url: safeUrl
                };
            }
        }
        return { kind: 'invalid', message: '在线字体仅支持 https:// 链接（本机 localhost 除外），请检查 <link> 标签' };
    }
    const importUrlMatch = trimmed.match(/@import\s+(?:url\(\s*)?["']?([^"')]+)["']?\s*\)?/i);
    if (importUrlMatch) {
        const safeUrl = normalizeSafeHttpUrl(importUrlMatch[1]);
        if (safeUrl) {
            return {
                kind: isDirectFontFileUrl(safeUrl) ? 'font-url' : 'url',
                explicitFamily: '',
                url: safeUrl
            };
        }
        return { kind: 'invalid', message: '在线字体仅支持 https:// 链接（本机 localhost 除外），请检查 @import' };
    }

    // 支持「字体名 | https://...css」或「字体名｜https://...css」显式双段写法
    const pipeMatch = trimmed.match(/^([^|｜]+)[|｜]\s*(\S+)$/i);
    if (pipeMatch && /[:/]/.test(pipeMatch[2])) {
        const safeUrl = normalizeSafeHttpUrl(pipeMatch[2]);
        if (safeUrl) {
            return {
                kind: isDirectFontFileUrl(safeUrl) ? 'font-url' : 'url',
                explicitFamily: pipeMatch[1].trim(),
                url: safeUrl
            };
        }
        return { kind: 'invalid', message: '在线字体仅支持 https:// 链接（本机 localhost 除外），请检查后重试' };
    }

    if (/^https?:\/\/\S+$/i.test(trimmed)) {
        const safeUrl = normalizeSafeHttpUrl(trimmed);
        if (safeUrl) {
            return {
                kind: isDirectFontFileUrl(safeUrl) ? 'font-url' : 'url',
                explicitFamily: '',
                url: safeUrl
            };
        }
        return { kind: 'invalid', message: '在线字体仅支持 https:// 链接（本机 localhost 除外），请检查后重试' };
    }

    if (/^(?:javascript|data|vbscript|file):/i.test(trimmed)) {
        return { kind: 'invalid', message: '仅支持 https:// 在线字体链接或本机字体名' };
    }

    const stack = buildCustomFamilyStack(trimmed);
    if (!stack) return { kind: 'empty' };
    return { kind: 'family', family: trimmed, stack };
}

function guessFamilyFromUrl(urlStr) {
    try {
        const u = new URL(urlStr);
        const fam = u.searchParams.get('family');
        if (fam) {
            const first = fam.split(':')[0].replace(/\+/g, ' ').trim();
            if (first) return first;
        }
    } catch {}
    return '';
}

function detectFamilyFromLink(link, beforeFamilies) {
    const isRealFontName = (name) => {
        const clean = String(name || '').replace(/^["']|["']$/g, '').trim();
        if (!clean) return '';
        if (/^font\s*awesome/i.test(clean) || BUILTIN_FONT_NAMES.has(clean.toLowerCase())) return '';
        return clean;
    };

    try {
        const rules = link.sheet?.cssRules;
        if (rules) {
            for (const rule of rules) {
                if (rule.type === CSSRule.FONT_FACE_RULE || rule instanceof CSSFontFaceRule) {
                    const name = isRealFontName(rule.style?.getPropertyValue('font-family'));
                    if (name) return name;
                }
            }
        }
    } catch {}

    try {
        if (document.fonts) {
            for (const face of document.fonts) {
                const name = isRealFontName(face.family);
                if (name && !beforeFamilies.has(name)) return name;
            }
        }
    } catch {}

    return '';
}

function isValidFontBuffer(buffer, fileName = '') {
    if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 12) return false;
    const b = new Uint8Array(buffer, 0, 4);
    const sig = String.fromCharCode(b[0], b[1], b[2], b[3]);
    const isTtf = b[0] === 0x00 && b[1] === 0x01 && b[2] === 0x00 && b[3] === 0x00;
    if (isTtf || sig === 'OTTO' || sig === 'wOFF' || sig === 'wOF2' || sig === 'true' || sig === 'typ1' || sig === 'ttcf') {
        return true;
    }
    return /\.(?:ttf|otf|woff2?|ttc)$/i.test(fileName);
}

// IndexedDB 轻量单键存取（仅存 1 份本地导入字体，覆盖写零冗余）
function openFontDb() {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
            reject(new Error('IndexedDB unavailable'));
            return;
        }
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(IDB_STORE)) {
                db.createObjectStore(IDB_STORE);
            }
        };
        req.onsuccess = () => {
            const db = req.result;
            db.onversionchange = () => { try { db.close(); } catch {} };
            resolve(db);
        };
        req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
        req.onblocked = () => reject(new Error('IndexedDB open blocked'));
    });
}

async function idbGetLocalFont() {
    let db = null;
    try {
        db = await openFontDb();
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, 'readonly');
            const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => reject(req.error);
            tx.onabort = () => reject(tx.error || new Error('IndexedDB aborted'));
        });
    } finally {
        try { db?.close(); } catch {}
    }
}

async function idbPutLocalFont(record) {
    let db = null;
    try {
        db = await openFontDb();
        await new Promise((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, 'readwrite');
            tx.objectStore(IDB_STORE).put(record, IDB_KEY);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error || new Error('IndexedDB aborted'));
        });
    } finally {
        try { db?.close(); } catch {}
    }
}

async function idbDeleteLocalFont() {
    let db = null;
    try {
        db = await openFontDb();
        await new Promise((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, 'readwrite');
            tx.objectStore(IDB_STORE).delete(IDB_KEY);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error || new Error('IndexedDB aborted'));
        });
    } finally {
        try { db?.close(); } catch {}
    }
}

// 彻底删除 IndexedDB 本地字体数据库（供卸载/清理扩展数据时做到零空间残留，带超时兜底避免阻塞宿主 hook）
export function purgeLocalFontDatabase() {
    return new Promise((resolve) => {
        if (typeof indexedDB === 'undefined') {
            resolve(false);
            return;
        }
        let settled = false;
        const done = (ok) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            resolve(ok);
        };
        const timer = window.setTimeout(() => done(false), 1500);
        try {
            const req = indexedDB.deleteDatabase(IDB_NAME);
            req.onsuccess = () => done(true);
            req.onerror = () => done(false);
            req.onblocked = () => done(false);
        } catch {
            done(false);
        }
    });
}

export function createFontManager({ onStatusChange } = {}) {
    let mounted = false;
    let applyToken = 0;
    let importToken = 0;
    let activeFace = null;
    let activeFaceKey = 0;
    let sessionLocalRecord = null; // 仅在无痕模式 / IndexedDB 写入失败时暂存内存，避免常驻占用数十 MB 堆内存
    let sessionLocalPersisted = true;
    let cachedLocalMeta = null;    // { name, size, updatedAt } | null
    let lastAppliedSig = '';

    const emitStatus = (text = '', tone = 'muted') => {
        try {
            onStatusChange?.({ text, tone, localMeta: cachedLocalMeta });
        } catch {}
    };

    const ensurePreconnect = () => {
        if (!document.head) return;
        if (document.getElementById(PRECONNECT_ID)) return;
        const pre = document.createElement('link');
        pre.id = PRECONNECT_ID;
        pre.rel = 'preconnect';
        pre.href = CDN_PRIMARY;
        pre.crossOrigin = 'anonymous';
        pre.dataset.virgoFont = '1';
        pre.dataset.virgoStyle = '1';
        document.head.appendChild(pre);
    };

    const removeAllFontLinks = (keepIds = null) => {
        document.querySelectorAll('head link[data-virgo-font="1"]').forEach(el => {
            if (el.id === PRECONNECT_ID) return;
            if (keepIds && keepIds.has(el.id)) return;
            el.disabled = true;
            if (el.sheet) el.sheet.disabled = true;
            el.remove();
        });
    };

    const unloadCustomFace = () => {
        if (activeFace) {
            try {
                document.fonts?.delete(activeFace);
            } catch {}
            activeFace = null;
        }
        activeFaceKey = 0;
    };

    const mountCdnSheets = (sheets) => {
        if (!document.head || !sheets.length) return;
        ensurePreconnect();
        const neededIds = new Set(sheets.map(s => s.id));
        document.querySelectorAll('head link[data-virgo-font="1"]').forEach(el => {
            if (el.id === PRECONNECT_ID || neededIds.has(el.id)) return;
            el.disabled = true;
            if (el.sheet) el.sheet.disabled = true;
            el.remove();
        });

        for (const entry of sheets) {
            let link = document.getElementById(entry.id);
            if (!link) {
                link = document.createElement('link');
                link.id = entry.id;
                link.rel = 'stylesheet';
                link.href = `${CDN_PRIMARY}${entry.path}`;
                link.crossOrigin = 'anonymous';
                link.media = 'print';
                link.dataset.virgoFont = '1';
                link.dataset.virgoStyle = '1';
                const onLoad = () => {
                    link.dataset.virgoLoaded = '1';
                    link.removeEventListener('load', onLoad);
                    link.removeEventListener('error', onError);
                    if (mounted && !link.disabled && link.isConnected) {
                        link.media = 'all';
                    }
                };
                const onError = () => {
                    if (link.dataset.virgoLoaded === '1') return;
                    if (link.dataset.virgoFallbackTried !== '1') {
                        link.dataset.virgoFallbackTried = '1';
                        link.href = `${CDN_FALLBACK}${entry.path}`;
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
    };

    const loadLocalFontRecord = async () => {
        if (sessionLocalRecord?.buffer) return sessionLocalRecord;
        try {
            const rec = await idbGetLocalFont();
            if (rec?.buffer) {
                cachedLocalMeta = {
                    name: rec.name || '本地字体',
                    size: rec.size || rec.buffer.byteLength,
                    updatedAt: rec.updatedAt || 1
                };
                return rec;
            }
        } catch {}
        return null;
    };

    const activateLocalFont = async (token) => {
        // 若当前已导入的本地字体仍在 document.fonts 中就绪，跳过 IndexedDB 重读与重复解码
        if (activeFace && activeFaceKey && cachedLocalMeta && activeFaceKey === cachedLocalMeta.updatedAt) {
            const statusMsg = sessionLocalPersisted
                ? `已应用本地字体：${cachedLocalMeta.name}（${formatFileSize(cachedLocalMeta.size)}）`
                : `已加载本地字体：${cachedLocalMeta.name}（无痕模式仅本次会话有效）`;
            document.documentElement.style.setProperty(
                '--v-custom-font',
                `"${CUSTOM_FACE_NAME}", var(--v-default-font-stack)`
            );
            emitStatus(statusMsg, sessionLocalPersisted ? 'success' : 'warning');
            return true;
        }

        const rec = await loadLocalFontRecord();
        if (token !== applyToken || !mounted) return false;
        if (!rec?.buffer) {
            cachedLocalMeta = null;
            return false;
        }
        const meta = {
            name: rec.name || '本地字体',
            size: rec.size || rec.buffer.byteLength,
            updatedAt: rec.updatedAt || 1
        };
        cachedLocalMeta = meta;
        const statusMsg = sessionLocalPersisted
            ? `已应用本地字体：${meta.name}（${formatFileSize(meta.size)}）`
            : `已加载本地字体：${meta.name}（无痕模式仅本次会话有效）`;
        const statusTone = sessionLocalPersisted ? 'success' : 'warning';

        try {
            const face = new FontFace(CUSTOM_FACE_NAME, rec.buffer.slice(0), { display: 'swap' });
            const loaded = await face.load();
            if (token !== applyToken || !mounted) return false;
            unloadCustomFace();
            document.fonts.add(loaded);
            activeFace = loaded;
            activeFaceKey = meta.updatedAt;
            document.documentElement.style.setProperty(
                '--v-custom-font',
                `"${CUSTOM_FACE_NAME}", var(--v-default-font-stack)`
            );
            emitStatus(statusMsg, statusTone);
            return true;
        } catch {
            if (token === applyToken && mounted) {
                emitStatus('本地字体解码失败，请重新导入有效的 .ttf / .otf / .woff2 文件', 'danger');
            }
            return false;
        }
    };

    const activateDirectFontUrl = async (parsed, token) => {
        emitStatus('正在加载在线字体文件…', 'muted');
        try {
            const safeFaceUrl = parsed.url.replace(/[\\"]/g, (ch) => encodeURIComponent(ch));
            const face = new FontFace(CUSTOM_FACE_NAME, `url("${safeFaceUrl}")`, { display: 'swap' });
            const loaded = await face.load();
            if (token !== applyToken || !mounted) return;
            unloadCustomFace();
            document.fonts.add(loaded);
            activeFace = loaded;
            activeFaceKey = 0;
            document.documentElement.style.setProperty(
                '--v-custom-font',
                `"${CUSTOM_FACE_NAME}", var(--v-default-font-stack)`
            );
            const label = parsed.explicitFamily || parsed.url.split('/').pop()?.split('?')[0] || '在线字体';
            emitStatus(`已加载在线字体：${label}`, 'success');
        } catch {
            if (token === applyToken && mounted) {
                document.documentElement.style.removeProperty('--v-custom-font');
                emitStatus('在线字体文件加载失败（可能不支持跨域或链接失效）', 'danger');
            }
        }
    };

    const activateCustomCssUrl = (parsed, token) => {
        if (!document.head) return;
        const root = document.documentElement;
        const beforeFamilies = new Set();
        try {
            if (document.fonts) {
                for (const f of document.fonts) {
                    const clean = String(f.family || '').replace(/^["']|["']$/g, '').trim();
                    if (clean) beforeFamilies.add(clean);
                }
            }
        } catch {}

        const initialHint = parsed.explicitFamily || guessFamilyFromUrl(parsed.url);
        if (initialHint) {
            const stack = buildCustomFamilyStack(initialHint);
            if (stack) root.style.setProperty('--v-custom-font', stack);
        } else {
            root.style.removeProperty('--v-custom-font');
        }

        // 先带 crossOrigin="anonymous" 尝试（允许直读 cssRules）；若远端未配 CORS 头失败，自动降级为无 crossorigin 重试一次
        const mountLink = (useCors) => {
            const link = document.createElement('link');
            link.id = CUSTOM_CSS_LINK_ID;
            link.rel = 'stylesheet';
            link.href = parsed.url;
            if (useCors) link.crossOrigin = 'anonymous';
            link.dataset.virgoFont = '1';
            link.dataset.virgoCustomFont = '1';
            link.dataset.virgoStyle = '1';

            link.addEventListener('load', () => {
                if (token !== applyToken || !mounted || !link.isConnected) return;
                const detected = parsed.explicitFamily || detectFamilyFromLink(link, beforeFamilies) || initialHint;
                if (detected) {
                    const stack = buildCustomFamilyStack(detected);
                    if (stack) root.style.setProperty('--v-custom-font', stack);
                    emitStatus(`已加载在线字体：${detected}`, 'success');
                } else {
                    emitStatus('样式表已加载；若未生效请用「字体名 | 链接」格式指定字体名', 'warning');
                }
            }, { once: true });

            link.addEventListener('error', () => {
                if (token !== applyToken || !mounted) return;
                link.remove();
                if (useCors) {
                    mountLink(false);
                    return;
                }
                emitStatus('在线字体 CSS 加载失败，请检查链接是否可访问', 'danger');
            }, { once: true });

            document.head.appendChild(link);
        };

        mountLink(true);
        emitStatus('正在加载在线字体样式…', 'muted');
    };

    const defaultSheets = FONT_PRESETS[0].cdnSheets;
    const getUiCompanionSheets = (scope) => (
        scope === 'reading' && !isApplePlatform() ? defaultSheets : []
    );

    const apply = async ({ preset = 'default', scope = 'reading', customInput = '', force = false } = {}) => {
        const root = document.documentElement;
        const normPreset = normalizeFontPreset(preset);
        const normScope = normalizeFontScope(scope);
        const normInput = String(customInput || '').trim();
        const sig = `${normPreset}|${normScope}|${normInput}`;
        if (!force && mounted && sig === lastAppliedSig) return;
        lastAppliedSig = sig;

        const token = ++applyToken;
        mounted = true;

        const presetDef = FONT_PRESETS.find(p => p.id === normPreset) || FONT_PRESETS[0];

        if (normPreset === 'default') {
            root.removeAttribute('data-virgo-font');
            root.removeAttribute('data-virgo-font-scope');
            root.style.removeProperty('--v-custom-font');
            unloadCustomFace();
            if (presetDef.skipOnApple && isApplePlatform()) {
                removeAllFontLinks();
            } else {
                mountCdnSheets(presetDef.cdnSheets);
            }
            emitStatus('', 'muted');
            return;
        }

        if (normPreset === 'system') {
            root.setAttribute('data-virgo-font', 'system');
            root.removeAttribute('data-virgo-font-scope');
            root.style.removeProperty('--v-custom-font');
            unloadCustomFace();
            removeAllFontLinks();
            emitStatus('', 'muted');
            return;
        }

        root.setAttribute('data-virgo-font', normPreset);
        if (normScope === 'global') {
            root.setAttribute('data-virgo-font-scope', 'global');
        } else {
            root.removeAttribute('data-virgo-font-scope');
        }

        const uiCompanion = getUiCompanionSheets(normScope);

        if (normPreset === 'wenkai' || normPreset === 'serif') {
            root.style.removeProperty('--v-custom-font');
            unloadCustomFace();
            mountCdnSheets([...uiCompanion, ...presetDef.cdnSheets]);
            emitStatus('', 'muted');
            return;
        }

        // custom 模式：输入框非空优先走输入（字体名 / 在线 CSS），否则回退到本地已导入字体
        if (uiCompanion.length) {
            mountCdnSheets(uiCompanion);
        } else {
            removeAllFontLinks();
        }
        const parsed = parseCustomInput(normInput);
        if (parsed.kind === 'invalid') {
            unloadCustomFace();
            root.style.removeProperty('--v-custom-font');
            emitStatus(parsed.message, 'warning');
            return;
        }
        if (parsed.kind === 'font-url') {
            unloadCustomFace();
            void activateDirectFontUrl(parsed, token);
            return;
        }
        if (parsed.kind === 'url') {
            unloadCustomFace();
            activateCustomCssUrl(parsed, token);
            return;
        }
        if (parsed.kind === 'family') {
            unloadCustomFace();
            root.style.setProperty('--v-custom-font', parsed.stack);
            emitStatus(`已应用自定义字体：${parsed.family}`, 'success');
            return;
        }

        // 输入框为空 -> 检查本地导入字体
        const ok = await activateLocalFont(token);
        if (token !== applyToken || !mounted) return;
        if (!ok) {
            unloadCustomFace();
            root.style.removeProperty('--v-custom-font');
            emitStatus('请导入本地字体文件，或填写系统字体名 / 在线 CSS 链接', 'muted');
        }
    };

    const importLocalFile = async (file) => {
        if (!file) return { ok: false, message: '未选择文件' };
        if (file.size > MAX_LOCAL_FONT_BYTES) {
            const msg = `字体文件过大（${formatFileSize(file.size)}），上限为 35 MB`;
            emitStatus(msg, 'warning');
            return { ok: false, message: msg };
        }
        const myImportToken = ++importToken;
        emitStatus('正在解析本地字体…', 'muted');

        let buffer;
        try {
            buffer = await file.arrayBuffer();
        } catch {
            if (myImportToken !== importToken) return { ok: false, stale: true };
            const msg = '读取字体文件失败，请重试';
            emitStatus(msg, 'danger');
            return { ok: false, message: msg };
        }
        if (myImportToken !== importToken) return { ok: false, stale: true };
        if (!isValidFontBuffer(buffer, file.name)) {
            const msg = '无法识别该字体文件，请选择有效的 .ttf / .otf / .woff2 字体';
            emitStatus(msg, 'danger');
            return { ok: false, message: msg };
        }
        // 先试解码，确认文件未损坏再写入存储，避免坏文件覆盖旧字体
        let testFace;
        try {
            testFace = new FontFace(CUSTOM_FACE_NAME, buffer.slice(0), { display: 'swap' });
            await testFace.load();
        } catch {
            if (myImportToken !== importToken) return { ok: false, stale: true };
            const msg = '字体文件解析失败（可能已损坏或格式不受支持）';
            emitStatus(msg, 'danger');
            return { ok: false, message: msg };
        }
        if (myImportToken !== importToken) return { ok: false, stale: true };

        const updatedAt = Date.now();
        const record = {
            name: file.name || '自定义字体',
            size: buffer.byteLength,
            buffer,
            updatedAt
        };

        let persisted = true;
        try {
            await idbPutLocalFont(record);
        } catch {
            persisted = false;
        }
        if (myImportToken !== importToken) return { ok: false, stale: true };

        // 已成功持久化进 IndexedDB 后释放 JS 堆中庞大的 ArrayBuffer；仅在无痕模式保留内存兜底
        sessionLocalRecord = persisted ? null : record;
        sessionLocalPersisted = persisted;
        cachedLocalMeta = { name: record.name, size: record.size, updatedAt };

        if (mounted && document.documentElement.getAttribute('data-virgo-font') === 'custom') {
            applyToken++;
            const oldLink = document.getElementById(CUSTOM_CSS_LINK_ID);
            if (oldLink) { oldLink.disabled = true; if (oldLink.sheet) oldLink.sheet.disabled = true; oldLink.remove(); }
            unloadCustomFace();
            document.fonts.add(testFace);
            activeFace = testFace;
            activeFaceKey = updatedAt;
            lastAppliedSig = '';
            document.documentElement.style.setProperty(
                '--v-custom-font',
                `"${CUSTOM_FACE_NAME}", var(--v-default-font-stack)`
            );
        }

        const note = persisted
            ? `已导入：${record.name}（${formatFileSize(record.size)}）`
            : `已加载：${record.name}（无痕模式仅本次会话有效）`;
        emitStatus(note, persisted ? 'success' : 'warning');
        return { ok: true, meta: cachedLocalMeta, persisted, message: note };
    };

    const removeLocalFile = async () => {
        importToken++;
        sessionLocalRecord = null;
        sessionLocalPersisted = true;
        cachedLocalMeta = null;
        lastAppliedSig = '';
        unloadCustomFace();
        let deleted = true;
        try { await idbDeleteLocalFont(); } catch { deleted = false; }
        emitStatus(deleted ? '已移除本地字体' : '已取消当前字体，但清除本地缓存失败，刷新后可能恢复', deleted ? 'muted' : 'warning');
    };

    const getLocalMeta = async () => {
        if (cachedLocalMeta) return cachedLocalMeta;
        const rec = await loadLocalFontRecord();
        return rec ? cachedLocalMeta : null;
    };

    const unmount = (removePreconnect = false) => {
        applyToken++;
        importToken++;
        mounted = false;
        lastAppliedSig = '';
        const root = document.documentElement;
        root.removeAttribute('data-virgo-font');
        root.removeAttribute('data-virgo-font-scope');
        root.style.removeProperty('--v-custom-font');
        unloadCustomFace();
        removeAllFontLinks();
        if (removePreconnect) {
            document.getElementById(PRECONNECT_ID)?.remove();
        }
    };

    return {
        apply,
        importLocalFile,
        removeLocalFile,
        getLocalMeta,
        unmount
    };
}
