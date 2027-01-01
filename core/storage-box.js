/*
 * Virgo UI — 侧边微光轨（Edge Rail · 轻量无侵入悬浮钮镜像模块）
 * - 100% 洁净室独立实现：零 DOM 搬迁、零自动盲扫、零流式全树监听
 * - 收起态：极简贴边磨砂微耳（浅色白瓷磨砂 / 深色黑曜石磨砂 + 内向小尖角），支持上下拖拽与左右弹性吸边
 * - 展开态：桌面与手机统一纤细单列玻璃条（直览洗美图标 + 清晰全名，62vh 限高内部轻滚，底部工具钉死）
 * - 拾取态：最高层级全屏透明拦截护盾（置于 body 末位）+ Shadow DOM / pointer-events:none 穿透识别 + 独立高亮框
 * - 持久回绑：有收纳项时对 body / #movingDivs / 独立第三方父容器保持常驻浅层观察（subtree: false，严排 #chat/#sheld，AI 流式零触发）
 *            并对已绑节点挂载属性守卫抵御行内 !important 与 className 覆写；无收纳项或停用时 100% 断开释放
 */

const ITEMS_STORAGE_KEY = 'virgo-edge-rail-items';
const POS_STORAGE_KEY = 'virgo-edge-rail-pos';

const MOBILE_MEDIA_QUERY = '(max-width: 768px)';
const COARSE_MEDIA_QUERY = '(hover: none) and (pointer: coarse)';
const MAX_ITEMS = 40;
const ATTR_HEAL_WINDOW_MS = 2000;
const ATTR_HEAL_MAX_IN_WINDOW = 20;

const ICON_SVGS = {
    plus: '<svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    edit: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7.5 19l-4 1 1-4Z"/></svg>',
    moveUp: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>',
    moveDown: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
    rename: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>',
    eject: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/></svg>',
    chevronRight: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>',
    check: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
    close: '<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>'
};

// 严格排除 Virgo 自身全部元素与酒馆原生核心界面/抽屉/弹窗/菜单
const EXCLUDED_ANCESTOR_SELECTOR = [
    '[id^="virgo-"]',
    '[id^="virgo_"]',
    '#top-bar',
    '#top-settings-holder',
    '.drawer',
    '.drawer-content',
    '#left-nav-panel',
    '#right-nav-panel',
    '#WorldInfo',
    '#Backgrounds',
    '#PersonaManagement',
    '#rm_extensions_block',
    '#rm_api_block',
    '#user-settings-block',
    '#AdvancedFormatting',
    '#ai-response-configuration',
    '#chat',
    '.welcomePanel',
    '#form_sheld',
    '#send_form',
    '#nonQRFormItems',
    '#qr--bar',
    '#leftSendForm',
    '#rightSendForm',
    '#file_form',
    '.popup',
    'dialog',
    '#dialogue_popup',
    '#shadow_popup',
    '#shadow_select_chat_popup',
    '#select_chat_popup',
    '#character_popup',
    '#bulk_tag_popup',
    '#character_context_menu',
    '#completion_prompt_manager_popup',
    '#floatingPrompt',
    '#cfgConfig',
    '#logprobsViewer',
    '#shadow_dialogue_popup',
    '#curtain',
    '.list-group',
    '#qr-assistant',
    '#quick-reply-backdrop',
    '#options',
    '#extensionsMenu',
    '.autoComplete',
    '.autoComplete-details',
    '.select2-container',
    '.select2-dropdown',
    '#toast-container',
    '#loading_overlay',
    '#preloader',
    '#bg1',
    '#bg_custom',
    '#bg_video',
    '#bg_tabs'
].join(', ');

const ROOT_EXCLUDED_IDS = new Set([
    'sheld',
    'movingDivs',
    'top-bar',
    'top-settings-holder',
    'chat',
    'form_sheld',
    'send_form',
    'bg1',
    'bg_custom',
    'bg_video'
]);

const FA_STYLE_CLASSES = new Set(['fa-solid', 'fa-regular', 'fa-brands', 'fa-light', 'fa-thin', 'fa-duotone', 'fas', 'far', 'fab', 'fal', 'fat', 'fad', 'fa']);
const FA_MODIFIER_RE = /^fa-(?:fw|xs|sm|lg|xl|2xs|2xl|[1-9]0?x|spin|pulse|beat|fade|bounce|flip|shake|border|inverse|ul|li|stack(?:-[12]x)?|pull-(?:left|right)|rotate-(?:90|180|270|by)|sr-only)$/i;

const SAFE_SVG_TAGS = new Set([
    'svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon'
]);

const SAFE_SVG_ATTRS = new Set([
    'viewbox', 'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2',
    'width', 'height', 'points', 'fill', 'stroke', 'stroke-width', 'stroke-linecap',
    'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'fill-rule', 'clip-rule',
    'opacity', 'fill-opacity', 'stroke-opacity', 'transform'
]);

const TRANSIENT_CLASS_RE = /^(?:active|open|opened|closed|hover|focus|focused|selected|hidden|visible|show|shown|disabled|dragging|drag|moving|animate|animated|fade|pulse|bounce|virgo-|is-|has-|fa-|fas$|far$|fab$|fal$|fat$|fad$|fa$)/i;
const GENERIC_CLASS_SET = new Set(['menu_button', 'menu_button_icon', 'interactable', 'right_menu_button', 'mes_button', 'btn', 'button', 'icon', 'fab', 'floating', 'draggable']);
const STABLE_DATA_ATTRS = ['data-extension', 'data-plugin', 'data-plugin-name', 'data-testid', 'data-name', 'data-action', 'data-id', 'data-tool', 'data-role'];

const VERB_PREFIX_RE = /^(?:请|点击|轻点|单击|双击|按此|点此)?(?:打开|关闭|切换|显示\/隐藏|展开\/收起|显示|隐藏|展开|收起|呼出|唤出|开启|进入|查看)(?:\/(?:关闭|隐藏|收起))?[\s:：-]*/;
const PANEL_SUFFIX_RE = /(?:悬浮窗|控制面板|设置面板|功能面板|管理面板|主面板|面板|窗口|侧边栏|工具栏|悬浮球|按钮)$/;
const GENERIC_VISIBLE_LABEL_RE = /^(?:打开|关闭|切换|显示|隐藏|展开|收起|菜单|更多|按钮|open|close|toggle|menu)$/i;
const DISMISS_SUBBUTTON_RE = /(?:close|dismiss|remove|delete|hide|minimize|drag|move|handle|关闭|隐藏|移除|删除|最小化|拖拽|拖动|^[×✕✖✗x\-_])$/i;

function isSafeImageUrl(raw) {
    const s = String(raw || '').trim();
    if (!s || s.length > 16384) return false;
    if (/^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml|avif|x-icon|vnd\.microsoft\.icon)[;,]/i.test(s)) {
        if (/R0lGODlhAQAB|iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB/i.test(s)) return false;
        return true;
    }
    if (/^(?:https?:|blob:|\/|\.\.?\/)/i.test(s)) return true;
    return false;
}

function getParentEl(node) {
    if (!node) return null;
    if (node.parentElement) return node.parentElement;
    return node.parentNode instanceof Element ? node.parentNode : null;
}

function getShadowHost(node) {
    const root = node?.getRootNode?.();
    return root instanceof ShadowRoot && root.host instanceof Element ? root.host : null;
}

const VIRGO_MARKER_CLASSES = new Set(['virgo-rail-src-hidden', 'virgo-rail-just-restored']);

function isVirgoOwnedNode(node) {
    if (!(node instanceof Element)) return false;
    const id = node.id || '';
    if (id.startsWith('virgo-') || id.startsWith('virgo_')) return true;
    for (const cls of node.classList) {
        if (cls.startsWith('virgo-') && !VIRGO_MARKER_CLASSES.has(cls)) return true;
    }
    return false;
}

function isExcludedElement(el) {
    if (!(el instanceof Element)) return true;
    if (el === document.body || el === document.documentElement) return true;
    if (ROOT_EXCLUDED_IDS.has(el.id)) return true;
    if (isVirgoOwnedNode(el)) return true;
    if (el.closest(EXCLUDED_ANCESTOR_SELECTOR)) return true;
    let cur = getParentEl(el);
    while (cur && cur !== document.body) {
        if (isVirgoOwnedNode(cur)) return true;
        cur = getParentEl(cur);
    }
    const host = getShadowHost(el);
    if (host && isExcludedElement(host)) return true;
    return false;
}

function isReasonableButtonBox(rect) {
    if (!rect) return false;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    if (rect.width < 12 || rect.height < 12) return false;
    if (rect.width * rect.height < 220) return false;
    if (rect.width > Math.min(260, vw * 0.62) || rect.height > Math.min(260, vh * 0.48)) return false;
    if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= vw || rect.top >= vh) return false;
    return true;
}

function isFloatingLike(el) {
    if (!(el instanceof Element)) return false;
    let cur = el;
    let depth = 0;
    while (cur && cur !== document.body && depth < 6) {
        try {
            const cs = window.getComputedStyle(cur);
            const pos = cs.position;
            if (pos === 'fixed' || pos === 'absolute' || pos === 'sticky') {
                const r = cur.getBoundingClientRect();
                if (r.width <= 420 && r.height <= 420) return true;
                if (cur === el) return true;
                // 兼容插件挂在全屏透明 pointer-events: none 舞台内的悬浮按钮
                if (pos === 'fixed' && cs.pointerEvents === 'none' && !isExcludedElement(cur)) return true;
            }
        } catch {}
        cur = getParentEl(cur) || getShadowHost(cur);
        depth++;
    }
    return false;
}

function isClickableSemantic(el) {
    if (!(el instanceof Element)) return false;
    const tag = el.tagName;
    if (tag === 'BUTTON' || tag === 'A') return true;
    if (el.getAttribute('role') === 'button') return true;
    if (el.hasAttribute('onclick')) return true;
    const tabIdx = el.getAttribute('tabindex');
    if (tabIdx !== null && tabIdx !== '-1') return true;
    try {
        const cur = window.getComputedStyle(el).cursor;
        if (cur === 'pointer' || cur === 'grab' || cur === 'grabbing') return true;
    } catch {}
    return false;
}

function hasOutOfFlowPopupChild(container, excludeEl = null) {
    if (!(container instanceof Element)) return false;
    for (const ch of container.children) {
        if (ch === excludeEl || isVirgoOwnedNode(ch)) continue;
        let cs;
        try {
            cs = window.getComputedStyle(ch);
        } catch {
            continue;
        }
        if (cs.position !== 'absolute' && cs.position !== 'fixed') continue;
        if (cs.display === 'none') continue;
        const r = ch.getBoundingClientRect();
        if (r.width > 160 || r.height > 160) return true;
    }
    return false;
}

function getRectOverlapRatio(a, b) {
    if (!a || !b || a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) return 0;
    const xOverlap = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
    const yOverlap = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    if (xOverlap <= 0 || yOverlap <= 0) return 0;
    const minArea = Math.min(a.width * a.height, b.width * b.height);
    return minArea > 0 ? (xOverlap * yOverlap) / minArea : 0;
}

function isOutOfFlowPopupLike(cs, rect) {
    if (cs.position !== 'absolute' && cs.position !== 'fixed') return false;
    return rect.width > 160 || rect.height > 160;
}

function hasBlockingNonOverlappingSibling(container, excludeEl, refRect) {
    for (const sib of container.children) {
        if (sib === excludeEl || sib.contains(excludeEl) || isVirgoOwnedNode(sib)) continue;
        if (sib.hasAttribute('data-virgo-rail-bound') || sib.hasAttribute('data-virgo-rail-companion')) {
            continue;
        }
        let cs;
        let sibRect;
        try {
            cs = window.getComputedStyle(sib);
            sibRect = sib.getBoundingClientRect();
        } catch {
            return true;
        }
        if (cs.display === 'none') continue;
        if (isOutOfFlowPopupLike(cs, sibRect)) continue;
        if (cs.visibility === 'hidden' || cs.pointerEvents === 'none' || parseFloat(cs.opacity) <= 0.02) {
            continue;
        }
        if (getRectOverlapRatio(refRect, sibRect) >= 0.25) continue;
        return true;
    }
    return false;
}

function inspectCompactFloatingPod(el) {
    if (!(el instanceof Element) || !el.isConnected) return null;
    let elRect;
    try {
        elRect = el.getBoundingClientRect();
    } catch {
        return null;
    }

    // 定位紧邻的紧凑单悬浮舱包装容器（直接 fixed/absolute 父级，或经由一层 <=84px 单按钮 relative 壳到达 fixed 舱）
    const directParent = getParentEl(el);
    let wrap = directParent;
    if (!wrap || wrap === document.body || wrap === document.documentElement || isExcludedElement(wrap)) {
        return null;
    }
    let wrapCs;
    let wrapRect;
    try {
        wrapCs = window.getComputedStyle(wrap);
        wrapRect = wrap.getBoundingClientRect();
    } catch {
        return null;
    }

    if (wrapCs.position !== 'fixed' && wrapCs.position !== 'absolute') {
        // 严禁把包含独立并排/纵排兄弟按钮的中间行容器（如 .fixed-pod > .inner-row > [btnA, btnB]）误认成单按钮壳
        if (hasBlockingNonOverlappingSibling(wrap, el, elRect)) return null;
        const gp = getParentEl(wrap);
        if (
            gp &&
            gp !== document.body &&
            gp !== document.documentElement &&
            !isExcludedElement(gp) &&
            wrapRect.width > 0 &&
            wrapRect.height > 0 &&
            wrapRect.width <= 84 &&
            wrapRect.height <= 84
        ) {
            try {
                const gpCs = window.getComputedStyle(gp);
                const gpRect = gp.getBoundingClientRect();
                const gpZeroAnchor = gpCs.position === 'fixed' && gpRect.width === 0 && gpRect.height === 0;
                if (
                    gpCs.position === 'fixed' &&
                    (gpZeroAnchor || (gpRect.width > 0 && gpRect.height > 0 && gpRect.width <= 120 && gpRect.height <= 120))
                ) {
                    wrap = gp;
                    wrapCs = gpCs;
                    wrapRect = gpRect;
                } else {
                    return null;
                }
            } catch {
                return null;
            }
        } else {
            return null;
        }
    }

    if (wrap.hasAttribute('data-virgo-rail-bound')) return null;
    const isZeroFixedAnchor = wrapCs.position === 'fixed' && wrapRect.width === 0 && wrapRect.height === 0;
    if (!isZeroFixedAnchor && (wrapRect.width <= 0 || wrapRect.height <= 0 || wrapRect.width > 120 || wrapRect.height > 120)) {
        return null;
    }

    // 严格核查容器全部兄弟节点：严禁误伤多按钮悬浮工具栏（如并排/纵排独立按钮组）
    let effectiveRect = elRect;
    if (directParent && directParent !== wrap && wrap.contains(directParent)) {
        try {
            effectiveRect = directParent.getBoundingClientRect();
        } catch {}
    }

    const companions = [];
    const compactPodForOverlap = wrapRect.width <= 84 && wrapRect.height <= 84;
    for (const sib of wrap.children) {
        if (sib === el || sib.contains(el) || isVirgoOwnedNode(sib)) continue;
        if (sib.hasAttribute('data-virgo-rail-bound') || sib.hasAttribute('data-virgo-rail-companion')) {
            continue;
        }
        let cs;
        let sibRect;
        try {
            cs = window.getComputedStyle(sib);
            sibRect = sib.getBoundingClientRect();
        } catch {
            return null;
        }
        if (cs.display === 'none') continue;

        // 1. 紧凑单舱内与已收纳按钮物理重叠的孪生触发器（如展开态悬浮球 + 贴边态书签耳）
        if (
            compactPodForOverlap &&
            sibRect.width >= 12 &&
            sibRect.height >= 12 &&
            sibRect.width <= 100 &&
            sibRect.height <= 100 &&
            !isOutOfFlowPopupLike(cs, sibRect) &&
            getRectOverlapRatio(effectiveRect, sibRect) >= 0.25
        ) {
            companions.push(sib);
            continue;
        }

        // 2. 脱离文档流的独立弹窗/迷你战术窗（打开时自带 pointer-events: auto 或经 :where 零权重恢复，绝不隐身它）
        if (isOutOfFlowPopupLike(cs, sibRect)) {
            continue;
        }

        // 3. 原本即非交互/隐藏的辅助节点
        if (cs.visibility === 'hidden' || cs.pointerEvents === 'none' || parseFloat(cs.opacity) <= 0.02) {
            continue;
        }

        // 发现非重叠的独立可见交互兄弟节点 -> 属于多按钮工具栏，绝不干预容器与兄弟按钮
        return null;
    }

    if (
        directParent &&
        directParent !== wrap &&
        wrap.contains(directParent) &&
        !directParent.hasAttribute('data-virgo-rail-bound') &&
        !directParent.hasAttribute('data-virgo-rail-companion') &&
        ![...directParent.children].some((ch) => ch !== el && !isVirgoOwnedNode(ch))
    ) {
        companions.push(directParent);
    }

    // 仅对原本具备命中面积且非 pointer-events: none 的外壳施加透传，绝不改写原生即 pointer-events: none 的包装层
    const needWrapperPassthrough = !isZeroFixedAnchor &&
        (wrap.getAttribute('data-virgo-rail-pod') === '1' || wrapCs.pointerEvents !== 'none');

    return {
        wrap: needWrapperPassthrough ? wrap : null,
        observeRoot: wrap,
        companions
    };
}

