/*
 * Virgo UI — Core Isolation & Performance Module
 * 1. 无损隔离酒馆原主题的 <style id="custom-style"> / <style id="custom-theme-style">，停用扩展 100% 恢复。
 * 2. 消除 SillyTavern 原生全局 `body:has(...) #top-settings-holder:has(...)` 在 AI 流式吐字时的整页样式重算瓶颈，
 *    改由零开销的 `:root[data-virgo-center-drawer="1"]` 属性接管层级提升；
 *    并将第三方扩展的简单全局 `body:has(.Class)` 改写为 `body[data-virgo-has-...]` 属性选择器。
 * 3. 所有样式表改动按严格逆序栈记录，停用扩展时 100% 原样还原。
 */

const SUBJECT_MARKER = '#top-settings-holder:has(';
const SIMPLE_BODY_HAS_RE = /^body:has\(\.(-?[_a-zA-Z][\w-]*)\)((?:::?[a-z-]+)?)$/;

let mounted = false;
let isolateCustomStyle = true;
let headObserver = null;
let customStyleObserver = null;
let isApplyingCustomStyleIsolation = false;
let bodyMutationObserver = null;
let rescanTimer = 0;
let syncWatchedRaf = 0;
let scannedSheets = new WeakSet();

/** @type {Map<HTMLLinkElement, { onLoad: () => void, onError: () => void }>} */
const pendingLinks = new Map();

/** @type {Map<HTMLStyleElement, boolean>} */
const isolatedStyles = new Map();

/**
 * 统一逆序操作栈，保证交错删除与改写都能 100% 严格还原
 * @type {Array<{ type: 'remove' | 'rewrite', owner: CSSStyleSheet | CSSGroupingRule, index: number, originalText: string }>}
 */
const ruleOps = [];

/** @type {Map<string, string>} className -> data-virgo-has-* attribute name */
const watchedBodyClasses = new Map();