function resolvePickTarget(rawTarget) {
    if (!(rawTarget instanceof Element)) return null;
    if (isExcludedElement(rawTarget)) return null;

    let cur = rawTarget;
    let best = null;
    let depth = 0;

    while (cur && cur !== document.body && cur !== document.documentElement && depth < 6) {
        if (isExcludedElement(cur)) return null;
        if (cur.hasAttribute('data-virgo-rail-bound') || cur.hasAttribute('data-virgo-rail-companion')) return null;

        const rect = cur.getBoundingClientRect();
        if (!isReasonableButtonBox(rect)) {
            if (rect.width > 260 || rect.height > 260) break;
            cur = getParentEl(cur);
            depth++;
            continue;
        }

        let cs;
        try {
            cs = window.getComputedStyle(cur);
        } catch {
            break;
        }
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) <= 0.02) {
            return null;
        }

        const floating = cs.position === 'fixed' || cs.position === 'absolute' || isFloatingLike(cur);
        if (floating) {
            if (isClickableSemantic(cur) || cur.id || cs.position === 'fixed' || cs.position === 'absolute') {
                // 若外层 fixed 舱内含脱离文档流的独立弹出窗/迷你 HUD（如 .ta-mini-hud），且已命中内层主触发球/书签，
                // 则停在内层触发节点（配合外层容器 pointer-events 穿透与重叠孪生触发器同步隐身），防止隐身整舱误杀弹窗或丢 onclick
                if (best && best !== cur && cs.position === 'fixed' && hasOutOfFlowPopupChild(cur, best)) {
                    break;
                }
                best = cur;
                if (cs.position === 'fixed' || cs.position === 'absolute') break;
                const parent = getParentEl(cur);
                if (parent && parent.querySelectorAll('button, a, [role="button"]').length > 1) {
                    break;
                }
            } else if (!best || (!isClickableSemantic(best) && (best.tagName === 'IMG' || best.tagName === 'SVG'))) {
                best = cur;
            }
        }
        cur = getParentEl(cur);
        depth++;
    }

    if (!best || isExcludedElement(best)) return null;
    return best;
}

function extractCleanText(el) {
    if (!(el instanceof Element)) return '';
    const clone = el.cloneNode(true);
    clone.querySelectorAll?.('style, script, svg, noscript').forEach((n) => n.remove());
    return String(clone.textContent || '').replace(/\s+/g, ' ').trim();
}

function stripLeadingEmoji(str) {
    return String(str || '').replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '').trim();
}

function condenseVerboseActionLabel(raw) {
    let text = stripLeadingEmoji(String(raw || '').replace(/[\r\n\t]+/g, ' ').trim());
    if (!text) return '';
    const noPrefix = text.replace(VERB_PREFIX_RE, '').trim();
    if (noPrefix.length >= 2) text = noPrefix;
    if (text.length >= 5) {
        const noSuffix = text.replace(PANEL_SUFFIX_RE, '').trim();
        if (noSuffix.length >= 2) text = noSuffix;
    }
    return text;
}

function isConciseVisibleText(text) {
    const cleaned = stripLeadingEmoji(text);
    if (!cleaned || cleaned.length < 2 || cleaned.length > 12) return false;
    if (GENERIC_VISIBLE_LABEL_RE.test(cleaned)) return false;
    return /[\p{Script=Han}A-Za-z]/u.test(cleaned);
}

function deriveDefaultLabel(el) {
    const visibleText = extractCleanText(el);
    const explicitPlugin = el.getAttribute('data-plugin-name');
    const tooltipCandidates = [
        el.getAttribute('aria-label'),
        el.getAttribute('title'),
        el.getAttribute('data-title'),
        el.getAttribute('data-tooltip')
    ];

    if (explicitPlugin) {
        const c = condenseVerboseActionLabel(explicitPlugin) || explicitPlugin.trim();
        if (c) return c.slice(0, 18);
    }

    if (isConciseVisibleText(visibleText)) {
        const c = condenseVerboseActionLabel(visibleText) || stripLeadingEmoji(visibleText);
        if (c) return c.slice(0, 18);
    }

    for (const raw of tooltipCandidates) {
        if (!raw) continue;
        const c = condenseVerboseActionLabel(raw) || String(raw).replace(/[\r\n\t]+/g, ' ').trim();
        if (c) return c.slice(0, 18);
    }

    const fallbacks = [
        el.querySelector?.('img')?.getAttribute('alt'),
        visibleText,
        isStableId(el.id) ? el.id.replace(/[-_]+/g, ' ').trim() : ''
    ];
    for (const raw of fallbacks) {
        const cleaned = String(raw || '').replace(/[\r\n\t]+/g, ' ').trim();
        if (!cleaned) continue;
        const picked = condenseVerboseActionLabel(cleaned) || stripLeadingEmoji(cleaned) || cleaned;
        if (picked) return picked.slice(0, 18);
    }
    return '扩展按钮';
}

function findFirstEmoji(str) {
    const m = String(str || '').match(/\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*/u);
    return m ? m[0] : '';
}

function extractMonogram(label, el) {
    const rawVisible = extractCleanText(el);
    const emoji = findFirstEmoji(rawVisible) || findFirstEmoji(label);
    if (emoji) return { type: 'emoji', value: emoji };
    const cleaned = condenseVerboseActionLabel(label) || String(label || rawVisible || '').trim();
    const m = cleaned.match(/[\p{Script=Han}A-Za-z0-9]/u);
    return { type: 'mono', value: m ? m[0].toUpperCase() : '项' };
}

function findFaClasses(el) {
    const targets = [el, ...el.querySelectorAll('i, span, div, a, button')];
    for (const node of targets) {
        if (!(node instanceof Element) || !node.classList?.length) continue;
        let styleCls = '';
        let glyphCls = '';
        for (const cls of node.classList) {
            if (FA_STYLE_CLASSES.has(cls)) {
                if (!styleCls || cls.length > styleCls.length) styleCls = cls;
            } else if (/^fa-[a-z0-9-]+$/i.test(cls) && !FA_MODIFIER_RE.test(cls)) {
                glyphCls = cls;
            }
        }
        if (glyphCls) {
            return `${styleCls || 'fa-solid'} ${glyphCls}`;
        }
    }
    return '';
}