function isOwnStyleNode(node) {
    if (!node) return false;
    if (node.dataset?.virgoStyle === '1') return true;
    if (node instanceof HTMLLinkElement && /\/styles\/virgo\.css(?:[?#]|$)/i.test(node.href || '')) {
        return true;
    }
    return false;
}

function isHostCustomStyle(node) {
    return (
        node instanceof HTMLStyleElement &&
        !isOwnStyleNode(node) &&
        (node.id === 'custom-style' || node.id === 'custom-theme-style')
    );
}

function stopCustomStyleObserver() {
    customStyleObserver?.disconnect();
    customStyleObserver = null;
}

function enforceCustomStyleDisabled(el) {
    if (!mounted || !isolateCustomStyle || !isHostCustomStyle(el)) return;
    if (!isolatedStyles.has(el)) {
        isolatedStyles.set(el, Boolean(el.disabled));
    }
    isApplyingCustomStyleIsolation = true;
    try {
        el.disabled = true;
        if (el.sheet) el.sheet.disabled = true;
    } finally {
        customStyleObserver?.takeRecords();
        isApplyingCustomStyleIsolation = false;
    }
}

function ensureCustomStyleObserver() {
    if (!mounted || !isolateCustomStyle || customStyleObserver) return;
    customStyleObserver = new MutationObserver((mutations) => {
        if (!mounted || !isolateCustomStyle || isApplyingCustomStyleIsolation) return;
        for (const m of mutations) {
            const node = m.target instanceof HTMLStyleElement
                ? m.target
                : (m.target?.parentElement instanceof HTMLStyleElement ? m.target.parentElement : null);
            if (!node || !isHostCustomStyle(node)) continue;
            if (!node.disabled || (node.sheet && !node.sheet.disabled)) {
                enforceCustomStyleDisabled(node);
            }
        }
    });
}

function observeIsolatedCustomStyle(el) {
    if (!mounted || !isolateCustomStyle || !(el instanceof HTMLStyleElement)) return;
    ensureCustomStyleObserver();
    try {
        customStyleObserver?.observe(el, {
            childList: true,
            characterData: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['disabled', 'media']
        });
    } catch {}
}

function isolateCustomStyleNodes() {
    if (!mounted || !isolateCustomStyle) return;
    for (const el of [...isolatedStyles.keys()]) {
        if (!el.isConnected) isolatedStyles.delete(el);
    }
    const nodes = document.querySelectorAll('style#custom-style, style#custom-theme-style');
    if (nodes.length === 0) {
        stopCustomStyleObserver();
        return;
    }
    for (const el of nodes) {
        if (!isHostCustomStyle(el)) continue;
        enforceCustomStyleDisabled(el);
        observeIsolatedCustomStyle(el);
    }
}

function restoreCustomStyleNodes() {
    stopCustomStyleObserver();
    isApplyingCustomStyleIsolation = true;
    try {
        for (const [el, prevDisabled] of isolatedStyles) {
            if (el.isConnected) {
                el.disabled = prevDisabled;
                if (el.sheet) el.sheet.disabled = prevDisabled;
            }
        }
    } finally {
        isApplyingCustomStyleIsolation = false;
    }
    isolatedStyles.clear();
}

export function setCustomStyleIsolated(isolated = true) {
    const next = Boolean(isolated);
    if (isolateCustomStyle === next) {
        if (mounted && next) isolateCustomStyleNodes();
        return;
    }
    isolateCustomStyle = next;
    if (!mounted) return;
    if (next) {
        isolateCustomStyleNodes();
    } else {
        restoreCustomStyleNodes();
    }
}

function toSafeAttrName(className) {
    if (watchedBodyClasses.has(className)) return watchedBodyClasses.get(className);
    const base = 'data-virgo-has-' + className.toLowerCase().replace(/[^a-z0-9-]/g, '-');
    const used = new Set(watchedBodyClasses.values());
    if (!used.has(base)) return base;
    let n = 2;
    while (used.has(`${base}-${n}`)) n++;
    return `${base}-${n}`;
}

function syncWatchedBodyClasses() {
    syncWatchedRaf = 0;
    if (!mounted || !watchedBodyClasses.size || !document.body) return;
    for (const [cls, attr] of watchedBodyClasses) {
        const exists = Boolean(document.body.querySelector('.' + CSS.escape(cls)));
        if (exists) document.body.setAttribute(attr, '1');
        else document.body.removeAttribute(attr);
    }
}

function scheduleSyncWatchedBodyClasses() {
    if (!mounted || !watchedBodyClasses.size || syncWatchedRaf) return;
    syncWatchedRaf = window.requestAnimationFrame(syncWatchedBodyClasses);
}

function isInsideChatStreamingTarget(node) {
    if (!(node instanceof Element)) return false;
    return (
        node.id === 'chat' ||
        node.classList.contains('mes_text') ||
        node.classList.contains('mes_reasoning') ||
        Boolean(node.closest('.mes_text, .mes_reasoning'))
    );
}

function nodeTouchesWatchedClass(node) {
    if (!(node instanceof Element)) return false;
    for (const cls of watchedBodyClasses.keys()) {
        if (node.classList.contains(cls)) return true;
    }
    if (node.childElementCount > 0) {
        for (const cls of watchedBodyClasses.keys()) {
            if (node.querySelector('.' + CSS.escape(cls))) return true;
        }
    }
    return false;
}

function classAttrTouchesWatchedClass(value) {
    if (!value) return false;
    const tokens = value.split(/\s+/);
    for (const token of tokens) {
        if (token && watchedBodyClasses.has(token)) return true;
    }
    return false;
}

function ensureBodyMutationObserver() {
    if (!mounted || bodyMutationObserver || !watchedBodyClasses.size || !document.body) return;
    bodyMutationObserver = new MutationObserver((mutations) => {
        if (!mounted || !watchedBodyClasses.size) return;
        for (const m of mutations) {
            // 流式吐字期跳过 .mes_text / .mes_reasoning 内的子节点与 class 变更；仅放行 #chat 直接子节点的 childList 增删
            const isChatDirectList = m.type === 'childList' && m.target instanceof Element && m.target.id === 'chat';
            if (isInsideChatStreamingTarget(m.target) && !isChatDirectList) continue;
            if (m.type === 'attributes') {
                if (
                    classAttrTouchesWatchedClass(m.oldValue) ||
                    (m.target instanceof Element &&
                        classAttrTouchesWatchedClass(m.target.getAttribute('class')))
                ) {
                    scheduleSyncWatchedBodyClasses();
                    return;
                }
            } else if (m.type === 'childList') {
                for (const node of m.addedNodes) {
                    if (nodeTouchesWatchedClass(node)) {
                        scheduleSyncWatchedBodyClasses();
                        return;
                    }
                }
                for (const node of m.removedNodes) {
                    if (nodeTouchesWatchedClass(node)) {
                        scheduleSyncWatchedBodyClasses();
                        return;
                    }
                }
            }
        }
    });
    bodyMutationObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class'],
        attributeOldValue: true
    });
}

function optimizeRuleList(owner) {
    let rules;
    try {
        rules = owner.cssRules;
    } catch {
        return;
    }
    if (!rules || !rules.length) return;

    for (let i = rules.length - 1; i >= 0; i--) {
        const rule = rules[i];
        const sel = rule.selectorText;

        // 递归处理 @media / @supports / @layer 等无选择器分组规则
        if (!sel) {
            if (rule.cssRules?.length) {
                optimizeRuleList(rule);
            }
            continue;
        }

        // 快路径：绝大多数普通样式规则不含 :has(，直接 O(1) 字符串跳过，零正则开销
        if (!sel.includes(':has(')) continue;

        // 1) 中和酒馆原生（含标准版 ST 与 TauriTavern）#top-settings-holder:has(...) 单属性 z-index 规则
        if (
            sel.includes(SUBJECT_MARKER) &&
            rule.style?.length === 1 &&
            rule.style.getPropertyValue('z-index')
        ) {
            try {
                const originalText = rule.cssText;
                owner.deleteRule(i);
                ruleOps.push({ type: 'remove', owner, index: i, originalText });
            } catch {}
            continue;
        }

        // 2) 将第三方扩展的简单全局 `body:has(.ClassName)` 原子改写为零开销属性选择器
        if (!rule.cssRules?.length) {
            const match = sel.match(SIMPLE_BODY_HAS_RE);
            if (match) {
                const className = match[1];
                const pseudo = match[2] || '';
                const attrName = toSafeAttrName(className);
                const originalText = rule.cssText;
                const bodyPart = originalText.slice(originalText.indexOf('{'));
                const replacement = `body[${attrName}="1"]${pseudo} ${bodyPart}`;
                try {
                    owner.insertRule(replacement, i);
                    try {
                        owner.deleteRule(i + 1);
                    } catch {
                        try {
                            owner.deleteRule(i);
                        } catch {}
                        continue;
                    }
                    watchedBodyClasses.set(className, attrName);
                    ruleOps.push({ type: 'rewrite', owner, index: i, originalText });
                } catch {}
                continue;
            }
        }
    }
}

function scanAllStylesheets() {
    if (!mounted) return;
    for (const sheet of document.styleSheets) {
        if (isOwnStyleNode(sheet.ownerNode) || isHostCustomStyle(sheet.ownerNode)) continue;
        if (sheet.disabled) continue;
        if (scannedSheets.has(sheet)) continue;
        try {
            if (!sheet.cssRules) continue;
        } catch {
            scannedSheets.add(sheet);
            continue;
        }
        optimizeRuleList(sheet);
        scannedSheets.add(sheet);
    }
    ensureBodyMutationObserver();
    syncWatchedBodyClasses();
}

function scheduleRescan(delayMs = 50) {
    if (!mounted) return;
    if (rescanTimer) window.clearTimeout(rescanTimer);
    rescanTimer = window.setTimeout(() => {
        rescanTimer = 0;
        scanAllStylesheets();
    }, delayMs);
}