function extractBgImageUrl(el) {
    const candidates = [el];
    let count = 0;
    for (const node of el.querySelectorAll('*')) {
        candidates.push(node);
        if (++count >= 16) break;
    }
    for (const node of candidates) {
        if (!(node instanceof Element)) continue;
        let bg = '';
        try {
            bg = window.getComputedStyle(node).backgroundImage || '';
        } catch {
            continue;
        }
        if (!bg || bg === 'none') continue;
        const m = bg.match(/url\(\s*(['"]?)(.*?)\1\s*\)/i);
        if (m && isSafeImageUrl(m[2])) {
            return m[2];
        }
    }
    return '';
}

function resolveSvgUseTarget(useNode) {
    const href = (useNode.getAttribute('href') || useNode.getAttribute('xlink:href') || '').trim();
    if (!href.startsWith('#') || href.length < 2) return null;
    const id = href.slice(1);
    try {
        const root = useNode.getRootNode?.();
        if (root && typeof root.getElementById === 'function') {
            const local = root.getElementById(id);
            if (local) return local;
        }
        return document.getElementById(id);
    } catch {
        return null;
    }
}

function computeSvgSignature(el) {
    const svg = el.matches?.('svg') ? el : el.querySelector?.('svg');
    if (!(svg instanceof SVGElement)) return '';
    const parts = [];
    const vb = (svg.getAttribute('viewBox') || '').trim();
    if (vb) parts.push(`vb:${vb}`);
    const useEl = svg.querySelector('use');
    if (useEl) {
        const href = (useEl.getAttribute('href') || useEl.getAttribute('xlink:href') || '').trim();
        if (href) parts.push(`u:${href.slice(0, 24)}`);
    }
    const paths = svg.querySelectorAll('path, circle, rect, polygon, line');
    let added = 0;
    for (const p of paths) {
        const tag = String(p.localName || '').toLowerCase();
        const sig = tag === 'path'
            ? (p.getAttribute('d') || '').replace(/\s+/g, '').slice(0, 18)
            : `${p.getAttribute('cx') || p.getAttribute('x') || ''},${p.getAttribute('r') || p.getAttribute('width') || ''}`;
        parts.push(`${tag[0]}:${sig}`);
        if (++added >= 2) break;
    }
    parts.push(`n:${paths.length}`);
    return parts.join('|').slice(0, 72);
}

function shortHashStr(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
}

function computeImageSignature(el) {
    const imgEl = el.matches?.('img') ? el : el.querySelector?.('img');
    const rawSrc = imgEl
        ? (imgEl.dataset?.baiBaiToolkitLazyAvatarSrc || imgEl.dataset?.src || imgEl.getAttribute('src') || imgEl.currentSrc || '')
        : extractBgImageUrl(el);
    if (!rawSrc || !isSafeImageUrl(rawSrc)) return '';
    if (rawSrc.startsWith('data:')) {
        return `data:${rawSrc.length}:${shortHashStr(rawSrc.slice(0, 256))}`;
    }
    try {
        const u = new URL(rawSrc, window.location.href);
        return `${u.pathname.slice(-48)}`.slice(0, 64);
    } catch {
        return rawSrc.slice(0, 64);
    }
}

function sanitizeSvgNode(srcSvg) {
    if (!(srcSvg instanceof SVGElement)) return null;
    const SVG_NS = 'http://www.w3.org/2000/svg';

    let resolvedViewBox = srcSvg.getAttribute('viewBox') || '';
    const colorSet = new Set();
    const inspectColors = (node, depth = 0) => {
        if (!node || depth > 8) return;
        const tag = String(node.localName || '').toLowerCase();
        if (tag === 'use') {
            const ref = resolveSvgUseTarget(node);
            if (ref) {
                if (!resolvedViewBox && ref.getAttribute?.('viewBox')) {
                    resolvedViewBox = ref.getAttribute('viewBox');
                }
                inspectColors(ref, depth + 1);
            }
            return;
        }
        for (const attr of ['fill', 'stroke']) {
            const v = (node.getAttribute?.(attr) || '').trim().toLowerCase();
            if (v && v !== 'none' && v !== 'transparent' && v !== 'currentcolor' && !v.startsWith('url(')) {
                colorSet.add(v);
            }
        }
        for (const ch of node.children || []) inspectColors(ch, depth + 1);
    };
    inspectColors(srcSvg, 0);
    const monochrome = colorSet.size <= 1;

    const cloneRec = (node, depth) => {
        if (depth > 8) return null;
        const tag = String(node.localName || '').toLowerCase();
        if (tag === 'use') {
            const ref = resolveSvgUseTarget(node);
            if (!ref) return null;
            const g = document.createElementNS(SVG_NS, 'g');
            const x = parseFloat(node.getAttribute('x') || '0');
            const y = parseFloat(node.getAttribute('y') || '0');
            if ((Number.isFinite(x) && x !== 0) || (Number.isFinite(y) && y !== 0)) {
                g.setAttribute('transform', `translate(${x || 0}, ${y || 0})`);
            }
            const refTag = String(ref.localName || '').toLowerCase();
            if (refTag === 'symbol' || refTag === 'svg') {
                for (const ch of ref.children) {
                    const childOut = cloneRec(ch, depth + 1);
                    if (childOut) g.appendChild(childOut);
                }
                return g.childElementCount > 0 ? g : null;
            }
            const clonedRef = cloneRec(ref, depth + 1);
            if (clonedRef) g.appendChild(clonedRef);
            return g.childElementCount > 0 ? g : null;
        }

        if (!SAFE_SVG_TAGS.has(tag)) return null;
        const out = document.createElementNS(SVG_NS, tag);

        for (const attr of node.attributes) {
            const name = attr.name.toLowerCase();
            if (!SAFE_SVG_ATTRS.has(name)) continue;
            let val = String(attr.value || '').trim();
            if (!val || /url\s*\(|javascript:|expression\s*\(/i.test(val)) continue;
            if (monochrome && (name === 'fill' || name === 'stroke')) {
                const lower = val.toLowerCase();
                if (lower !== 'none' && lower !== 'transparent') {
                    val = 'currentColor';
                }
            }
            out.setAttribute(attr.name === 'viewBox' || name === 'viewbox' ? 'viewBox' : attr.name, val);
        }

        for (const ch of node.children) {
            const childOut = cloneRec(ch, depth + 1);
            if (childOut) out.appendChild(childOut);
        }
        return out;
    };

    const safeSvg = cloneRec(srcSvg, 0);
    if (!safeSvg || safeSvg.childElementCount === 0) return null;

    if (monochrome && !safeSvg.hasAttribute('fill')) {
        let srcFill = '';
        try {
            srcFill = String(window.getComputedStyle(srcSvg).fill || '').toLowerCase();
        } catch {}
        safeSvg.setAttribute('fill', srcFill === 'none' ? 'none' : 'currentColor');
    }

    if (!safeSvg.getAttribute('viewBox')) {
        if (resolvedViewBox) {
            safeSvg.setAttribute('viewBox', resolvedViewBox);
        } else {
            const w = parseFloat(srcSvg.getAttribute('width')) || srcSvg.getBoundingClientRect?.().width || 24;
            const h = parseFloat(srcSvg.getAttribute('height')) || srcSvg.getBoundingClientRect?.().height || 24;
            safeSvg.setAttribute('viewBox', `0 0 ${Math.max(1, Math.round(w))} ${Math.max(1, Math.round(h))}`);
        }
    }
    safeSvg.setAttribute('width', '15');
    safeSvg.setAttribute('height', '15');
    safeSvg.setAttribute('aria-hidden', 'true');
    safeSvg.removeAttribute('style');
    safeSvg.removeAttribute('class');
    return safeSvg;
}

/**
 * 按严格降级顺序提取并洗美第三方按钮图标：
 * img → 安全克隆 svg（含 <use> 展开）→ FontAwesome 类 → 深层 background-image → Emoji / 智能首字徽章
 */
function buildHarmonizedWell(srcEl, label, fallbackHint) {
    const well = document.createElement('span');
    well.className = 'virgo-rail-well';

    if (srcEl instanceof Element) {
        // 1. img
        const imgEl = srcEl.matches('img') ? srcEl : srcEl.querySelector('img');
        if (imgEl) {
            const imgSrc = imgEl.dataset?.baiBaiToolkitLazyAvatarSrc
                || imgEl.dataset?.src
                || imgEl.currentSrc
                || imgEl.getAttribute('src')
                || '';
            if (isSafeImageUrl(imgSrc)) {
                well.classList.add('is-img');
                const img = document.createElement('img');
                img.src = imgSrc;
                img.alt = '';
                img.decoding = 'async';
                well.appendChild(img);
                return well;
            }
        }

        // 2. 安全克隆 svg
        const svgEl = srcEl.matches('svg') ? srcEl : srcEl.querySelector('svg');
        if (svgEl) {
            const safeSvg = sanitizeSvgNode(svgEl);
            if (safeSvg) {
                well.classList.add('is-svg');
                well.appendChild(safeSvg);
                return well;
            }
        }

        // 3. FontAwesome 类
        const faCls = findFaClasses(srcEl);
        if (faCls) {
            well.classList.add('is-fa');
            const icon = document.createElement('i');
            icon.className = faCls;
            icon.setAttribute('aria-hidden', 'true');
            well.appendChild(icon);
            return well;
        }

        // 4. background-image（支持深层图标子节点）
        const bgUrl = extractBgImageUrl(srcEl);
        if (bgUrl) {
            well.classList.add('is-img', 'is-bg-img');
            const safeCssUrl = bgUrl.replace(/["\\()]/g, '\\$&');
            well.style.backgroundImage = `url("${safeCssUrl}")`;
            return well;
        }
    } else if (fallbackHint?.fa) {
        well.classList.add('is-fa');
        const icon = document.createElement('i');
        icon.className = fallbackHint.fa;
        icon.setAttribute('aria-hidden', 'true');
        well.appendChild(icon);
        return well;
    }

    // 5. Emoji / 智能首字徽章
    const mono = extractMonogram(label, srcEl);
    if (mono.type === 'emoji') {
        well.classList.add('is-emoji');
        const span = document.createElement('span');
        span.className = 'virgo-rail-well-emoji';
        span.textContent = mono.value;
        well.appendChild(span);
    } else {
        well.classList.add('is-mono');
        const span = document.createElement('span');
        span.className = 'virgo-rail-well-mono';
        span.textContent = mono.value;
        well.appendChild(span);
    }
    return well;
}

/**
 * 严格判定稳定 ID：拦截 UUID、框架自动 ID、带时间戳/长数字后缀及随机短串后缀
 */
function isStableId(id) {
    if (!id || typeof id !== 'string' || id.length > 80) return false;
    // 框架自动生成 ID（React :r1a: / Radix / Vue）
    if (/^:r[0-9a-z]+:$/i.test(id) || /^radix-/i.test(id)) return false;
    // 完整或内嵌 UUID
    if (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(id)) return false;
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(id)) return false;
    // 纯长数字或带分隔符的时间戳/长随机数字段（如 fab-1735204800 / btn1735204800 / el-20261226）
    if (/(?:^|[-_.:])\d{8,}(?:$|[-_.:])/.test(id) || /\d{10,}/.test(id)) return false;
    // 尾部混含数字与十六进制字母的随机哈希段（如 ext-a9f3c2e1，避免误伤纯英文单词如 btn-fade）
    if (/[-_](?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{6,}$/i.test(id)) return false;
    // 尾部混含数字与字母的 7+ 位随机串（如 widget_k9m2p7q）
    if (/[-_](?=[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{7,}$/i.test(id)) return false;
    return true;
}

function getEdgeHint(el) {
    try {
        const r = el.getBoundingClientRect();
        const vw = window.innerWidth || 1280;
        const cx = r.left + r.width / 2;
        if (cx < vw * 0.35) return 'left';
        if (cx > vw * 0.65) return 'right';
        return 'center';
    } catch {
        return '';
    }
}

function getSiblingTagIndex(el) {
    const parent = getParentEl(el);
    if (!parent) return -1;
    let idx = 0;
    for (const ch of parent.children) {
        if (ch === el) return idx;
        if (ch.tagName === el.tagName) idx++;
    }
    return -1;
}

function buildFingerprint(el) {
    const stableClasses = [];
    for (const cls of el.classList || []) {
        if (!cls || cls.length > 48 || TRANSIENT_CLASS_RE.test(cls) || GENERIC_CLASS_SET.has(cls)) continue;
        if (/^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(cls)) stableClasses.push(cls);
        if (stableClasses.length >= 4) break;
    }
    const dataAttrs = {};
    for (const attr of STABLE_DATA_ATTRS) {
        const v = el.getAttribute(attr);
        if (v && v.length <= 64) dataAttrs[attr] = v;
    }
    const parent = getParentEl(el);
    const parentId = parent && isStableId(parent.id) ? parent.id : '';
    const shadowHost = getShadowHost(el);
    const shadowHostId = shadowHost && isStableId(shadowHost.id) ? shadowHost.id : '';
    const text = extractCleanText(el).slice(0, 24);
    const fa = findFaClasses(el);
    const svgSig = computeSvgSignature(el);
    const imgSig = computeImageSignature(el);
    return {
        id: isStableId(el.id) ? el.id : '',
        tag: el.tagName.toLowerCase(),
        classes: stableClasses,
        data: dataAttrs,
        fa,
        svgSig,
        imgSig,
        aria: (el.getAttribute('aria-label') || '').slice(0, 40),
        title: (el.getAttribute('title') || '').slice(0, 40),
        text,
        parentId,
        shadowHostId,
        edgeHint: getEdgeHint(el),
        domIdx: getSiblingTagIndex(el)
    };
}

function fingerprintKey(fp) {
    if (fp.id) return `id:${fp.id}`;
    const dataPart = Object.entries(fp.data || {}).sort().map(([k, v]) => `${k}=${v}`).join('&');
    const clsPart = (fp.classes || []).slice().sort().join('.');
    return `sig:${fp.tag}|${fp.shadowHostId || ''}|${fp.parentId || ''}|${clsPart}|${dataPart}|${fp.fa || ''}|${fp.svgSig || ''}|${fp.imgSig || ''}|${fp.aria || ''}|${fp.title || ''}|${fp.text || ''}`;
}

function collectBareFloatingCandidates(rootDoc, tagLower, fp) {
    const out = [];
    const seen = new Set();
    const pushIfCandidate = (el) => {
        if (!(el instanceof Element) || seen.has(el)) return;
        seen.add(el);
        if (isExcludedElement(el)) return;
        if (el.tagName.toLowerCase() !== tagLower) return;
        if (isStableId(el.id)) return;
        if (!isFloatingLike(el)) return;
        out.push(el);
    };

    const scanContainerShallow = (container, allowOneMoreLevel) => {
        if (!(container instanceof Element || container instanceof ShadowRoot)) return;
        for (const ch of container.children) {
            if (isExcludedElement(ch)) continue;
            pushIfCandidate(ch);
            if (allowOneMoreLevel && ch.childElementCount > 0 && ch.childElementCount <= 24) {
                // 兼容独立悬浮包装容器（如全屏透明浮层或悬浮条容器）内的 1 级子按钮，绝不进入 #chat/#sheld
                let pos = '';
                try {
                    pos = window.getComputedStyle(ch).position;
                } catch {}
                if (pos === 'fixed' || pos === 'absolute' || ch.id === fp.parentId) {
                    for (const sub of ch.children) {
                        if (!isExcludedElement(sub)) pushIfCandidate(sub);
                    }
                }
            }
        }
    };

    if (rootDoc instanceof ShadowRoot) {
        scanContainerShallow(rootDoc, true);
        return out;
    }

    if (fp.parentId) {
        const p = document.getElementById(fp.parentId);
        if (p && !isExcludedElement(p)) scanContainerShallow(p, false);
    }
    scanContainerShallow(document.body, true);
    const movingDivs = document.getElementById('movingDivs');
    if (movingDivs) scanContainerShallow(movingDivs, true);
    return out;
}

function escapeCssAttrValue(v) {
    return String(v)
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\r/g, '\\d ')
        .replace(/\n/g, '\\a ');
}

function findElementByFingerprint(fp, usedElements) {
    if (!fp || typeof fp !== 'object') return null;

    const searchRoot = fp.shadowHostId
        ? document.getElementById(fp.shadowHostId)?.shadowRoot || null
        : document;
    if (!searchRoot) return null;

    // 1. 精确 ID 直查（O(1)）：拥有稳定 ID 的节点只认精确 ID，未挂载前绝不模糊误绑到共享通用类的其他按钮
    if (fp.id) {
        const byId = typeof searchRoot.getElementById === 'function'
            ? searchRoot.getElementById(fp.id)
            : searchRoot.querySelector(`#${CSS.escape ? CSS.escape(fp.id) : fp.id}`);
        if (byId && !usedElements.has(byId) && !isExcludedElement(byId)) {
            return byId;
        }
        return null;
    }

    // 2. 无稳定 ID 时的多维特征匹配（选择器窄查 + 无类无属性裸悬浮钮浅层兜底）
    const tagSel = typeof fp.tag === 'string' && /^[a-z][a-z0-9-]*$/i.test(fp.tag) ? fp.tag : '*';
    const selectors = [];
    for (const [k, v] of Object.entries(fp.data || {})) {
        if (typeof v !== 'string') continue;
        selectors.push(`${tagSel}[${k}="${escapeCssAttrValue(v)}"]`);
    }
    if (Array.isArray(fp.classes) && fp.classes.length) {
        const escCls = fp.classes.map((c) => `.${CSS.escape ? CSS.escape(c) : c}`).join('');
        selectors.push(`${tagSel}${escCls}`);
    }
    if (typeof fp.aria === 'string' && fp.aria) {
        const op = fp.aria.length >= 40 ? '^=' : '=';
        selectors.push(`${tagSel}[aria-label${op}"${escapeCssAttrValue(fp.aria)}"]`);
    }
    if (typeof fp.title === 'string' && fp.title) {
        const op = fp.title.length >= 40 ? '^=' : '=';
        selectors.push(`${tagSel}[title${op}"${escapeCssAttrValue(fp.title)}"]`);
    }

    const candidates = new Set();
    for (const sel of selectors) {
        try {
            for (const el of searchRoot.querySelectorAll(sel)) {
                if (!usedElements.has(el) && !isExcludedElement(el) && !isStableId(el.id)) {
                    candidates.add(el);
                }
            }
        } catch {}
    }

    // 兜底：无稳定 id/特有 class/aria/title、仅靠内联 position: fixed + 短文本（如 FX、助）或内联 svg/img/fa 渲染的脚本悬浮钮
    const hasContentSignal = Boolean(fp.text || fp.svgSig || fp.imgSig || fp.fa);
    if (candidates.size === 0 && hasContentSignal) {
        for (const el of collectBareFloatingCandidates(searchRoot, fp.tag, fp)) {
            if (!usedElements.has(el)) candidates.add(el);
        }
    }

    if (candidates.size === 0) return null;

    let bestEl = null;
    let bestScore = 0;

    for (const el of candidates) {
        let score = 0;
        let distinctSignals = 0;
        const parent = getParentEl(el);

        if (fp.parentId && parent?.id === fp.parentId) {
            score += 3;
            distinctSignals++;
        }
        for (const [k, v] of Object.entries(fp.data || {})) {
            if (el.getAttribute(k) === v) {
                score += 5;
                distinctSignals++;
            }
        }
        if (fp.classes?.length) {
            const hits = fp.classes.filter((c) => el.classList.contains(c)).length;
            if (hits === fp.classes.length) {
                score += 4;
                distinctSignals++;
            } else if (hits > 0) {
                score += 1;
            }
        }
        if (fp.fa && findFaClasses(el) === fp.fa) {
            score += 5;
            distinctSignals++;
        }
        if (fp.svgSig && computeSvgSignature(el) === fp.svgSig) {
            score += 5;
            distinctSignals++;
        }
        if (fp.imgSig && computeImageSignature(el) === fp.imgSig) {
            score += 5;
            distinctSignals++;
        }
        if (fp.aria && (el.getAttribute('aria-label') || '').slice(0, 40) === fp.aria) {
            score += 5;
            distinctSignals++;
        }
        if (fp.title && (el.getAttribute('title') || '').slice(0, 40) === fp.title) {
            score += 4;
            distinctSignals++;
        }
        if (fp.text && extractCleanText(el).slice(0, 24) === fp.text) {
            score += 5;
            distinctSignals++;
        }

        // 若该候选确实匹配到至少一项核心内容/属性信号，再叠加位置与同级索引作为温和消歧（防同类名纯图标撞车）
        if (distinctSignals >= 1) {
            if (isFloatingLike(el)) score += 1;
            if (fp.edgeHint && getEdgeHint(el) === fp.edgeHint) score += 1.5;
            if (Number.isInteger(fp.domIdx) && fp.domIdx >= 0 && getSiblingTagIndex(el) === fp.domIdx) score += 1.2;
        }

        const bareFloatingPass = selectors.length === 0 && distinctSignals >= 1 && isFloatingLike(el) && score >= 6;
        if (distinctSignals >= 2 || score >= 6 || bareFloatingPass) {
            if (score > bestScore) {
                bestScore = score;
                bestEl = el;
            }
        }
    }

    return bestScore >= 5 ? bestEl : null;
}

function sanitizeStoredFp(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const str = (v, max = 128) => (typeof v === 'string' ? v.slice(0, max) : '');
    const tag = str(raw.tag, 32).toLowerCase().replace(/[^a-z0-9-]/g, '');
    const id = str(raw.id, 128);
    if (!tag && !id) return null;
    const classes = Array.isArray(raw.classes)
        ? raw.classes.filter((c) => typeof c === 'string' && c.length > 0 && c.length <= 48).slice(0, 8)
        : [];
    const data = {};
    if (raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data)) {
        for (const [k, v] of Object.entries(raw.data)) {
            if (typeof k === 'string' && typeof v === 'string' && /^[a-zA-Z0-9_-]+$/.test(k) && v.length <= 128) {
                data[k] = v;
            }
        }
    }
    return {
        id,
        tag: tag || 'div',
        classes,
        data,
        fa: str(raw.fa, 128),
        svgSig: str(raw.svgSig, 128),
        imgSig: str(raw.imgSig, 256),
        aria: str(raw.aria, 40),
        title: str(raw.title, 40),
        text: str(raw.text, 24),
        parentId: str(raw.parentId, 128),
        shadowHostId: str(raw.shadowHostId, 128),
        edgeHint: str(raw.edgeHint, 16),
        domIdx: Number.isInteger(raw.domIdx) && raw.domIdx >= 0 ? raw.domIdx : -1
    };
}

function readStoredItems() {
    try {
        const raw = window.localStorage.getItem(ITEMS_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        const seenKeys = new Set();
        const out = [];
        for (const x of parsed) {
            if (out.length >= MAX_ITEMS) break;
            if (!x || typeof x.key !== 'string' || !x.key || seenKeys.has(x.key)) continue;
            const fp = sanitizeStoredFp(x.fp);
            if (!fp) continue;
            seenKeys.add(x.key);
            out.push({
                key: x.key,
                label: String(x.label || '扩展按钮').slice(0, 20),
                fp,
                fa: typeof x.fa === 'string' ? x.fa : ''
            });
        }
        return out;
    } catch {
        return [];
    }
}

function writeStoredItems(items) {
    try {
        const payload = items.slice(0, MAX_ITEMS).map((x) => ({
            key: x.key,
            label: x.label,
            fp: x.fp,
            fa: x.fa || ''
        }));
        window.localStorage.setItem(ITEMS_STORAGE_KEY, JSON.stringify(payload));
    } catch {}
}

function readStoredPos() {
    try {
        const raw = window.localStorage.getItem(POS_STORAGE_KEY);
        if (!raw) return { edge: 'right', topRatio: 0.44 };
        const p = JSON.parse(raw);
        const edge = p?.edge === 'left' ? 'left' : 'right';
        const ratio = Number(p?.topRatio);
        return {
            edge,
            topRatio: Number.isFinite(ratio) ? Math.max(0.12, Math.min(0.82, ratio)) : 0.44
        };
    } catch {
        return { edge: 'right', topRatio: 0.44 };
    }
}

function writeStoredPos(pos) {
    try {
        window.localStorage.setItem(POS_STORAGE_KEY, JSON.stringify({
            edge: pos.edge === 'left' ? 'left' : 'right',
            topRatio: Number(pos.topRatio.toFixed(4))
        }));
    } catch {}
}

function isDismissLikeSubButton(btn) {
    const signals = [
        btn.id,
        typeof btn.className === 'string' ? btn.className : '',
        btn.getAttribute('aria-label'),
        btn.getAttribute('title'),
        extractCleanText(btn)
    ];
    for (const s of signals) {
        const trimmed = String(s || '').trim();
        if (trimmed && DISMISS_SUBBUTTON_RE.test(trimmed)) return true;
    }
    return false;
}

function isSourceActive(el) {
    if (!(el instanceof Element) || !el.isConnected) return false;
    if (el.hidden) return false;
    try {
        if (el.getClientRects().length === 0) return false;
        if (window.getComputedStyle(el).display === 'none') return false;
    } catch {}
    return true;
}

function resolveMirrorClickTarget(srcEl, origTabIndex = null) {
    if (srcEl.matches('button, a, [role="button"]')) return srcEl;
    if (srcEl.hasAttribute('onclick')) return srcEl;
    // 注意：srcEl 当前的 tabindex="-1" 是 Virgo 隐身时写入的，必须核查收录前的原始 tabindex
    if (origTabIndex !== null && origTabIndex !== undefined && origTabIndex !== '-1') return srcEl;

    const innerBtns = srcEl.querySelectorAll('button, a, [role="button"]');
    if (innerBtns.length !== 1) return srcEl;

    const inner = innerBtns[0];
    if (isDismissLikeSubButton(inner)) return srcEl;

    // 仅当内部唯一按钮为主触发区（占容器大部分面积或容器无独立外部文字）时才转发至内部按钮，绝不误点角标关闭钮
    try {
        const outerRect = srcEl.getBoundingClientRect();
        const innerRect = inner.getBoundingClientRect();
        if (outerRect.width > 0 && outerRect.height > 0 && innerRect.width > 0 && innerRect.height > 0) {
            const fillsMain = innerRect.width >= outerRect.width * 0.55 && innerRect.height >= outerRect.height * 0.55;
            if (fillsMain) return inner;
            return srcEl;
        }
    } catch {}
    const outerText = extractCleanText(srcEl);
    const innerText = extractCleanText(inner);
    if (!outerText || outerText === innerText) return inner;
    return srcEl;
}

export function createEdgeRailManager() {
    if (!document.body) {
        return { refresh: () => {}, destroy: () => {} };
    }

    const mobileMq = window.matchMedia(MOBILE_MEDIA_QUERY);
    const coarseMq = window.matchMedia(COARSE_MEDIA_QUERY);

    // 清理可能残留的旧节点（防双挂载）
    for (const staleId of [
        'virgo-rail-handle',
        'virgo-rail-snap-guide',
        'virgo-rail-dock',
        'virgo-rail-float-tip',
        'virgo-rail-pick-overlay',
        'virgo-rail-pick-highlight',
        'virgo-rail-picker-banner',
        'virgo-rail-pick-tag'
    ]) {
        document.getElementById(staleId)?.remove();
    }

    const pos = readStoredPos();
    const state = {
        edge: pos.edge,
        topRatio: pos.topRatio,
        open: false,
        editing: false,
        offlineExpanded: false,
        picking: false,
        pickedInSession: 0,
        renamingKey: null,
        justAddedKey: null,
        items: readStoredItems()
    };

    // key -> bound HTMLElement; el -> original attrs & inline styles snapshot; el -> heal rate window
    // 同步追踪紧凑悬浮舱外层透传包装器（仅 pointer-events: none !important，不伤舱内弹窗 HUD）与重叠孪生触发器
    const boundElements = new Map();
    const lastActiveState = new Map();
    const boundWrappers = new Map();
    const wrapperRefCount = new Map();
    const savedWrapperPE = new WeakMap();
    const boundCompanions = new Map();
    const companionOwner = new WeakMap();
    const savedAttrs = new WeakMap();
    const attrHealState = new WeakMap();
    const restoreTimers = new Map();
    const observedShallowRoots = new Set();

    let destroyed = false;
    let rebindObserver = null;
    let boundAttrObserver = null;
    let isApplyingHiddenStyle = false;
    let rebindRaf = 0;
    let rebindSweepTimers = [];
    let layoutRaf = 0;
    let renderDockRaf = 0;
    let renameFocusRaf = 0;
    let snapSettleTimer = 0;
    let pendingRenderAfterRename = false;
    let dragCtx = null;
    let dragWinListenersBound = false;
    let lastPickedPointerAt = 0;
    let suppressHandleClickUntil = 0;
    let openedByPointerAt = 0;
    let dockInteractedAfterOpen = true;

    // 1. 极简贴边磨砂微耳（收起态）与吸附提示线（常态 z-index 2800..2850 严格低于顶栏/抽屉/弹窗）
    const snapGuide = document.createElement('div');
    snapGuide.id = 'virgo-rail-snap-guide';
    snapGuide.setAttribute('aria-hidden', 'true');

    const handle = document.createElement('div');
    handle.id = 'virgo-rail-handle';
    handle.setAttribute('role', 'button');
    handle.tabIndex = 0;
    handle.setAttribute('aria-label', '侧边微光轨');
    handle.setAttribute('aria-expanded', 'false');
    const handleTab = document.createElement('div');
    handleTab.className = 'virgo-rail-tab';
    const handleChevron = document.createElement('span');
    handleChevron.className = 'virgo-rail-tab-chevron';
    handleChevron.setAttribute('aria-hidden', 'true');
    handleTab.appendChild(handleChevron);
    handle.appendChild(handleTab);

    // 2. 双端统一纤细单列玻璃条（展开态）
    const dock = document.createElement('aside');
    dock.id = 'virgo-rail-dock';
    dock.className = 'is-strip';
    dock.hidden = true;
    dock.setAttribute('aria-label', '侧边微光轨');

    const stripHead = document.createElement('div');
    stripHead.className = 'virgo-rail-strip-head';
    stripHead.hidden = true;
    const stripTitleWrap = document.createElement('div');
    stripTitleWrap.className = 'virgo-rail-strip-title';
    const stripTitleText = document.createElement('span');
    stripTitleText.textContent = '整理侧边轨';
    const countBadge = document.createElement('span');
    countBadge.className = 'virgo-rail-count-pill';
    countBadge.textContent = '0';
    stripTitleWrap.append(stripTitleText, countBadge);
    const headDoneBtn = document.createElement('button');
    headDoneBtn.type = 'button';
    headDoneBtn.className = 'virgo-rail-head-done';
    headDoneBtn.textContent = '完成';
    headDoneBtn.hidden = true;
    stripHead.append(stripTitleWrap, headDoneBtn);

    const renameBar = document.createElement('div');
    renameBar.className = 'virgo-rail-rename-bar';
    renameBar.hidden = true;
    const renameInput = document.createElement('input');
    renameInput.type = 'text';
    renameInput.className = 'virgo-rail-rename-input';
    renameInput.maxLength = 20;
    renameInput.placeholder = '输入自定义名称…';
    const renameOk = document.createElement('button');
    renameOk.type = 'button';
    renameOk.className = 'virgo-rail-rename-ok';
    renameOk.setAttribute('aria-label', '保存名称');
    renameOk.innerHTML = ICON_SVGS.check;
    const renameCancel = document.createElement('button');
    renameCancel.type = 'button';
    renameCancel.className = 'virgo-rail-rename-cancel';
    renameCancel.setAttribute('aria-label', '取消改名');
    renameCancel.innerHTML = ICON_SVGS.close;
    renameBar.append(renameInput, renameOk, renameCancel);

    const scrollEl = document.createElement('div');
    scrollEl.className = 'virgo-rail-scroll';

    const toolsEl = document.createElement('div');
    toolsEl.className = 'virgo-rail-tools';

    dock.append(stripHead, renameBar, scrollEl, toolsEl);

    // 3. 拾取模式全屏透明拦截护盾 + 独立高亮框 + 顶部完成横幅（仅拾取期显身，进入拾取时置为 body 末位压过任意 2147483647 浮球）
    const pickOverlay = document.createElement('div');
    pickOverlay.id = 'virgo-rail-pick-overlay';
    pickOverlay.hidden = true;
    pickOverlay.setAttribute('aria-hidden', 'true');

    const pickHighlight = document.createElement('div');
    pickHighlight.id = 'virgo-rail-pick-highlight';
    pickHighlight.hidden = true;
    pickHighlight.setAttribute('aria-hidden', 'true');

    const pickerBanner = document.createElement('div');
    pickerBanner.id = 'virgo-rail-picker-banner';
    pickerBanner.hidden = true;
    const pickerDot = document.createElement('span');
    pickerDot.className = 'virgo-rail-picker-dot';
    const pickerText = document.createElement('span');
    pickerText.className = 'virgo-rail-picker-text';
    pickerText.textContent = '点击要收录的悬浮按钮（Esc 退出）';
    const pickerDone = document.createElement('button');
    pickerDone.type = 'button';
    pickerDone.className = 'virgo-rail-picker-done';
    pickerDone.textContent = '完成';
    pickerBanner.append(pickerDot, pickerText, pickerDone);

    const pickTag = document.createElement('div');
    pickTag.id = 'virgo-rail-pick-tag';
    pickTag.hidden = true;

    document.body.append(snapGuide, handle, dock, pickOverlay, pickHighlight, pickTag, pickerBanner);

    function isItemActive(item) {
        return isSourceActive(boundElements.get(item.key));
    }

    function partitionItems() {
        const active = [];
        const offline = [];
        for (const item of state.items) {
            if (isItemActive(item)) active.push(item);
            else offline.push(item);
        }
        return { active, offline };
    }

    function syncHandleState() {
        const total = state.items.length;
        let activeCount = 0;
        for (const item of state.items) {
            if (isItemActive(item)) activeCount++;
        }
        const offlineCount = total - activeCount;
        handle.classList.toggle('has-items', activeCount > 0);
        let aria = '侧边微光轨';
        if (activeCount > 0 && offlineCount > 0) {
            aria = `侧边微光轨（当前可用 ${activeCount} 项，另有 ${offlineCount} 项未激活）`;
        } else if (activeCount > 0) {
            aria = `侧边微光轨（已收纳 ${activeCount} 项）`;
        } else if (offlineCount > 0) {
            aria = `侧边微光轨（当前无可用项，已记住 ${offlineCount} 项）`;
        }
        handle.setAttribute('aria-label', aria);
    }

    function readComposerPad() {
        try {
            const raw = window.getComputedStyle(document.documentElement).getPropertyValue('--virgo-composer-pad');
            const parsed = parseFloat(raw);
            if (Number.isFinite(parsed) && parsed >= 60) return parsed;
        } catch {}
        return mobileMq.matches ? 124 : 132;
    }

    function getViewportSize() {
        const vw = window.innerWidth || 1280;
        const vh = (window.visualViewport?.height && window.visualViewport.height > 160)
            ? Math.min(window.innerHeight || window.visualViewport.height, window.visualViewport.height)
            : (window.innerHeight || 800);
        return { vw, vh };
    }

    function getVerticalBounds(boxH) {
        const { vh } = getViewportSize();
        const isWelcome = document.documentElement.getAttribute('data-virgo-welcome') === '1';
        const topSafe = mobileMq.matches ? (isWelcome ? 116 : 76) : 64;
        const bottomSafe = readComposerPad() + (mobileMq.matches ? 56 : 52);
        const maxTop = Math.max(topSafe, vh - boxH - bottomSafe);
        return { minTop: topSafe, maxTop };
    }

    function clearSnapSettleTimer() {
        if (snapSettleTimer) {
            window.clearTimeout(snapSettleTimer);
            snapSettleTimer = 0;
        }
    }

    function clampHandleTop(px) {
        const hH = handle.offsetHeight || (mobileMq.matches ? 72 : 64);
        const { minTop, maxTop } = getVerticalBounds(hH);
        return Math.max(minTop, Math.min(maxTop, px));
    }

    function pinHandleToEdge() {
        handle.style.transition = 'none';
        if (state.edge === 'right') {
            handle.classList.add('is-right');
            handle.classList.remove('is-left');
            handle.style.left = '';
            handle.style.right = '0px';
        } else {
            handle.classList.add('is-left');
            handle.classList.remove('is-right');
            handle.style.right = '';
            handle.style.left = '0px';
        }
        void handle.offsetWidth;
        handle.style.transition = '';
    }

    function positionHandle(instant = false) {
        if (destroyed) return;
        clearSnapSettleTimer();
        const { vw, vh } = getViewportSize();
        const hW = handle.offsetWidth || (mobileMq.matches ? 44 : 24);
        const hH = handle.offsetHeight || (mobileMq.matches ? 72 : 64);
        const clampedTop = clampHandleTop(state.topRatio * vh - hH / 2);

        if (instant) {
            handle.style.transition = 'none';
            handleTab.style.transition = 'none';
            handle.style.top = `${Math.round(clampedTop)}px`;
            if (state.edge === 'right') {
                handle.classList.add('is-right');
                handle.classList.remove('is-left');
                handle.style.left = '';
                handle.style.right = '0px';
            } else {
                handle.classList.add('is-left');
                handle.classList.remove('is-right');
                handle.style.right = '';
                handle.style.left = '0px';
            }
            void handle.offsetWidth;
            handle.style.transition = '';
            handleTab.style.transition = '';
            return;
        }

        // 拖拽松手：先通过 left 执行 300ms 弹性吸边过渡，落稳后再改锁 right: 0px 杜绝手机端 vw 偏移漂出屏外
        handle.style.top = `${Math.round(clampedTop)}px`;
        handle.style.right = '';
        if (state.edge === 'right') {
            handle.classList.add('is-right');
            handle.classList.remove('is-left');
            handle.style.left = `${Math.max(0, Math.round(vw - hW))}px`;
            snapSettleTimer = window.setTimeout(() => {
                snapSettleTimer = 0;
                if (!destroyed && !dragCtx && state.edge === 'right') {
                    pinHandleToEdge();
                }
            }, 340);
        } else {
            handle.classList.add('is-left');
            handle.classList.remove('is-right');
            handle.style.left = '0px';
        }
    }

    function syncScrollFade() {
        const overflow = scrollEl.scrollHeight > scrollEl.clientHeight + 2;
        scrollEl.classList.toggle('has-more-top', overflow && scrollEl.scrollTop > 4);
        scrollEl.classList.toggle(
            'has-more-bottom',
            overflow && scrollEl.scrollTop + scrollEl.clientHeight < scrollEl.scrollHeight - 4
        );
    }

    function positionDock() {
        if (destroyed || !state.open) return;
        const { vh } = getViewportSize();
        const hTop = parseFloat(handle.style.top) || vh * state.topRatio;
        const hH = handle.offsetHeight || (mobileMq.matches ? 72 : 64);
        const hCenter = hTop + hH / 2;

        dock.classList.toggle('from-right', state.edge === 'right');
        dock.classList.toggle('from-left', state.edge === 'left');

        const edgeGap = mobileMq.matches ? 14 : 18;
        if (state.edge === 'right') {
            dock.style.left = '';
            dock.style.right = `${edgeGap}px`;
        } else {
            dock.style.right = '';
            dock.style.left = `${edgeGap}px`;
        }

        const dockH = dock.offsetHeight || 160;
        const isWelcome = document.documentElement.getAttribute('data-virgo-welcome') === '1';
        const minTop = mobileMq.matches ? (isWelcome ? 104 : 64) : 58;
        const keyboardOpen = mobileMq.matches && window.visualViewport && window.visualViewport.height < (window.innerHeight || 800) - 120;
        const bottomGap = keyboardOpen
            ? 12
            : (mobileMq.matches
                ? Math.max(46, Math.min(readComposerPad() + 8, Math.round(vh * 0.24)))
                : Math.max(36, Math.min(readComposerPad() - 24, 120)));
        const maxTop = Math.max(minTop, vh - dockH - bottomGap);
        const targetTop = Math.max(minTop, Math.min(maxTop, Math.round(hCenter - dockH / 2)));
        dock.style.top = `${targetTop}px`;
        syncScrollFade();
    }

    function isHiddenStateIntact(el, key, attrName = 'data-virgo-rail-bound') {
        if (!el || !el.isConnected) return false;
        if (!el.classList.contains('virgo-rail-src-hidden')) return false;
        if (el.getAttribute(attrName) !== key) return false;
        if (el.style) {
            if (el.style.getPropertyValue('opacity') !== '0' || el.style.getPropertyPriority('opacity') !== 'important') return false;
            if (el.style.getPropertyValue('visibility') !== 'hidden' || el.style.getPropertyPriority('visibility') !== 'important') return false;
            if (el.style.getPropertyValue('pointer-events') !== 'none' || el.style.getPropertyPriority('pointer-events') !== 'important') return false;
        }
        return true;
    }

    function applyHiddenStyles(el, key, attrName = 'data-virgo-rail-bound') {
        isApplyingHiddenStyle = true;
        try {
            el.setAttribute(attrName, key);
            el.classList.add('virgo-rail-src-hidden');
            el.setAttribute('aria-hidden', 'true');
            el.setAttribute('tabindex', '-1');
            if (el.style) {
                el.style.setProperty('opacity', '0', 'important');
                el.style.setProperty('visibility', 'hidden', 'important');
                el.style.setProperty('pointer-events', 'none', 'important');
            }
        } finally {
            boundAttrObserver?.takeRecords();
            isApplyingHiddenStyle = false;
        }
    }

    function snapshotOriginalHiddenAttrs(el) {
        if (savedAttrs.has(el) || el.hasAttribute('data-virgo-rail-bound') || el.hasAttribute('data-virgo-rail-companion')) return;
        savedAttrs.set(el, {
            ariaHidden: el.getAttribute('aria-hidden'),
            tabIndex: el.getAttribute('tabindex'),
            hadStyleAttr: el.hasAttribute('style'),
            opacity: el.style ? [el.style.getPropertyValue('opacity'), el.style.getPropertyPriority('opacity')] : ['', ''],
            visibility: el.style ? [el.style.getPropertyValue('visibility'), el.style.getPropertyPriority('visibility')] : ['', ''],
            pointerEvents: el.style ? [el.style.getPropertyValue('pointer-events'), el.style.getPropertyPriority('pointer-events')] : ['', '']
        });
    }

    function restoreHiddenElementAttrs(el, attrName = 'data-virgo-rail-bound') {
        isApplyingHiddenStyle = true;
        try {
            el.removeAttribute(attrName);
            el.classList.remove('virgo-rail-src-hidden');
            const orig = savedAttrs.get(el);
            if (orig) {
                if (orig.ariaHidden === null) el.removeAttribute('aria-hidden');
                else el.setAttribute('aria-hidden', orig.ariaHidden);
                if (orig.tabIndex === null) el.removeAttribute('tabindex');
                else el.setAttribute('tabindex', orig.tabIndex);
                restoreInlineProp(el, 'opacity', orig.opacity);
                restoreInlineProp(el, 'visibility', orig.visibility);
                restoreInlineProp(el, 'pointer-events', orig.pointerEvents);
                if (!orig.hadStyleAttr && el.getAttribute('style') === '') {
                    el.removeAttribute('style');
                }
                savedAttrs.delete(el);
            } else {
                el.removeAttribute('aria-hidden');
                el.removeAttribute('tabindex');
                el.style?.removeProperty('opacity');
                el.style?.removeProperty('visibility');
                el.style?.removeProperty('pointer-events');
            }
        } finally {
            boundAttrObserver?.takeRecords();
            isApplyingHiddenStyle = false;
        }
        attrHealState.delete(el);
    }

    function isWrapperPassthroughIntact(wrap) {
        if (!wrap || !wrap.isConnected) return false;
        if (wrap.getAttribute('data-virgo-rail-pod') !== '1') return false;
        return Boolean(
            wrap.style &&
            wrap.style.getPropertyValue('pointer-events') === 'none' &&
            wrap.style.getPropertyPriority('pointer-events') === 'important'
        );
    }

    function applyWrapperPassthrough(wrap) {
        if (!savedWrapperPE.has(wrap)) {
            savedWrapperPE.set(wrap, {
                hadStyleAttr: wrap.hasAttribute('style'),
                pointerEvents: wrap.style ? [wrap.style.getPropertyValue('pointer-events'), wrap.style.getPropertyPriority('pointer-events')] : ['', '']
            });
        }
        isApplyingHiddenStyle = true;
        try {
            wrap.setAttribute('data-virgo-rail-pod', '1');
            wrap.style?.setProperty('pointer-events', 'none', 'important');
        } finally {
            boundAttrObserver?.takeRecords();
            isApplyingHiddenStyle = false;
        }
    }

    function restoreWrapperPassthrough(wrap) {
        isApplyingHiddenStyle = true;
        try {
            wrap.removeAttribute('data-virgo-rail-pod');
            const orig = savedWrapperPE.get(wrap);
            if (orig) {
                restoreInlineProp(wrap, 'pointer-events', orig.pointerEvents);
                if (!orig.hadStyleAttr && wrap.getAttribute('style') === '') {
                    wrap.removeAttribute('style');
                }
                savedWrapperPE.delete(wrap);
            } else {
                wrap.style?.removeProperty('pointer-events');
            }
        } finally {
            boundAttrObserver?.takeRecords();
            isApplyingHiddenStyle = false;
        }
        attrHealState.delete(wrap);
    }

    function detachPodAssist(key) {
        const comps = boundCompanions.get(key);
        if (comps) {
            boundCompanions.delete(key);
            for (const comp of comps) {
                companionOwner.delete(comp);
                if (comp instanceof Element && !comp.hasAttribute('data-virgo-rail-bound')) {
                    restoreHiddenElementAttrs(comp, 'data-virgo-rail-companion');
                }
            }
        }
        const wrap = boundWrappers.get(key);
        if (wrap) {
            boundWrappers.delete(key);
            const refs = wrapperRefCount.get(wrap);
            if (refs) {
                refs.delete(key);
                if (refs.size === 0) {
                    wrapperRefCount.delete(wrap);
                    if (wrap instanceof Element) restoreWrapperPassthrough(wrap);
                }
            }
        }
    }

    function syncBoundPodAssist(key, el) {
        if (!(el instanceof Element) || !el.isConnected) return;

        // 1. 校验历史外层归属有效性，若已脱离原容器则先解绑
        const prevWrap = boundWrappers.get(key);
        if (prevWrap && (!prevWrap.isConnected || !prevWrap.contains(el))) {
            detachPodAssist(key);
        }

        // 2. 识别紧凑单悬浮舱（如 .ta-fab-pod）：仅对外壳施加 pointer-events: none !important 杜绝高 z-index 隐形挡板，
        //    并对物理重叠的孪生触发器（如展开球/贴边书签）同步隐身；若舱内出现独立可见兄弟钮（如移出其中之一），立即释放外壳透传
        const pod = inspectCompactFloatingPod(el);
        if (!pod) {
            if (boundWrappers.has(key) || boundCompanions.has(key)) {
                detachPodAssist(key);
                resyncBoundAttrObservers();
            }
            return;
        }

        const { wrap, observeRoot, companions } = pod;
        if (wrap) {
            if (boundWrappers.get(key) !== wrap) {
                if (boundWrappers.has(key)) detachPodAssist(key);
                boundWrappers.set(key, wrap);
                let refs = wrapperRefCount.get(wrap);
                if (!refs) {
                    refs = new Set();
                    wrapperRefCount.set(wrap, refs);
                }
                refs.add(key);
                observeWrapperAttrs(wrap);
            }
            if (!isWrapperPassthroughIntact(wrap)) {
                applyWrapperPassthrough(wrap);
            }
        } else if (boundWrappers.has(key)) {
            const oldWrap = boundWrappers.get(key);
            boundWrappers.delete(key);
            const refs = wrapperRefCount.get(oldWrap);
            if (refs) {
                refs.delete(key);
                if (refs.size === 0) {
                    wrapperRefCount.delete(oldWrap);
                    if (oldWrap instanceof Element) restoreWrapperPassthrough(oldWrap);
                }
            }
            resyncBoundAttrObservers();
        }

        if (observeRoot) {
            observeShallowRoot(observeRoot);
        }

        const prevComps = boundCompanions.get(key);
        if (prevComps) {
            for (const comp of [...prevComps]) {
                if (!comp.isConnected || comp.hasAttribute('data-virgo-rail-bound')) {
                    prevComps.delete(comp);
                    companionOwner.delete(comp);
                    if (!comp.isConnected) restoreHiddenElementAttrs(comp, 'data-virgo-rail-companion');
                } else if (!isHiddenStateIntact(comp, key, 'data-virgo-rail-companion')) {
                    applyHiddenStyles(comp, key, 'data-virgo-rail-companion');
                }
            }
            if (prevComps.size === 0) boundCompanions.delete(key);
        }

        if (companions.length > 0) {
            let set = boundCompanions.get(key);
            if (!set) {
                set = new Set();
                boundCompanions.set(key, set);
            }
            for (const comp of companions) {
                if (set.has(comp) || comp.hasAttribute('data-virgo-rail-bound')) continue;
                snapshotOriginalHiddenAttrs(comp);
                applyHiddenStyles(comp, key, 'data-virgo-rail-companion');
                set.add(comp);
                companionOwner.set(comp, key);
                observeBoundElementAttrs(comp);
            }
        }
    }

    function promoteCompanionToBound(el) {
        const ownerKey = companionOwner.get(el);
        if (ownerKey) {
            companionOwner.delete(el);
            const ownerSet = boundCompanions.get(ownerKey);
            if (ownerSet) {
                ownerSet.delete(el);
                if (ownerSet.size === 0) boundCompanions.delete(ownerKey);
            }
        }
        if (el.hasAttribute('data-virgo-rail-companion')) {
            isApplyingHiddenStyle = true;
            try {
                el.removeAttribute('data-virgo-rail-companion');
            } finally {
                boundAttrObserver?.takeRecords();
                isApplyingHiddenStyle = false;
            }
        }
    }

    function revalidateAncestorWrappers(el) {
        if (!(el instanceof Element) || !el.isConnected) return;
        let cur = getParentEl(el);
        let depth = 0;
        while (cur && cur !== document.body && depth < 3) {
            const refs = wrapperRefCount.get(cur);
            if (refs && refs.size > 0) {
                for (const otherKey of [...refs]) {
                    const otherEl = boundElements.get(otherKey);
                    if (otherEl && otherEl.isConnected) {
                        syncBoundPodAssist(otherKey, otherEl);
                    } else {
                        detachPodAssist(otherKey);
                    }
                }
            }
            cur = getParentEl(cur);
            depth++;
        }
    }

    function restoreInlineProp(el, prop, tuple) {
        if (!el.style) return;
        const [val, prio] = tuple || ['', ''];
        if (val) el.style.setProperty(prop, val, prio || '');
        else el.style.removeProperty(prop);
    }

    // 非破坏性隐藏 & 100% 精确还原（兼容行内 !important 覆写、紧凑悬浮舱透传与 Shadow DOM，绝不强行显出原已隐藏节点）
    function attachSourceElement(key, el) {
        if (!(el instanceof Element) || !el.isConnected) return;
        const active = isSourceActive(el);
        const prev = boundElements.get(key);
        if (prev === el && isHiddenStateIntact(el, key)) {
            if (active) {
                syncBoundPodAssist(key, el);
            } else if (boundWrappers.has(key) || boundCompanions.has(key)) {
                detachPodAssist(key);
                resyncBoundAttrObservers();
            }
            lastActiveState.set(key, active);
            return;
        }
        if (prev && prev !== el) detachSourceElement(key, false);

        if (companionOwner.has(el) || el.hasAttribute('data-virgo-rail-companion')) {
            promoteCompanionToBound(el);
        }
        snapshotOriginalHiddenAttrs(el);
        applyHiddenStyles(el, key);
        boundElements.set(key, el);
        lastActiveState.set(key, active);
        observeBoundElementAttrs(el);
        if (active) {
            syncBoundPodAssist(key, el);
        }
        ensurePersistentObservers();
    }

    function detachSourceElement(key, pulseRestore = false) {
        const el = boundElements.get(key);
        boundElements.delete(key);
        lastActiveState.delete(key);
        detachPodAssist(key);
        if (!(el instanceof Element)) return;

        restoreHiddenElementAttrs(el, 'data-virgo-rail-bound');
        revalidateAncestorWrappers(el);
        resyncBoundAttrObservers();

        if (pulseRestore && isSourceActive(el)) {
            el.classList.remove('virgo-rail-just-restored');
            void el.offsetWidth;
            el.classList.add('virgo-rail-just-restored');
            const t = window.setTimeout(() => {
                restoreTimers.delete(t);
                el.classList.remove('virgo-rail-just-restored');
            }, 680);
            restoreTimers.set(t, el);
        }
    }

    function clearSweepTimers() {
        for (const t of rebindSweepTimers) window.clearTimeout(t);
        rebindSweepTimers = [];
    }

    function stopRebindObservers() {
        if (rebindObserver) {
            rebindObserver.disconnect();
            rebindObserver = null;
        }
        if (boundAttrObserver) {
            boundAttrObserver.disconnect();
            boundAttrObserver = null;
        }
        observedShallowRoots.clear();
        if (rebindRaf) {
            window.cancelAnimationFrame(rebindRaf);
            rebindRaf = 0;
        }
        clearSweepTimers();
    }

    function scheduleRebind() {
        if (destroyed || state.items.length === 0 || rebindRaf) return;
        rebindRaf = window.requestAnimationFrame(() => {
            rebindRaf = 0;
            rebindPending();
        });
    }

    function canObserveShallowRoot(node) {
        if (!(node instanceof Element || node instanceof ShadowRoot)) return false;
        if (node instanceof Element) {
            if (!node.isConnected) return false;
            if (node === document.documentElement) return false;
            if (node.id === 'chat' || node.id === 'sheld' || node.closest?.('#chat')) return false;
            if (isVirgoOwnedNode(node)) return false;
        }
        return true;
    }

    function observeShallowRoot(node) {
        if (!rebindObserver || !canObserveShallowRoot(node) || observedShallowRoots.has(node)) return;
        observedShallowRoots.add(node);
        try {
            rebindObserver.observe(node, { childList: true, subtree: false });
        } catch {}
    }

    function observeBoundElementAttrs(el) {
        if (!boundAttrObserver || !(el instanceof Element) || !el.isConnected) return;
        try {
            boundAttrObserver.observe(el, { attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
        } catch {}
    }

    function observeWrapperAttrs(wrap) {
        if (!boundAttrObserver || !(wrap instanceof Element) || !wrap.isConnected) return;
        try {
            boundAttrObserver.observe(wrap, { attributes: true, attributeFilter: ['style'] });
        } catch {}
    }

    function resyncBoundAttrObservers() {
        if (!boundAttrObserver) return;
        boundAttrObserver.disconnect();
        for (const boundEl of boundElements.values()) {
            observeBoundElementAttrs(boundEl);
        }
        for (const comps of boundCompanions.values()) {
            for (const comp of comps) observeBoundElementAttrs(comp);
        }
        for (const wrap of wrapperRefCount.keys()) {
            observeWrapperAttrs(wrap);
        }
    }

    function refreshShallowObservedRoots() {
        if (!rebindObserver || destroyed || state.items.length === 0) return;
        // 清理已从 DOM 脱离的旧父容器引用
        for (const r of [...observedShallowRoots]) {
            if (r instanceof Element && !r.isConnected) observedShallowRoots.delete(r);
        }
        observeShallowRoot(document.body);
        observeShallowRoot(document.getElementById('movingDivs'));

        for (const item of state.items) {
            if (item.fp?.parentId) {
                observeShallowRoot(document.getElementById(item.fp.parentId));
            }
            if (item.fp?.shadowHostId) {
                const sr = document.getElementById(item.fp.shadowHostId)?.shadowRoot;
                if (sr) observeShallowRoot(sr);
            }
        }
        for (const el of boundElements.values()) {
            if (!el?.isConnected) continue;
            const p = getParentEl(el);
            if (p && p !== document.body) observeShallowRoot(p);
            const root = el.getRootNode?.();
            if (root instanceof ShadowRoot) observeShallowRoot(root);
        }
        for (const wrap of wrapperRefCount.keys()) {
            if (wrap instanceof Element && wrap.isConnected && wrap !== document.body) {
                observeShallowRoot(wrap);
            }
        }
    }

    /**
     * 当且仅当 state.items.length > 0 时维持常驻浅层观察（subtree: false，严排 #chat/#sheld，AI 流式 0 触发）
     * 以及已绑节点自身 class/style 属性守卫；items 清空或 destroy() 即刻 100% 断开
     */
    function ensurePersistentObservers() {
        if (destroyed || state.items.length === 0) {
            stopRebindObservers();
            return;
        }
        if (!rebindObserver) {
            rebindObserver = new MutationObserver((mutations) => {
                if (destroyed || state.items.length === 0) return;
                for (const m of mutations) {
                    if ((m.addedNodes && m.addedNodes.length > 0) || (m.removedNodes && m.removedNodes.length > 0)) {
                        scheduleRebind();
                        return;
                    }
                }
            });
        }
        if (!boundAttrObserver) {
            boundAttrObserver = new MutationObserver((mutations) => {
                if (destroyed || isApplyingHiddenStyle || state.items.length === 0) return;
                const now = Date.now();
                let needHeal = false;
                let activeChanged = false;
                for (const m of mutations) {
                    const el = m.target;
                    if (!(el instanceof Element)) continue;
                    let intact = true;
                    const boundKey = el.getAttribute('data-virgo-rail-bound') || [...boundElements.entries()].find(([, v]) => v === el)?.[0];
                    if (boundKey && boundElements.get(boundKey) === el) {
                        intact = isHiddenStateIntact(el, boundKey);
                        if (intact) {
                            if (lastActiveState.get(boundKey) !== isSourceActive(el)) {
                                activeChanged = true;
                            }
                            continue;
                        }
                    } else if (companionOwner.has(el)) {
                        intact = isHiddenStateIntact(el, companionOwner.get(el), 'data-virgo-rail-companion');
                    } else if (wrapperRefCount.has(el)) {
                        intact = isWrapperPassthroughIntact(el);
                    } else {
                        continue;
                    }
                    if (intact) continue;
                    // 单节点频率熔断，防恶意高频动画死循环耗电
                    let rec = attrHealState.get(el);
                    if (!rec || now - rec.since > ATTR_HEAL_WINDOW_MS) {
                        rec = { since: now, count: 0 };
                        attrHealState.set(el, rec);
                    }
                    if (rec.count < ATTR_HEAL_MAX_IN_WINDOW) {
                        rec.count++;
                        needHeal = true;
                    }
                }
                if (needHeal || activeChanged) scheduleRebind();
            });
            resyncBoundAttrObservers();
        }
        refreshShallowObservedRoots();
    }

    function scheduleBoundedSweeps(delays) {
        clearSweepTimers();
        if (destroyed || state.items.length === 0) return;
        for (const delay of delays) {
            const t = window.setTimeout(() => {
                rebindSweepTimers = rebindSweepTimers.filter((id) => id !== t);
                if (!destroyed && state.items.length > 0) rebindPending();
            }, delay);
            rebindSweepTimers.push(t);
        }
    }

    function rebindPending() {
        if (destroyed) return 0;
        if (state.items.length === 0) {
            lastActiveState.clear();
            stopRebindObservers();
            syncHandleState();
            return 0;
        }

        let changed = false;
        for (const [key, el] of [...boundElements.entries()]) {
            if (!el || !el.isConnected) {
                boundElements.delete(key);
                detachPodAssist(key);
                if (el instanceof Element) restoreHiddenElementAttrs(el, 'data-virgo-rail-bound');
                if (lastActiveState.get(key) !== false) {
                    changed = true;
                }
                lastActiveState.set(key, false);
            }
        }

        const used = new Set(boundElements.values());
        let unresolved = 0;

        for (const item of state.items) {
            const existing = boundElements.get(item.key);
            if (existing && existing.isConnected) {
                const prevActive = lastActiveState.get(item.key);
                const nextActive = isSourceActive(existing);
                if (!isHiddenStateIntact(existing, item.key)) {
                    applyHiddenStyles(existing, item.key);
                    changed = true;
                }
                if (nextActive) {
                    syncBoundPodAssist(item.key, existing);
                } else if (boundWrappers.has(item.key) || boundCompanions.has(item.key)) {
                    detachPodAssist(item.key);
                    resyncBoundAttrObservers();
                }
                if (prevActive !== nextActive) {
                    lastActiveState.set(item.key, nextActive);
                    changed = true;
                }
                continue;
            }
            let found = null;
            try {
                found = findElementByFingerprint(item.fp, used);
            } catch (err) {
                console.error('[Virgo UI] 微光轨指纹匹配失败，已跳过该条目:', err);
            }
            if (found) {
                attachSourceElement(item.key, found);
                used.add(found);
                changed = true;
            } else {
                if (lastActiveState.get(item.key) !== false) {
                    lastActiveState.set(item.key, false);
                    changed = true;
                }
                unresolved++;
            }
        }

        ensurePersistentObservers();
        syncHandleState();
        if (unresolved === 0) {
            clearSweepTimers();
        }
        if (changed && state.open) {
            if (state.renamingKey) pendingRenderAfterRename = true;
            else render();
        }
        return unresolved;
    }

    function startRename(key) {
        const item = state.items.find((x) => x.key === key);
        if (!item) return;
        state.renamingKey = key;
        renameBar.hidden = false;
        renameInput.value = item.label;
        positionDock();
        if (renameFocusRaf) window.cancelAnimationFrame(renameFocusRaf);
        renameFocusRaf = window.requestAnimationFrame(() => {
            renameFocusRaf = 0;
            if (destroyed || renameBar.hidden) return;
            renameInput.focus();
            renameInput.select();
        });
    }

    function closeRename() {
        if (renameFocusRaf) {
            window.cancelAnimationFrame(renameFocusRaf);
            renameFocusRaf = 0;
        }
        state.renamingKey = null;
        renameBar.hidden = true;
        if (pendingRenderAfterRename) {
            pendingRenderAfterRename = false;
            if (state.open) render();
            return;
        }
        positionDock();
    }

    function commitRename() {
        if (!state.renamingKey) return;
        const val = renameInput.value.trim().slice(0, 20);
        const item = state.items.find((x) => x.key === state.renamingKey);
        if (item && val) {
            item.label = val;
            writeStoredItems(state.items);
        }
        pendingRenderAfterRename = false;
        closeRename();
        render();
    }

    function moveItem(key, delta, restoreFocus = false) {
        const { active } = partitionItems();
        const activeIdx = active.findIndex((x) => x.key === key);
        if (activeIdx === -1) return false;
        const targetActiveIdx = activeIdx + delta;
        if (targetActiveIdx < 0 || targetActiveIdx >= active.length) return false;

        const targetKey = active[targetActiveIdx].key;
        const fromIdx = state.items.findIndex((x) => x.key === key);
        if (fromIdx === -1) return false;

        const [moved] = state.items.splice(fromIdx, 1);
        const targetIdx = state.items.findIndex((x) => x.key === targetKey);
        if (targetIdx === -1) {
            state.items.splice(fromIdx, 0, moved);
            return false;
        }
        state.items.splice(delta < 0 ? targetIdx : targetIdx + 1, 0, moved);
        writeStoredItems(state.items);
        render();

        if (restoreFocus && document.activeElement !== renameInput) {
            const escKey = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
                ? CSS.escape(key)
                : key.replace(/["\\]/g, '\\$&');
            const newRow = scrollEl.querySelector(`.virgo-rail-row[data-rail-key="${escKey}"]`);
            if (newRow instanceof Element) {
                const prefSel = delta < 0 ? '.is-move-up' : '.is-move-down';
                const altSel = delta < 0 ? '.is-move-down' : '.is-move-up';
                const prefBtn = newRow.querySelector(prefSel);
                const altBtn = newRow.querySelector(altSel);
                const target = (prefBtn && !prefBtn.disabled)
                    ? prefBtn
                    : ((altBtn && !altBtn.disabled) ? altBtn : newRow);
                try {
                    target.focus({ preventScroll: true });
                } catch {}
            }
        }
        return true;
    }

    function ejectItem(key) {
        const idx = state.items.findIndex((x) => x.key === key);
        if (idx === -1) return;
        state.items.splice(idx, 1);
        writeStoredItems(state.items);
        if (state.renamingKey === key) closeRename();
        detachSourceElement(key, true);
        if (state.items.length === 0) {
            state.editing = false;
            state.offlineExpanded = false;
            stopRebindObservers();
        } else {
            const { active, offline } = partitionItems();
            if (offline.length === 0) state.offlineExpanded = false;
            else if (active.length === 0 && state.editing) state.offlineExpanded = true;
            refreshShallowObservedRoots();
        }
        syncHandleState();
        render();
    }

    function ejectAllItems() {
        const keys = state.items.map((x) => x.key);
        state.items = [];
        writeStoredItems(state.items);
        state.editing = false;
        state.offlineExpanded = false;
        pendingRenderAfterRename = false;
        closeRename();
        for (const key of keys) detachSourceElement(key, true);
        lastActiveState.clear();
        stopRebindObservers();
        syncHandleState();
        render();
    }

    function triggerMirrorClick(item) {
        let srcEl = boundElements.get(item.key);
        if (!srcEl || !srcEl.isConnected) {
            rebindPending();
            srcEl = boundElements.get(item.key);
        }
        setOpen(false);
        if (!srcEl || !srcEl.isConnected) return;

        const origTabIndex = savedAttrs.get(srcEl)?.tabIndex ?? null;
        const clickTarget = resolveMirrorClickTarget(srcEl, origTabIndex);
        let cx = 0;
        let cy = 0;
        try {
            const r = clickTarget.getBoundingClientRect();
            cx = Math.round(r.left + r.width / 2);
            cy = Math.round(r.top + r.height / 2);
        } catch {}

        // 兼容仅监听 mousedown+mouseup 或 pointerdown+pointerup 的拖拽悬浮球，并忠实按浏览器原生顺序派发
        const mouseInit = { bubbles: true, cancelable: true, view: window, button: 0, clientX: cx, clientY: cy };
        try {
            let allowCompatMouse = true;
            if (typeof PointerEvent === 'function') {
                allowCompatMouse = clickTarget.dispatchEvent(new PointerEvent('pointerdown', { ...mouseInit, buttons: 1, pointerId: 1, isPrimary: true, pointerType: 'mouse' }));
            }
            if (allowCompatMouse) {
                clickTarget.dispatchEvent(new MouseEvent('mousedown', { ...mouseInit, buttons: 1 }));
            }
            if (typeof PointerEvent === 'function') {
                clickTarget.dispatchEvent(new PointerEvent('pointerup', { ...mouseInit, buttons: 0, pointerId: 1, isPrimary: true, pointerType: 'mouse' }));
            }
            if (allowCompatMouse) {
                clickTarget.dispatchEvent(new MouseEvent('mouseup', { ...mouseInit, buttons: 0 }));
            }
            if (typeof clickTarget.click === 'function') {
                clickTarget.click();
            } else {
                clickTarget.dispatchEvent(new MouseEvent('click', { ...mouseInit, buttons: 0 }));
            }
        } catch {}
    }

    function render() {
        if (destroyed) return;
        syncHandleState();

        const prevScrollTop = scrollEl.scrollTop;
        const { active: activeItems, offline: offlineItems } = partitionItems();
        const totalCount = state.items.length;
        const activeCount = activeItems.length;
        const offlineCount = offlineItems.length;

        if (offlineCount === 0) {
            state.offlineExpanded = false;
        } else if (state.editing && activeCount === 0) {
            state.offlineExpanded = true;
        }

        dock.classList.add('is-strip');
        dock.classList.toggle('is-editing', state.editing);

        stripHead.hidden = !state.editing;
        countBadge.textContent = offlineCount > 0 ? `${activeCount}/${totalCount}` : String(totalCount);
        stripTitleText.textContent = '整理侧边轨';
        headDoneBtn.hidden = !state.editing;

        scrollEl.innerHTML = '';
        toolsEl.innerHTML = '';

        const buildItemRow = (item, { isOffline = false, activeIdx = -1, activeTotal = 0 } = {}) => {
            const boundEl = boundElements.get(item.key) || null;
            const srcEl = !isOffline && boundEl && boundEl.isConnected ? boundEl : null;
            const row = document.createElement('div');
            row.className = 'virgo-rail-row';
            row.dataset.railKey = item.key;
            row.setAttribute('role', 'button');
            row.tabIndex = 0;
            if (isOffline) row.classList.add('is-offline');
            if (state.justAddedKey === item.key) row.classList.add('is-newly-added');

            row.appendChild(buildHarmonizedWell(srcEl, item.label, { fa: item.fa }));

            const labelEl = document.createElement('span');
            labelEl.className = 'virgo-rail-row-label';
            labelEl.textContent = item.label;
            row.appendChild(labelEl);

            if (state.editing) {
                const acts = document.createElement('div');
                acts.className = 'virgo-rail-row-actions';
                acts.addEventListener('click', (e) => e.stopPropagation());

                if (!isOffline) {
                    const isFirst = activeIdx === 0;
                    const isLast = activeIdx === activeTotal - 1;

                    const upBtn = document.createElement('button');
                    upBtn.type = 'button';
                    upBtn.className = 'virgo-rail-row-act is-move is-move-up';
                    upBtn.setAttribute('aria-label', `上移 ${item.label}`);
                    upBtn.disabled = isFirst;
                    if (isFirst) upBtn.setAttribute('aria-disabled', 'true');
                    upBtn.innerHTML = ICON_SVGS.moveUp;
                    upBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        if (upBtn.disabled) return;
                        moveItem(item.key, -1, e.detail === 0);
                    });

                    const downBtn = document.createElement('button');
                    downBtn.type = 'button';
                    downBtn.className = 'virgo-rail-row-act is-move is-move-down';
                    downBtn.setAttribute('aria-label', `下移 ${item.label}`);
                    downBtn.disabled = isLast;
                    if (isLast) downBtn.setAttribute('aria-disabled', 'true');
                    downBtn.innerHTML = ICON_SVGS.moveDown;
                    downBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        if (downBtn.disabled) return;
                        moveItem(item.key, 1, e.detail === 0);
                    });

                    acts.append(upBtn, downBtn);
                }

                const rnBtn = document.createElement('button');
                rnBtn.type = 'button';
                rnBtn.className = 'virgo-rail-row-act is-rename';
                rnBtn.setAttribute('aria-label', `重命名 ${item.label}`);
                rnBtn.innerHTML = ICON_SVGS.rename;
                rnBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    startRename(item.key);
                });

                const ejBtn = document.createElement('button');
                ejBtn.type = 'button';
                ejBtn.className = 'virgo-rail-row-act is-eject';
                ejBtn.setAttribute('aria-label', isOffline ? `移除记录 ${item.label}` : `移出还原 ${item.label}`);
                ejBtn.innerHTML = ICON_SVGS.eject;
                ejBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    ejectItem(item.key);
                });

                acts.append(rnBtn, ejBtn);
                row.appendChild(acts);
            }

            row.addEventListener('click', (e) => {
                e.stopPropagation();
                if (state.editing) startRename(item.key);
                else triggerMirrorClick(item);
            });
            row.addEventListener('keydown', (e) => {
                if (e.target !== row) return;
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    row.click();
                }
            });

            return row;
        };

        if (totalCount === 0) {
            const empty = document.createElement('div');
            empty.className = 'virgo-rail-empty';
            const title = document.createElement('div');
            title.className = 'virgo-rail-empty-title';
            title.textContent = '侧边轨为空';
            const desc = document.createElement('div');
            desc.className = 'virgo-rail-empty-desc';
            desc.textContent = '点击下方「+ 拾取」点选页面悬浮钮，纯镜像代理、零 DOM 搬迁';
            empty.append(title, desc);
            scrollEl.appendChild(empty);
        } else if (!state.editing) {
            if (activeCount === 0) {
                const empty = document.createElement('div');
                empty.className = 'virgo-rail-empty is-standby';
                const title = document.createElement('div');
                title.className = 'virgo-rail-empty-title';
                title.textContent = '当前无已激活悬浮钮';
                const desc = document.createElement('div');
                desc.className = 'virgo-rail-empty-desc';
                desc.textContent = `已记住 ${offlineCount} 项，切回对应预设自动恢复；点下方「整理」可查看或移除`;
                empty.append(title, desc);
                scrollEl.appendChild(empty);
            } else {
                for (let idx = 0; idx < activeCount; idx++) {
                    scrollEl.appendChild(buildItemRow(activeItems[idx], { isOffline: false, activeIdx: idx, activeTotal: activeCount }));
                }
            }
        } else {
            for (let idx = 0; idx < activeCount; idx++) {
                scrollEl.appendChild(buildItemRow(activeItems[idx], { isOffline: false, activeIdx: idx, activeTotal: activeCount }));
            }

            if (offlineCount > 0) {
                const section = document.createElement('div');
                section.className = 'virgo-rail-offline-section';
                if (activeCount === 0) section.classList.add('is-no-active');

                const toggleBtn = document.createElement('button');
                toggleBtn.type = 'button';
                toggleBtn.className = 'virgo-rail-offline-toggle';
                toggleBtn.classList.toggle('is-expanded', state.offlineExpanded);
                toggleBtn.setAttribute('aria-expanded', state.offlineExpanded ? 'true' : 'false');

                const chev = document.createElement('span');
                chev.className = 'virgo-rail-offline-chevron';
                chev.setAttribute('aria-hidden', 'true');
                chev.innerHTML = ICON_SVGS.chevronRight;

                const titleSpan = document.createElement('span');
                titleSpan.className = 'virgo-rail-offline-title';
                titleSpan.textContent = '暂未激活';

                const countSpan = document.createElement('span');
                countSpan.className = 'virgo-rail-offline-count';
                countSpan.textContent = String(offlineCount);

                toggleBtn.append(chev, titleSpan, countSpan);
                toggleBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    state.offlineExpanded = !state.offlineExpanded;
                    render();
                });
                section.appendChild(toggleBtn);

                if (state.offlineExpanded) {
                    const list = document.createElement('div');
                    list.className = 'virgo-rail-offline-list';
                    for (const item of offlineItems) {
                        list.appendChild(buildItemRow(item, { isOffline: true }));
                    }
                    section.appendChild(list);
                }

                scrollEl.appendChild(section);
            }
        }

        const pickBtn = document.createElement('button');
        pickBtn.type = 'button';
        pickBtn.className = 'virgo-rail-strip-btn is-pick';
        pickBtn.innerHTML = `${ICON_SVGS.plus}<span>拾取</span>`;
        pickBtn.addEventListener('click', startPicking);
        toolsEl.appendChild(pickBtn);

        if (totalCount > 0) {
            if (state.editing) {
                const ejectAllBtn = document.createElement('button');
                ejectAllBtn.type = 'button';
                ejectAllBtn.className = 'virgo-rail-strip-btn is-danger';
                ejectAllBtn.textContent = '全部移出';
                const ejectAllLabel = offlineCount > 0
                    ? `清空全部 ${totalCount} 项收纳记录（含 ${offlineCount} 项未激活）`
                    : `全部移出（共 ${totalCount} 项）`;
                ejectAllBtn.title = ejectAllLabel;
                ejectAllBtn.setAttribute('aria-label', ejectAllLabel);
                ejectAllBtn.addEventListener('click', ejectAllItems);
                toolsEl.appendChild(ejectAllBtn);
            } else {
                const orgBtn = document.createElement('button');
                orgBtn.type = 'button';
                orgBtn.className = 'virgo-rail-strip-btn';
                orgBtn.innerHTML = `${ICON_SVGS.edit}<span>整理</span>`;
                orgBtn.addEventListener('click', () => {
                    state.editing = true;
                    const { active, offline } = partitionItems();
                    state.offlineExpanded = active.length === 0 && offline.length > 0;
                    render();
                });
                toolsEl.appendChild(orgBtn);
            }
        }

        if (prevScrollTop > 0) {
            scrollEl.scrollTop = prevScrollTop;
        }
        syncScrollFade();

        if (renderDockRaf) window.cancelAnimationFrame(renderDockRaf);
        renderDockRaf = window.requestAnimationFrame(() => {
            renderDockRaf = 0;
            if (destroyed) return;
            positionDock();
            syncScrollFade();
        });
    }

    function setOpen(next) {
        if (destroyed) return;
        const willOpen = Boolean(next);
        if (state.picking && willOpen) stopPicking(false);
        if (willOpen && state.items.length > 0) {
            rebindPending();
        }
        state.open = willOpen;
        if (!state.open) {
            if (renderDockRaf) {
                window.cancelAnimationFrame(renderDockRaf);
                renderDockRaf = 0;
            }
            state.editing = false;
            state.offlineExpanded = false;
            state.justAddedKey = null;
            pendingRenderAfterRename = false;
            closeRename();
        }
        dock.hidden = !state.open;
        handle.classList.toggle('is-open', state.open);
        handle.setAttribute('aria-expanded', state.open ? 'true' : 'false');
        if (state.open) render();
    }

    // 拾取模式：置顶全屏透明拦截护盾 + Open Shadow DOM / pointer-events:none 穿透识别 + 独立高亮选框
    function clearPickHover() {
        pickHighlight.hidden = true;
        pickTag.hidden = true;
    }

    function resolveCandidateFromStack(root, clientX, clientY, depth = 0) {
        if (!root || typeof root.elementsFromPoint !== 'function' || depth > 3) return null;
        const stack = root.elementsFromPoint(clientX, clientY);
        for (const node of stack) {
            if (!(node instanceof Element)) continue;
            if (isVirgoOwnedNode(node)) continue;
            if (isExcludedElement(node)) return null;
            // 若命中开放式 Shadow DOM 宿主，优先穿透至内部真实悬浮按钮
            if (node.shadowRoot && typeof node.shadowRoot.elementsFromPoint === 'function') {
                const insideShadow = resolveCandidateFromStack(node.shadowRoot, clientX, clientY, depth + 1);
                if (insideShadow) return insideShadow;
            }
            const candidate = resolvePickTarget(node);
            if (candidate) return candidate;
        }
        return null;
    }

    function findPickCandidateAtPoint(clientX, clientY) {
        if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
        return resolveCandidateFromStack(document, clientX, clientY, 0);
    }

    function showPickHighlight(candidate) {
        const rect = candidate.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
            clearPickHover();
            return;
        }

        let radius = 10;
        try {
            const rawR = parseFloat(window.getComputedStyle(candidate).borderRadius);
            if (Number.isFinite(rawR)) {
                radius = Math.min(28, Math.max(6, Math.round(rawR) + 3));
            }
        } catch {}

        pickHighlight.style.left = `${Math.round(rect.left - 3)}px`;
        pickHighlight.style.top = `${Math.round(rect.top - 3)}px`;
        pickHighlight.style.width = `${Math.round(rect.width + 6)}px`;
        pickHighlight.style.height = `${Math.round(rect.height + 6)}px`;
        pickHighlight.style.borderRadius = `${radius}px`;
        pickHighlight.hidden = false;

        const label = deriveDefaultLabel(candidate);
        pickTag.textContent = `+ 收录「${label}」`;
        pickTag.hidden = false;
        const tagW = pickTag.offsetWidth || 108;
        const { vw, vh } = getViewportSize();
        const left = Math.max(8, Math.min(vw - tagW - 8, rect.left + rect.width / 2 - tagW / 2));
        const top = rect.top > 72 ? rect.top - 32 : Math.min(vh - 34, rect.bottom + 8);
        pickTag.style.left = `${Math.round(left)}px`;
        pickTag.style.top = `${Math.round(top)}px`;
    }

    function allocateUniqueItemKey(baseKey, fp, target) {
        // 稳定 ID 全球唯一；无 ID 同类名同外观的物理独立按钮自动分配不撞车后缀（#2, #3...）
        if (fp.id) return baseKey;
        const existingItem = state.items.find((x) => x.key === baseKey);
        if (!existingItem) return baseKey;
        const existingEl = boundElements.get(baseKey);
        if (!existingEl || existingEl === target || !existingEl.isConnected) {
            return baseKey;
        }
        let n = 2;
        while (state.items.some((x) => x.key === `${baseKey}#${n}`)) n++;
        return `${baseKey}#${n}`;
    }

    function collectElement(target) {
        if (!target || isExcludedElement(target)) return false;
        if (state.items.length >= MAX_ITEMS) {
            pickerText.textContent = `已达收录上限（${MAX_ITEMS} 项）· 请先在整理模式移出后再收录`;
            return false;
        }
        // 若该物理节点本身已被收录，直接确保其隐身并返回，绝不重复收录
        const alreadyBoundKey = target.getAttribute('data-virgo-rail-bound');
        if (alreadyBoundKey && boundElements.get(alreadyBoundKey) === target) {
            applyHiddenStyles(target, alreadyBoundKey);
            return false;
        }
        for (const [k, el] of boundElements.entries()) {
            if (el === target) {
                applyHiddenStyles(target, k);
                return false;
            }
        }

        const fp = buildFingerprint(target);
        const baseKey = fingerprintKey(fp);
        const key = allocateUniqueItemKey(baseKey, fp, target);
        if (state.items.some((x) => x.key === key)) {
            attachSourceElement(key, target);
            syncHandleState();
            return false;
        }

        const label = deriveDefaultLabel(target);
        const entry = { key, label, fp, fa: fp.fa || '' };
        state.items.push(entry);
        writeStoredItems(state.items);
        attachSourceElement(key, target);
        state.justAddedKey = key;
        state.pickedInSession += 1;
        syncHandleState();
        pickerText.textContent = `已收录「${label}」（共 ${state.pickedInSession} 项）· 继续点选或点完成`;
        return true;
    }

    const isInsidePickerBanner = (target) => target instanceof Node && pickerBanner.contains(target);

    const onCapturePointerMove = (e) => {
        if (!state.picking || destroyed) return;
        if (isInsidePickerBanner(e.target)) {
            clearPickHover();
            return;
        }
        try {
            const candidate = e.target === pickOverlay
                ? findPickCandidateAtPoint(e.clientX, e.clientY)
                : (resolvePickTarget(e.target) || findPickCandidateAtPoint(e.clientX, e.clientY));
            if (!candidate) {
                clearPickHover();
                return;
            }
            showPickHighlight(candidate);
        } catch {
            clearPickHover();
        }
    };

    const onCapturePointerDown = (e) => {
        if (!state.picking || destroyed) return;
        if (isInsidePickerBanner(e.target)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.pointerType === 'mouse' && e.button !== 0) return;

        lastPickedPointerAt = Date.now();
        clearPickHover();
        try {
            const candidate = e.target === pickOverlay
                ? findPickCandidateAtPoint(e.clientX, e.clientY)
                : (resolvePickTarget(e.target) || findPickCandidateAtPoint(e.clientX, e.clientY));
            if (candidate) {
                collectElement(candidate);
            } else {
                pickerText.textContent = state.pickedInSession > 0
                    ? `此处非悬浮钮（已收录 ${state.pickedInSession} 项）· 请点悬浮按钮或点完成`
                    : '此处不是第三方悬浮按钮 · 请点选悬浮球或点完成';
            }
        } catch {
            pickerText.textContent = '探测目标时发生异常 · 请重试或按 Esc 退出';
        }
    };

    const onCaptureSwallow = (e) => {
        if (!state.picking || destroyed) return;
        if (isInsidePickerBanner(e.target)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
    };

    const onCaptureClick = (e) => {
        if (!state.picking || destroyed) return;
        if (isInsidePickerBanner(e.target)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (Date.now() - lastPickedPointerAt < 450) return;
        clearPickHover();
        try {
            const candidate = e.target === pickOverlay
                ? findPickCandidateAtPoint(e.clientX, e.clientY)
                : (resolvePickTarget(e.target) || findPickCandidateAtPoint(e.clientX, e.clientY));
            if (candidate) {
                collectElement(candidate);
            }
        } catch {
            pickerText.textContent = '收录目标时发生异常 · 请重试或按 Esc 退出';
        }
    };

    const onCapturePickingKeyDown = (e) => {
        if (!state.picking || destroyed || e.key !== 'Escape') return;
        if (e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        e.stopPropagation();
        stopPicking(false);
    };

    function bindPickingListeners() {
        window.addEventListener('pointermove', onCapturePointerMove, { capture: true, passive: true });
        window.addEventListener('pointerdown', onCapturePointerDown, true);
        window.addEventListener('mousedown', onCaptureSwallow, true);
        window.addEventListener('pointerup', onCaptureSwallow, true);
        window.addEventListener('mouseup', onCaptureSwallow, true);
        window.addEventListener('touchstart', onCaptureSwallow, { capture: true, passive: false });
        window.addEventListener('touchend', onCaptureSwallow, { capture: true, passive: false });
        window.addEventListener('contextmenu', onCaptureSwallow, true);
        window.addEventListener('click', onCaptureClick, true);
        window.addEventListener('keydown', onCapturePickingKeyDown, true);
    }

    function unbindPickingListeners() {
        window.removeEventListener('pointermove', onCapturePointerMove, true);
        window.removeEventListener('pointerdown', onCapturePointerDown, true);
        window.removeEventListener('mousedown', onCaptureSwallow, true);
        window.removeEventListener('pointerup', onCaptureSwallow, true);
        window.removeEventListener('mouseup', onCaptureSwallow, true);
        window.removeEventListener('touchstart', onCaptureSwallow, true);
        window.removeEventListener('touchend', onCaptureSwallow, true);
        window.removeEventListener('contextmenu', onCaptureSwallow, true);
        window.removeEventListener('click', onCaptureClick, true);
        window.removeEventListener('keydown', onCapturePickingKeyDown, true);
    }

    function startPicking() {
        if (destroyed) return;
        setOpen(false);
        state.picking = true;
        state.pickedInSession = 0;
        lastPickedPointerAt = 0;
        // 将拾取层置为 body 最末 4 节点（同为 z-index: 2147483647），确保彻底压过任意第三方 2147483647 悬浮球
        document.body.append(pickOverlay, pickHighlight, pickTag, pickerBanner);
        document.documentElement.setAttribute('data-virgo-rail-picking', '1');
        handle.classList.add('is-picking');
        pickerText.textContent = '点击要收录的悬浮按钮（Esc 退出）';
        pickOverlay.hidden = false;
        pickerBanner.hidden = false;
        clearPickHover();
        bindPickingListeners();
    }

    function stopPicking(openAfter = true) {
        state.picking = false;
        unbindPickingListeners();
        document.documentElement.removeAttribute('data-virgo-rail-picking');
        handle.classList.remove('is-picking');
        pickOverlay.hidden = true;
        pickerBanner.hidden = true;
        clearPickHover();
        if (openAfter && !destroyed) setOpen(true);
    }

    // 微耳触控/拖拽与左右吸边：
    // - 按下即在 window 挂 move/up/cancel 与 blur/visibilitychange 兜底，防止手机 WebView 丢 capture 断链
    // - 触控拖拽阈值放宽至 12px（鼠标保持 6px），杜绝手机指肚轻点微抖误判吞点击
    // - pointerup 未拖拽直接展开/收起（不依赖不稳定的移动端合成 click），并用 dock 捕获盾挡住 260ms 内同手势穿透 click
    function attachDragWindowListeners() {
        if (dragWinListenersBound) return;
        dragWinListenersBound = true;
        window.addEventListener('pointermove', onHandlePointerMove, { passive: false });
        window.addEventListener('pointerup', finishDrag, true);
        window.addEventListener('pointercancel', finishDrag, true);
        window.addEventListener('blur', cancelActiveDrag);
        document.addEventListener('visibilitychange', onVisibilityCancelDrag);
    }

    function detachDragWindowListeners() {
        if (!dragWinListenersBound) return;
        dragWinListenersBound = false;
        window.removeEventListener('pointermove', onHandlePointerMove);
        window.removeEventListener('pointerup', finishDrag, true);
        window.removeEventListener('pointercancel', finishDrag, true);
        window.removeEventListener('blur', cancelActiveDrag);
        document.removeEventListener('visibilitychange', onVisibilityCancelDrag);
    }

    function cancelActiveDrag() {
        if (!dragCtx) return;
        const pid = dragCtx.pointerId;
        dragCtx = null;
        detachDragWindowListeners();
        try {
            if (handle.hasPointerCapture?.(pid)) handle.releasePointerCapture(pid);
        } catch {}
        handle.classList.remove('is-pressing', 'is-dragging');
        snapGuide.classList.remove('is-visible');
        positionHandle(true);
    }

    function onVisibilityCancelDrag() {
        if (document.hidden) cancelActiveDrag();
    }

    const onHandlePointerDown = (e) => {
        if (destroyed || state.picking) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.isPrimary === false) return;
        if (dragCtx) cancelActiveDrag();
        e.stopPropagation();
        clearSnapSettleTimer();
        const hRect = handle.getBoundingClientRect();
        const isTouch = e.pointerType === 'touch' || (e.pointerType !== 'mouse' && (mobileMq.matches || coarseMq.matches));
        dragCtx = {
            pointerId: e.pointerId,
            isTouch,
            dragThreshold: isTouch ? 12 : 6,
            startX: e.clientX,
            startY: e.clientY,
            originLeft: hRect.left,
            originTop: hRect.top,
            moved: false,
            wasOpen: state.open,
            previewEdge: state.edge
        };
        handle.classList.add('is-pressing');
        attachDragWindowListeners();
        try {
            handle.setPointerCapture(e.pointerId);
        } catch {}
    };

    const onHandlePointerMove = (e) => {
        if (!dragCtx || e.pointerId !== dragCtx.pointerId) return;
        const dx = e.clientX - dragCtx.startX;
        const dy = e.clientY - dragCtx.startY;
        if (!dragCtx.moved && Math.hypot(dx, dy) >= dragCtx.dragThreshold) {
            dragCtx.moved = true;
            if (state.open) setOpen(false);
            handle.style.right = '';
            handle.style.left = `${Math.round(dragCtx.originLeft)}px`;
            handle.classList.remove('is-pressing');
            handle.classList.add('is-dragging');
        }
        if (!dragCtx.moved) return;
        if (e.cancelable) e.preventDefault();

        const { vw } = getViewportSize();
        const hW = handle.offsetWidth || (mobileMq.matches ? 44 : 24);
        const nextTop = clampHandleTop(dragCtx.originTop + dy);
        const nextLeft = Math.max(0, Math.min(vw - hW, dragCtx.originLeft + dx));
        handle.style.right = '';
        handle.style.left = `${Math.round(nextLeft)}px`;
        handle.style.top = `${Math.round(nextTop)}px`;

        const centerX = nextLeft + hW / 2;
        const targetEdge = centerX < vw / 2 ? 'left' : 'right';
        dragCtx.previewEdge = targetEdge;
        if (targetEdge !== state.edge || Math.abs(dx) > 26) {
            const guideInset = 5;
            snapGuide.style.top = `${Math.round(nextTop + (handle.offsetHeight - 52) / 2)}px`;
            snapGuide.style.left = targetEdge === 'left' ? `${guideInset}px` : '';
            snapGuide.style.right = targetEdge === 'right' ? `${guideInset}px` : '';
            snapGuide.classList.add('is-visible');
        } else {
            snapGuide.classList.remove('is-visible');
        }
    };

    const finishDrag = (e) => {
        if (!dragCtx || e.pointerId !== dragCtx.pointerId) return;
        const ctx = dragCtx;
        dragCtx = null;
        detachDragWindowListeners();
        try {
            if (handle.hasPointerCapture?.(e.pointerId)) handle.releasePointerCapture(e.pointerId);
        } catch {}
        handle.classList.remove('is-pressing', 'is-dragging');
        snapGuide.classList.remove('is-visible');

        if (e.type === 'pointercancel') {
            positionHandle(true);
            return;
        }
        e.stopPropagation();
        if (!ctx.moved) {
            if (e.cancelable) e.preventDefault();
            if (state.edge === 'right' && handle.style.right !== '0px') {
                pinHandleToEdge();
            }
            suppressHandleClickUntil = Date.now() + 450;
            if (!state.open) {
                openedByPointerAt = Date.now();
                dockInteractedAfterOpen = false;
            }
            setOpen(!state.open);
            return;
        }
        suppressHandleClickUntil = Date.now() + 450;
        const { vh } = getViewportSize();
        const hH = handle.offsetHeight || (mobileMq.matches ? 72 : 64);
        const finalTop = parseFloat(handle.style.top) || ctx.originTop;
        state.edge = ctx.previewEdge;
        state.topRatio = Math.max(0.12, Math.min(0.82, (finalTop + hH / 2) / Math.max(1, vh)));
        writeStoredPos({ edge: state.edge, topRatio: state.topRatio });
        positionHandle(false);
    };

    const onHandleClick = (e) => {
        if (destroyed || state.picking) return;
        e.preventDefault();
        e.stopPropagation();
        if (Date.now() < suppressHandleClickUntil) return;
        if (!state.open) {
            openedByPointerAt = Date.now();
            dockInteractedAfterOpen = false;
        }
        setOpen(!state.open);
    };

    // 统一在 dock 捕获阶段吞掉展开瞬间 360ms 内「无新按下手势」的同手势穿透 click，同时对主动二次快点 0 延迟放行
    const onDockCapturePointerDown = () => {
        dockInteractedAfterOpen = true;
    };

    const onDockCaptureKeyDown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') dockInteractedAfterOpen = true;
    };

    const onDockCaptureClick = (e) => {
        if (e.isTrusted && !dockInteractedAfterOpen && Date.now() - openedByPointerAt < 360) {
            e.preventDefault();
            e.stopImmediatePropagation();
        }
    };

    const onHandleKeyDown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen(!state.open);
        }
    };

    const onHandleContextMenu = (e) => {
        e.preventDefault();
    };

    // 取消触屏松手后的兼容鼠标事件链（mousedown/mouseup/click 与 :active 闪灰），不调 stopPropagation 避免打断外部成对触控监听
    const onHandleTouchEnd = (e) => {
        if (destroyed || state.picking) return;
        if (e.cancelable) e.preventDefault();
    };

    // 使用 capture: true 捕获文档按下事件，确保点击带 stopPropagation() 的弹窗或第三方面板也能正常收起侧边条
    const onDocPointerDown = (e) => {
        if (!state.open || destroyed) return;
        const path = typeof e.composedPath === 'function' ? e.composedPath() : null;
        if (path ? (path.includes(dock) || path.includes(handle)) : (dock.contains(e.target) || handle.contains(e.target))) {
            return;
        }
        setOpen(false);
    };

    const onDocKeyDown = (e) => {
        if (destroyed || e.key !== 'Escape') return;
        if (e.isComposing || e.keyCode === 229) return;
        if (state.renamingKey) {
            e.preventDefault();
            e.stopPropagation();
            closeRename();
        } else if (state.picking) {
            e.preventDefault();
            e.stopPropagation();
            stopPicking(false);
        } else if (state.editing) {
            e.preventDefault();
            e.stopPropagation();
            state.editing = false;
            state.offlineExpanded = false;
            render();
        } else if (state.open) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
        }
    };

    const onScrollList = () => {
        syncScrollFade();
    };

    // resize（含手机弹软键盘）仅重新定位微耳与侧边条，绝不全量 render() 重建列表打断输入或丢滚动位置
    const scheduleLayoutSync = () => {
        if (destroyed || layoutRaf) return;
        layoutRaf = window.requestAnimationFrame(() => {
            layoutRaf = 0;
            if (destroyed) return;
            if (!dragCtx) positionHandle(true);
            if (state.open) positionDock();
            if (state.picking) clearPickHover();
        });
    };

    const onRenameKeyDown = (e) => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            commitRename();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            closeRename();
        }
    };

    const onHeadDone = () => {
        state.editing = false;
        state.offlineExpanded = false;
        closeRename();
        render();
    };

    const onPickerDone = () => stopPicking(true);

    // 绑定全部事件监听（与 destroy 严格 1:1 对称释放）
    handle.addEventListener('pointerdown', onHandlePointerDown);
    handle.addEventListener('touchend', onHandleTouchEnd, { passive: false });
    handle.addEventListener('click', onHandleClick);
    handle.addEventListener('keydown', onHandleKeyDown);
    handle.addEventListener('contextmenu', onHandleContextMenu);
    dock.addEventListener('pointerdown', onDockCapturePointerDown, true);
    dock.addEventListener('keydown', onDockCaptureKeyDown, true);
    dock.addEventListener('click', onDockCaptureClick, true);

    scrollEl.addEventListener('scroll', onScrollList, { passive: true });
    headDoneBtn.addEventListener('click', onHeadDone);
    pickerDone.addEventListener('click', onPickerDone);
    renameOk.addEventListener('click', commitRename);
    renameCancel.addEventListener('click', closeRename);
    renameInput.addEventListener('keydown', onRenameKeyDown);

    document.addEventListener('pointerdown', onDocPointerDown, true);
    document.addEventListener('keydown', onDocKeyDown);
    document.addEventListener('virgo:composer-pad-change', scheduleLayoutSync);
    window.addEventListener('resize', scheduleLayoutSync, { passive: true });
    window.visualViewport?.addEventListener('resize', scheduleLayoutSync, { passive: true });
    mobileMq.addEventListener?.('change', scheduleLayoutSync);
    coarseMq.addEventListener?.('change', scheduleLayoutSync);

    // 首次定位、常驻浅层观察启动与微耳状态同步
    positionHandle(true);
    if (state.items.length > 0) {
        const unresolved = rebindPending();
        ensurePersistentObservers();
        if (unresolved > 0) scheduleBoundedSweeps([400, 1500, 4200]);
    } else {
        syncHandleState();
    }

    return {
        refresh({ restartRebind = false } = {}) {
            if (destroyed) return;
            positionHandle(true);
            if (state.items.length > 0) {
                rebindPending();
                ensurePersistentObservers();
                if (restartRebind) {
                    scheduleBoundedSweeps([220, 800, 2200]);
                }
            } else {
                lastActiveState.clear();
                stopRebindObservers();
                syncHandleState();
            }
            if (state.open) positionDock();
        },
        destroy() {
            if (destroyed) return;
            destroyed = true;
            dragCtx = null;
            detachDragWindowListeners();
            clearSnapSettleTimer();
            stopRebindObservers();
            if (layoutRaf) {
                window.cancelAnimationFrame(layoutRaf);
                layoutRaf = 0;
            }
            if (renderDockRaf) {
                window.cancelAnimationFrame(renderDockRaf);
                renderDockRaf = 0;
            }
            if (renameFocusRaf) {
                window.cancelAnimationFrame(renameFocusRaf);
                renameFocusRaf = 0;
            }
            for (const [t, restoredEl] of restoreTimers.entries()) {
                window.clearTimeout(t);
                restoredEl?.classList?.remove('virgo-rail-just-restored');
            }
            restoreTimers.clear();

            clearPickHover();
            unbindPickingListeners();
            document.documentElement.removeAttribute('data-virgo-rail-picking');

            // 100% 精确还原全部已收纳第三方按钮、伴生孪生触发器与外层透传包装器（含原始行内样式与属性）
            for (const key of [...boundElements.keys()]) {
                detachSourceElement(key, false);
            }
            for (const key of [...boundWrappers.keys(), ...boundCompanions.keys()]) {
                detachPodAssist(key);
            }

            handle.removeEventListener('pointerdown', onHandlePointerDown);
            handle.removeEventListener('touchend', onHandleTouchEnd);
            handle.removeEventListener('click', onHandleClick);
            handle.removeEventListener('keydown', onHandleKeyDown);
            handle.removeEventListener('contextmenu', onHandleContextMenu);
            dock.removeEventListener('pointerdown', onDockCapturePointerDown, true);
            dock.removeEventListener('keydown', onDockCaptureKeyDown, true);
            dock.removeEventListener('click', onDockCaptureClick, true);

            scrollEl.removeEventListener('scroll', onScrollList);
            headDoneBtn.removeEventListener('click', onHeadDone);
            pickerDone.removeEventListener('click', onPickerDone);
            renameOk.removeEventListener('click', commitRename);
            renameCancel.removeEventListener('click', closeRename);
            renameInput.removeEventListener('keydown', onRenameKeyDown);

            document.removeEventListener('pointerdown', onDocPointerDown, true);
            document.removeEventListener('keydown', onDocKeyDown);
            document.removeEventListener('virgo:composer-pad-change', scheduleLayoutSync);
            window.removeEventListener('resize', scheduleLayoutSync);
            window.visualViewport?.removeEventListener('resize', scheduleLayoutSync);
            mobileMq.removeEventListener?.('change', scheduleLayoutSync);
            coarseMq.removeEventListener?.('change', scheduleLayoutSync);

            snapGuide.remove();
            handle.remove();
            dock.remove();
            pickOverlay.remove();
            pickHighlight.remove();
            pickerBanner.remove();
            pickTag.remove();
        }
    };
}