function trackPendingLink(link) {
    if (pendingLinks.has(link)) return;
    const detach = () => {
        const entry = pendingLinks.get(link);
        if (!entry) return;
        link.removeEventListener('load', entry.onLoad);
        link.removeEventListener('error', entry.onError);
        pendingLinks.delete(link);
    };
    const onLoad = () => {
        detach();
        if (mounted) scanAllStylesheets();
    };
    const onError = () => {
        detach();
    };
    pendingLinks.set(link, { onLoad, onError });
    link.addEventListener('load', onLoad, { once: true });
    link.addEventListener('error', onError, { once: true });
}

function restoreOptimizedHasRules() {
    for (let i = ruleOps.length - 1; i >= 0; i--) {
        const op = ruleOps[i];
        try {
            if (op.type === 'rewrite') {
                if (op.index < op.owner.cssRules.length) {
                    op.owner.deleteRule(op.index);
                }
                op.owner.insertRule(op.originalText, Math.min(op.index, op.owner.cssRules.length));
            } else if (op.type === 'remove') {
                op.owner.insertRule(op.originalText, Math.min(op.index, op.owner.cssRules.length));
            }
        } catch {}
    }
    ruleOps.length = 0;

    if (document.body) {
        for (const attr of watchedBodyClasses.values()) {
            document.body.removeAttribute(attr);
        }
    }
    watchedBodyClasses.clear();
}

export function mountIsolation({ isolateCustomStyle: shouldIsolate = true } = {}) {
    isolateCustomStyle = Boolean(shouldIsolate);
    if (mounted) {
        if (isolateCustomStyle) isolateCustomStyleNodes();
        else restoreCustomStyleNodes();
        return;
    }
    mounted = true;

    if (isolateCustomStyle) isolateCustomStyleNodes();
    scanAllStylesheets();

    if (document.head) {
        for (const link of document.head.querySelectorAll('link[rel="stylesheet"]')) {
            if (!isOwnStyleNode(link) && !link.sheet) {
                trackPendingLink(link);
            }
        }
        headObserver = new MutationObserver((mutations) => {
            if (!mounted) return;
            let needRescan = false;
            for (const m of mutations) {
                for (const node of m.addedNodes) {
                    if (isHostCustomStyle(node)) {
                        if (isolateCustomStyle) isolateCustomStyleNodes();
                    } else if (node instanceof HTMLStyleElement && !isOwnStyleNode(node)) {
                        needRescan = true;
                    } else if (
                        node instanceof HTMLLinkElement &&
                        node.rel === 'stylesheet' &&
                        !isOwnStyleNode(node)
                    ) {
                        if (node.sheet) needRescan = true;
                        else trackPendingLink(node);
                    }
                }
            }
            if (needRescan) {
                scheduleRescan(50);
            }
        });
        headObserver.observe(document.head, { childList: true });
    }
}

export function unmountIsolation() {
    if (!mounted) return;
    mounted = false;

    if (rescanTimer) {
        window.clearTimeout(rescanTimer);
        rescanTimer = 0;
    }
    if (syncWatchedRaf) {
        window.cancelAnimationFrame(syncWatchedRaf);
        syncWatchedRaf = 0;
    }
    for (const [link, entry] of pendingLinks) {
        link.removeEventListener('load', entry.onLoad);
        link.removeEventListener('error', entry.onError);
    }
    pendingLinks.clear();

    headObserver?.disconnect();
    headObserver = null;

    bodyMutationObserver?.disconnect();
    bodyMutationObserver = null;

    restoreOptimizedHasRules();
    restoreCustomStyleNodes();
    isolateCustomStyle = true;
    scannedSheets = new WeakSet();
}

export function getIsolationStats() {
    let neutralizedTopbarHasRules = 0;
    let rewrittenBodyHasRules = 0;
    for (const op of ruleOps) {
        if (op.type === 'remove') neutralizedTopbarHasRules++;
        else if (op.type === 'rewrite') rewrittenBodyHasRules++;
    }
    return {
        mounted,
        customStyleIsolated: isolateCustomStyle,
        isolatedCustomStyles: isolatedStyles.size,
        neutralizedTopbarHasRules,
        rewrittenBodyHasRules
    };
}
