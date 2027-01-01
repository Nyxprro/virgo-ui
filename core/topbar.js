/*
 * Virgo UI — 顶栏自动隐藏、胶囊测宽、配色/图钉、移动端 ⋯ 菜单及运行时总协调模块
 * 职责：
 * - Windows 任务栏式自动隐藏悬浮毛玻璃顶栏（顶部热区唤出、连续边界防抽搐、420ms 宽容延迟收起）
 * - 打开任意非固定抽屉自动锁定常驻，并同步 `data-virgo-center-drawer` 替代原生 `body:has()` 提层
 * - 顶栏右侧克制工具栏：日夜配色切换（暮夜灰 / 晴空冰雾 / 跟随系统）、图钉固定（Alt+T）与移动端 ⋯ 快捷浮泡
 * - 统一协调 `core/drawers.js`（抽屉幽灵图标、收藏栏热切换、其他开场手柄、手机背景缩放）
 *   与 `core/chat.js`（楼层操作态、时间戳无损精简、默认问号首字徽章、透明 iframe 保护）的生命周期与刷新
 */

import { createChatManager } from './chat.js';
import { createDrawersManager } from './drawers.js';

const SCHEME_STORAGE_KEY = 'virgo-color-scheme';
const PIN_STORAGE_KEY = 'virgo-bar-pinned';
const HIDE_DELAY_MS = 420;
const EDGE_TRIGGER_PX = 14;
const DOCK_CUSHION_PX = 12;

const SCHEMES = [
    { mode: 'dark', icon: 'fa-moon', label: '暮夜灰（深色）', short: '深色' },
    { mode: 'light', icon: 'fa-sun', label: '晴空冰雾（浅色）', short: '浅色' },
    { mode: 'system', icon: 'fa-circle-half-stroke', label: '跟随系统', short: '跟随系统' }
];

function readPref(key, fallback = null) {
    try {
        const val = window.localStorage.getItem(key);
        return val === null ? fallback : val;
    } catch {
        return fallback;
    }
}

function writePref(key, value) {
    try {
        if (value === null || value === undefined) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, String(value));
    } catch {}
}

export function createVirgoRuntime({ onBackdropChange, initialPalette = null, onPaletteResetToDefault = null, onThemeChange = null } = {}) {
    const doc = document;
    const root = doc.documentElement;
    const cleanups = [];
    let active = true;

    const onCleanup = (fn) => cleanups.push(fn);

    const destroy = () => {
        if (!active) return;
        active = false;
        for (let i = cleanups.length - 1; i >= 0; i--) {
            try {
                cleanups[i]();
            } catch (err) {
                console.error('[Virgo UI] 清理资源失败:', err);
            }
        }
        cleanups.length = 0;
    };

    try {
        // 1. 配色模式（默认：暮夜灰深色；扩展单面配色会锁定 data-virgo-scheme 基座但不改写原日夜偏好）
        const savedScheme = readPref(SCHEME_STORAGE_KEY, 'dark');
        let schemeIndex = SCHEMES.findIndex((item) => item.mode === savedScheme);
        if (schemeIndex < 0) schemeIndex = 0;
        let activePalette = initialPalette && initialPalette.id && initialPalette.id !== 'default' && initialPalette.baseScheme
            ? initialPalette
            : null;

        const systemLightMedia = window.matchMedia('(prefers-color-scheme: light)');
        const narrowScreenMedia = window.matchMedia('(max-width: 768px)');
        const coarseTouchMedia = window.matchMedia('(hover: none) and (pointer: coarse)');
        const isMobileTouchMode = () => narrowScreenMedia.matches || coarseTouchMedia.matches;
        let activeToast = null;

        const dismissToast = () => {
            const toast = activeToast;
            activeToast = null;
            if (!toast) return;
            try {
                if (
                    typeof toast.stop === 'function' &&
                    typeof toast.hide === 'function' &&
                    typeof window.toastr?.remove === 'function'
                ) {
                    if (doc.activeElement && toast[0]?.contains?.(doc.activeElement)) {
                        try { doc.activeElement.blur?.(); } catch {}
                    }
                    toast.stop(true, true).hide();
                    window.toastr.remove(toast);
                } else {
                    toast.remove?.();
                }
            } catch {}
        };
        onCleanup(dismissToast);

        const origThemeMeta = doc.head?.querySelector('meta[name="theme-color"]')?.getAttribute('content') ?? null;
        const syncThemeColorMeta = () => {
            const meta = doc.head?.querySelector('meta[name="theme-color"]');
            if (meta) {
                const canvas = window.getComputedStyle(root).getPropertyValue('--v-canvas').trim();
                if (canvas) meta.setAttribute('content', canvas);
            }
            onBackdropChange?.();
        };
        onCleanup(() => {
            const meta = doc.head?.querySelector('meta[name="theme-color"]');
            if (meta && origThemeMeta !== null) meta.setAttribute('content', origThemeMeta);
            root.removeAttribute('data-virgo-palette');
            root.removeAttribute('data-virgo-scheme');
        });

        // 2. 顶栏右侧两枚克制工具图标（日夜切换 + 图钉固定）
        const utilsWrap = doc.createElement('div');
        utilsWrap.id = 'virgo-bar-utils';

        const divider = doc.createElement('span');
        divider.className = 'virgo-dock-divider';
        divider.setAttribute('aria-hidden', 'true');

        const makeDockBtn = (id, iconClass, title, onClick) => {
            const btn = doc.createElement('div');
            btn.id = id;
            btn.setAttribute('role', 'button');
            btn.tabIndex = 0;
            btn.className = 'virgo-dock-btn interactable';
            btn.title = title;
            btn.setAttribute('aria-label', title);
            const icon = doc.createElement('i');
            icon.className = 'fa-solid ' + iconClass;
            icon.setAttribute('aria-hidden', 'true');
            btn.appendChild(icon);
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                onClick();
            });
            btn.addEventListener('keydown', (e) => {
                e.stopPropagation();
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onClick();
                }
            });
            return btn;
        };

        let popSchemeIcon = null;
        let popSchemeBadge = null;
        let popPinBtn = null;
        let popPinBadge = null;
        let popoverOpen = false;

        const syncPopoverUI = () => {
            if (activePalette?.baseScheme) {
                const icon = activePalette.baseScheme === 'light' ? 'fa-sun' : 'fa-moon';
                if (popSchemeIcon) popSchemeIcon.className = 'fa-solid ' + icon;
                if (popSchemeBadge) popSchemeBadge.textContent = activePalette.label;
            } else {
                const current = SCHEMES[schemeIndex];
                if (popSchemeIcon) popSchemeIcon.className = 'fa-solid ' + current.icon;
                if (popSchemeBadge) popSchemeBadge.textContent = current.short;
            }
            if (popPinBtn) popPinBtn.setAttribute('aria-pressed', String(pinned));
            if (popPinBadge) {
                popPinBadge.textContent = pinned ? '已固定' : '自动隐藏';
                popPinBadge.dataset.active = pinned ? '1' : '0';
            }
        };

        const resolveEffectiveScheme = (mode) => {
            if (mode === 'light') return 'light';
            if (mode === 'system') return systemLightMedia.matches ? 'light' : 'dark';
            return 'dark';
        };

        const applyScheme = (notify = false) => {
            if (activePalette?.baseScheme) {
                root.setAttribute('data-virgo-palette', activePalette.id);
                root.setAttribute('data-virgo-scheme', activePalette.baseScheme);
                const iconEl = schemeBtn.querySelector('i');
                if (iconEl) iconEl.className = 'fa-solid ' + (activePalette.baseScheme === 'light' ? 'fa-sun' : 'fa-moon');
                const tip = `Virgo UI 配色：${activePalette.label}（点击切换回默认日夜）`;
                schemeBtn.title = tip;
                schemeBtn.setAttribute('aria-label', tip);
                syncPopoverUI();
                syncThemeColorMeta();
                onThemeChange?.();
                return;
            }
            root.removeAttribute('data-virgo-palette');
            const current = SCHEMES[schemeIndex];
            root.setAttribute('data-virgo-scheme', resolveEffectiveScheme(current.mode));
            const iconEl = schemeBtn.querySelector('i');
            if (iconEl) iconEl.className = 'fa-solid ' + current.icon;
            const tip = `Virgo UI 配色：${current.label}（点击切换）`;
            schemeBtn.title = tip;
            schemeBtn.setAttribute('aria-label', tip);
            syncPopoverUI();
            syncThemeColorMeta();
            onThemeChange?.();
            if (notify) {
                writePref(SCHEME_STORAGE_KEY, current.mode);
                dismissToast();
                activeToast = window.toastr?.info(`已切换至 ${current.label}`, 'Virgo UI', {
                    timeOut: 1400,
                    extendedTimeOut: 300,
                    progressBar: false
                });
            }
        };

        const setPalette = (paletteDef, { resetScheme = false } = {}) => {
            if (!active) return;
            activePalette = paletteDef && paletteDef.id && paletteDef.id !== 'default' && paletteDef.baseScheme
                ? paletteDef
                : null;
            if (resetScheme) schemeIndex = 0;
            applyScheme(false);
        };

        const cycleScheme = () => {
            if (activePalette?.baseScheme) {
                const prevBase = activePalette.baseScheme;
                activePalette = null;
                onPaletteResetToDefault?.();
                schemeIndex = prevBase === 'light' ? 0 : 1;
                applyScheme(true);
                return;
            }
            schemeIndex = (schemeIndex + 1) % SCHEMES.length;
            applyScheme(true);
        };

        const schemeBtn = makeDockBtn('virgo-scheme-btn', SCHEMES[schemeIndex].icon, '切换深浅配色', cycleScheme);

        // 3. 顶栏自动隐藏状态机
        let pinned = readPref(PIN_STORAGE_KEY, '0') === '1';
        let barOpen = pinned;
        let hideTimer = 0;
        let currentDockWidth = 520;
        let lastPointerX = -9999;
        let lastPointerY = -9999;

        const clearHideTimer = () => {
            if (hideTimer) {
                window.clearTimeout(hideTimer);
                hideTimer = 0;
            }
        };
        onCleanup(clearHideTimer);

        const isSidePanelPinned = (panel) => {
            if (!panel) return false;
            if (panel.classList.contains('pinnedOpen')) return true;
            if (panel.id === 'left-nav-panel') return Boolean(doc.querySelector('#lm_button_panel_pin:checked'));
            if (panel.id === 'right-nav-panel') return Boolean(doc.querySelector('#rm_button_panel_pin:checked'));
            if (panel.id === 'WorldInfo') return Boolean(doc.querySelector('#WI_panel_pin:checked'));
            return false;
        };

        const inspectDrawers = () => {
            const holder = doc.getElementById('top-settings-holder');
            if (!holder) return { hasBlocking: false, hasCenter: false };
            let hasBlocking = false;
            let hasCenter = false;
            const openDrawers = holder.querySelectorAll('.drawer-content.openDrawer');
            for (const drawer of openDrawers) {
                if (!drawer.classList.contains('fillLeft') && !drawer.classList.contains('fillRight')) {
                    hasCenter = true;
                }
                if (!isSidePanelPinned(drawer)) {
                    hasBlocking = true;
                }
            }
            return { hasBlocking, hasCenter };
        };

        const syncCenterDrawerAttr = (hasCenter) => {
            if (hasCenter) root.setAttribute('data-virgo-center-drawer', '1');
            else root.removeAttribute('data-virgo-center-drawer');
        };

        const setPopoverOpen = (open) => {
            const next = Boolean(open && active && narrowScreenMedia.matches && !root.hasAttribute('data-tt-drawer-bar'));
            popoverOpen = next;
            if (moreBtn) moreBtn.setAttribute('aria-expanded', String(next));
            if (popover) popover.hidden = !next;
            if (next) syncPopoverUI();
        };

        const setBarState = (open) => {
            if (!active) return;
            barOpen = Boolean(open);
            if (barOpen) {
                root.setAttribute('data-virgo-bar', 'open');
            } else {
                setPopoverOpen(false);
                root.removeAttribute('data-virgo-bar');
            }
        };

        const isPointInBarZone = (clientX, clientY) => {
            const vw = window.innerWidth || 1280;
            // 留出左右顶角 48px 安全区，避免点击右侧/左侧悬浮边条顶部按钮或窗口控制钮时误唤出顶栏
            if (clientY >= 0 && clientY <= EDGE_TRIGGER_PX && clientX >= 48 && clientX <= vw - 48) {
                return true;
            }
            if (!barOpen) return false;
            const half = currentDockWidth / 2;
            const left = vw / 2 - half - DOCK_CUSHION_PX;
            const right = vw / 2 + half + DOCK_CUSHION_PX;
            const bottom = 10 + 44 + DOCK_CUSHION_PX + 2;
            return clientX >= left && clientX <= right && clientY >= 0 && clientY <= bottom;
        };

        let widthRaf = 0;
        const setRootVarIfChanged = (name, val) => {
            if (val === null || val === undefined) {
                if (root.style.getPropertyValue(name)) root.style.removeProperty(name);
            } else if (root.style.getPropertyValue(name) !== val) {
                root.style.setProperty(name, val);
            }
        };

        const syncDockWidth = () => {
            widthRaf = 0;
            if (root.hasAttribute('data-tt-drawer-bar')) {
                setPopoverOpen(false);
                setRootVarIfChanged('--virgo-mob-icon-w', null);
                setRootVarIfChanged('--virgo-mob-dock-h', null);
                root.removeAttribute('data-virgo-bar-wrap');
                return;
            }
            const holder = doc.getElementById('top-settings-holder');
            if (!holder) return;

            const isNarrow = narrowScreenMedia.matches;
            if (!isNarrow && popoverOpen) setPopoverOpen(false);
            let totalWidth = 0;
            let visibleCount = 0;
            let mobileIconCount = 0;

            for (const child of holder.children) {
                if (!(child instanceof HTMLElement)) continue;
                const tag = child.tagName;
                if (
                    tag === 'STYLE' ||
                    tag === 'SCRIPT' ||
                    tag === 'LINK' ||
                    tag === 'TEMPLATE' ||
                    child.classList.contains('drawer-content')
                ) continue;
                if (child.hidden || child.classList.contains('displayNone') || child.classList.contains('hidden')) continue;
                const childStyle = window.getComputedStyle(child);
                if (childStyle.display === 'none') continue;

                if (child.classList.contains('drawer')) {
                    const toggle = child.querySelector(':scope > .drawer-toggle');
                    if (!toggle) continue;
                    if (window.getComputedStyle(toggle).display === 'none') continue;
                    const w = toggle.offsetWidth;
                    if (w > 0 || isNarrow) {
                        totalWidth += w;
                        visibleCount++;
                        mobileIconCount++;
                    }
                } else if (child.id === 'virgo-bar-utils') {
                    totalWidth += child.offsetWidth;
                    visibleCount++;
                    // 移动端折叠为单枚 ⋯ 快捷钮（无分割线），腾出 ~45px 给全部顶栏图标放大触控区
                    mobileIconCount += 1;
                } else {
                    const w = child.offsetWidth;
                    if (w > 0) {
                        totalWidth += w;
                        visibleCount++;
                        mobileIconCount++;
                    }
                }
            }

            if (isNarrow && mobileIconCount > 0) {
                const maxAllowed = Math.max(240, window.innerWidth - 8);
                const extraPx = 12 + Math.max(0, visibleCount - 1) * 1;
                const avail = Math.max(160, maxAllowed - extraPx);
                const rawIconW = Math.floor(avail / mobileIconCount);
                let dockWidth = maxAllowed;
                if (rawIconW >= 26) {
                    const iconW = Math.min(38, rawIconW);
                    setRootVarIfChanged('--virgo-mob-icon-w', `${iconW}px`);
                    setRootVarIfChanged('--virgo-mob-dock-h', null);
                    root.removeAttribute('data-virgo-bar-wrap');
                    dockWidth = Math.min(maxAllowed, mobileIconCount * iconW + extraPx);
                } else {
                    const iconW = 32;
                    const perRow = Math.max(1, Math.floor((maxAllowed - 12) / (iconW + 1)));
                    const rows = Math.max(2, Math.ceil(mobileIconCount / perRow));
                    setRootVarIfChanged('--virgo-mob-icon-w', `${iconW}px`);
                    setRootVarIfChanged('--virgo-mob-dock-h', `${rows * 38 + (rows - 1) * 2 + 8}px`);
                    root.setAttribute('data-virgo-bar-wrap', '1');
                    dockWidth = maxAllowed;
                }
                currentDockWidth = dockWidth;
                setRootVarIfChanged('--virgo-dock-width', `${dockWidth}px`);
                return;
            }

            setRootVarIfChanged('--virgo-mob-icon-w', null);
            setRootVarIfChanged('--virgo-mob-dock-h', null);
            root.removeAttribute('data-virgo-bar-wrap');

            if (totalWidth > 0) {
                const gap = Math.max(0, visibleCount - 1) * 2;
                const horizontalPad = 24;
                const maxAllowed = Math.max(320, window.innerWidth - 24);
                const dockWidth = Math.min(Math.ceil(totalWidth + gap + horizontalPad), maxAllowed);
                currentDockWidth = dockWidth;
                setRootVarIfChanged('--virgo-dock-width', `${dockWidth}px`);
            }
        };

        const scheduleDockWidth = () => {
            if (widthRaf) return;
            widthRaf = window.requestAnimationFrame(syncDockWidth);
        };
        onCleanup(() => {
            if (widthRaf) window.cancelAnimationFrame(widthRaf);
            root.style.removeProperty('--virgo-dock-width');
            root.style.removeProperty('--virgo-mob-icon-w');
            root.style.removeProperty('--virgo-mob-dock-h');
            root.removeAttribute('data-virgo-bar-wrap');
        });

        const revealBar = () => {
            clearHideTimer();
            if (!barOpen) {
                syncDockWidth();
                setBarState(true);
            }
        };

        const scheduleHideBar = (delay = HIDE_DELAY_MS) => {
            clearHideTimer();
            const { hasBlocking } = inspectDrawers();
            if (pinned || popoverOpen || hasBlocking) {
                setBarState(true);
                return;
            }
            hideTimer = window.setTimeout(() => {
                hideTimer = 0;
                if (!active || pinned || popoverOpen || inspectDrawers().hasBlocking) return;
                setBarState(false);
            }, delay);
        };

        const syncPinUI = (notify = false) => {
            pinBtn.setAttribute('aria-pressed', String(pinned));
            const tip = pinned
                ? '顶栏已固定（点击恢复自动隐藏 · Alt+T）'
                : '顶栏自动隐藏中（点击固定常驻 · Alt+T）';
            pinBtn.title = tip;
            pinBtn.setAttribute('aria-label', tip);
            syncPopoverUI();
            if (pinned) {
                root.setAttribute('data-virgo-pinned', '1');
                revealBar();
            } else {
                root.removeAttribute('data-virgo-pinned');
                if (!popoverOpen && !inspectDrawers().hasBlocking && !isPointInBarZone(lastPointerX, lastPointerY)) {
                    scheduleHideBar(260);
                }
            }
            if (notify) {
                writePref(PIN_STORAGE_KEY, pinned ? '1' : '0');
                dismissToast();
                activeToast = window.toastr?.info(
                    pinned ? '顶栏已固定常驻' : '顶栏已恢复自动隐藏',
                    'Virgo UI',
                    { timeOut: 1400, extendedTimeOut: 300, progressBar: false }
                );
            }
        };

        const togglePin = () => {
            pinned = !pinned;
            syncPinUI(true);
        };

        const pinBtn = makeDockBtn('virgo-pin-btn', 'fa-thumbtack', '固定/自动隐藏顶栏', togglePin);
        const moreBtn = makeDockBtn('virgo-more-btn', 'fa-ellipsis', '更多快捷开关（配色 / 固定顶栏）', () => {
            setPopoverOpen(!popoverOpen);
        });
        moreBtn.setAttribute('aria-haspopup', 'menu');
        moreBtn.setAttribute('aria-expanded', 'false');
        utilsWrap.append(divider, schemeBtn, pinBtn, moreBtn);

        // 移动端顶栏 ⋯ 伴生毛玻璃快捷浮泡（挂载至 body 彻底避开 #top-settings-holder，100% 兼容 iOS WebKit）
        const popover = doc.createElement('div');
        popover.id = 'virgo-bar-popover';
        popover.setAttribute('role', 'menu');
        popover.setAttribute('aria-label', 'Virgo UI 快捷开关');
        popover.hidden = true;

        const makePopoverItem = (id, iconClass, labelText, onClick) => {
            const item = doc.createElement('div');
            item.id = id;
            item.className = 'virgo-pop-item interactable';
            item.setAttribute('role', 'menuitem');
            item.tabIndex = 0;

            const icon = doc.createElement('i');
            icon.className = 'fa-solid ' + iconClass;
            icon.setAttribute('aria-hidden', 'true');

            const label = doc.createElement('span');
            label.className = 'virgo-pop-label';
            label.textContent = labelText;

            const badge = doc.createElement('span');
            badge.className = 'virgo-pop-badge';

            item.append(icon, label, badge);
            item.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                onClick();
            });
            item.addEventListener('keydown', (e) => {
                e.stopPropagation();
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onClick();
                }
            });
            return { item, icon, badge };
        };

        const schemePop = makePopoverItem('virgo-pop-scheme', SCHEMES[schemeIndex].icon, '切换配色', cycleScheme);
        popSchemeIcon = schemePop.icon;
        popSchemeBadge = schemePop.badge;

        const pinPop = makePopoverItem('virgo-pop-pin', 'fa-thumbtack', '固定顶栏', togglePin);
        popPinBtn = pinPop.item;
        popPinBadge = pinPop.badge;

        popover.append(schemePop.item, pinPop.item);
        doc.body.appendChild(popover);
        onCleanup(() => {
            popoverOpen = false;
            popover.remove();
        });

        // 4. 顶部隐形感应热区 + Apple 微光小白条
        const sensor = doc.createElement('div');
        sensor.id = 'virgo-top-sensor';
        sensor.title = '移至此处或点击唤出顶栏（Alt+T 固定）';
        sensor.setAttribute('aria-label', '唤出顶栏');
        doc.body.appendChild(sensor);
        onCleanup(() => sensor.remove());

        sensor.addEventListener('pointerenter', (e) => {
            if (!e.pointerType || e.pointerType === 'mouse' || e.pointerType === 'pen') {
                revealBar();
            }
        });
        sensor.addEventListener('click', (e) => {
            e.stopPropagation();
            revealBar();
        });

        // 5. 挂载顶栏工具按钮与监听（始终保持 #virgo-bar-utils 位于顶栏最右侧，防止后加载第三方图标将其挤入中间；附频次熔断避免与第三方排序监听互相拉扯死循环，视觉顺位由 CSS order: 9999 兜底）
        let utilsReorderWindowStart = 0;
        let utilsReorderCount = 0;
        const mountToTopBar = () => {
            const holder = doc.getElementById('top-settings-holder');
            if (!holder) return false;
            if (holder.lastElementChild !== utilsWrap) {
                const now = Date.now();
                if (now - utilsReorderWindowStart > 600) {
                    utilsReorderWindowStart = now;
                    utilsReorderCount = 0;
                }
                if (!utilsWrap.isConnected || utilsReorderCount < 6) {
                    utilsReorderCount++;
                    holder.appendChild(utilsWrap);
                }
            }
            scheduleDockWidth();
            return true;
        };
        onCleanup(() => utilsWrap.remove());

        const onPointerMove = (e) => {
            if (!active || root.hasAttribute('data-tt-drawer-bar')) return;
            if (root.getAttribute('data-virgo-scrubbing') === '1') return;
            if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
            lastPointerX = e.clientX;
            lastPointerY = e.clientY;
            if (isPointInBarZone(lastPointerX, lastPointerY)) {
                revealBar();
            } else if (barOpen && !pinned && !inspectDrawers().hasBlocking) {
                if (!hideTimer) scheduleHideBar(HIDE_DELAY_MS);
            }
        };

        const onDocLeave = () => {
            lastPointerX = -9999;
            lastPointerY = -9999;
            if (!active || pinned || inspectDrawers().hasBlocking) return;
            scheduleHideBar(HIDE_DELAY_MS);
        };

        const onKeyDown = (e) => {
            if (!active || e.isComposing || e.keyCode === 229) return;
            if (e.key === 'Escape' && popoverOpen) {
                e.preventDefault();
                e.stopPropagation();
                setPopoverOpen(false);
                return;
            }
            if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.repeat && e.key.toLowerCase() === 't') {
                if (root.hasAttribute('data-tt-drawer-bar')) return;
                if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) {
                    return;
                }
                e.preventDefault();
                togglePin();
            }
        };

        const onResize = () => scheduleDockWidth();

        // 移动端/纯触屏：点击顶栏与抽屉以外的空白区自动收起顶栏与 ⋯ 浮泡（抽屉打开或图钉固定时保持锁定）
        const onOutsidePointerDown = (e) => {
            if (!active) return;
            const target = e.target;
            if (popoverOpen) {
                if (target instanceof Element && target.closest('#virgo-bar-popover, #virgo-more-btn')) {
                    return;
                }
                setPopoverOpen(false);
            }
            if (!barOpen || !isMobileTouchMode()) return;
            if (pinned || inspectDrawers().hasBlocking) return;
            if (
                target instanceof Element &&
                target.closest('#top-bar, #top-settings-holder, #virgo-top-sensor, #virgo-bar-popover, .drawer-content, .select2-container, .popup')
            ) {
                return;
            }
            clearHideTimer();
            setBarState(false);
        };

        window.addEventListener('pointermove', onPointerMove, { passive: true });
        doc.addEventListener('pointerdown', onOutsidePointerDown, true);
        doc.addEventListener('mouseleave', onDocLeave);
        window.addEventListener('blur', onDocLeave);
        window.addEventListener('keydown', onKeyDown, true);
        window.addEventListener('resize', onResize, { passive: true });
        narrowScreenMedia.addEventListener('change', onResize);

        onCleanup(() => {
            window.removeEventListener('pointermove', onPointerMove);
            doc.removeEventListener('pointerdown', onOutsidePointerDown, true);
            doc.removeEventListener('mouseleave', onDocLeave);
            window.removeEventListener('blur', onDocLeave);
            window.removeEventListener('keydown', onKeyDown, true);
            window.removeEventListener('resize', onResize);
            narrowScreenMedia.removeEventListener('change', onResize);
        });

        // 6. 挂载拆分子模块（抽屉增强 + 聊天层辅助）
        const drawersManager = createDrawersManager({ narrowScreenMedia });
        onCleanup(() => drawersManager.destroy());

        const chatManager = createChatManager();
        onCleanup(() => chatManager.destroy());

        // 7. 顶栏抽屉锁定、观察与侧栏图钉联动
        let drawerLockRaf = 0;
        let lastDrawerLockSig = '';
        const syncDrawerLock = (force = false) => {
            if (!active) return;
            const holder = doc.getElementById('top-settings-holder');
            const openDrawers = holder ? [...holder.querySelectorAll('.drawer-content.openDrawer')] : [];
            const { hasBlocking, hasCenter } = inspectDrawers();
            const openIds = openDrawers.map((d) => d.id || '').join(',');
            const sig = `${pinned ? 1 : 0}|${hasBlocking ? 1 : 0}|${hasCenter ? 1 : 0}|${openIds}`;
            if (!force && sig === lastDrawerLockSig) return;
            lastDrawerLockSig = sig;
            syncCenterDrawerAttr(hasCenter);
            drawersManager.setupHotswapEnhance();
            const bgDrawer = doc.getElementById('Backgrounds');
            if (bgDrawer?.classList.contains('openDrawer')) {
                drawersManager.syncMobileBgZoom();
            } else {
                drawersManager.closeOpenBgMobileMenus();
            }
            const personaDrawer = doc.getElementById('PersonaManagement');
            if (personaDrawer?.classList.contains('openDrawer')) {
                chatManager.syncDefaultAvatars(false);
            }
            if (hasBlocking || hasCenter) {
                openDrawers.forEach((d) => drawersManager.scheduleTagGhostButtons(d));
            }
            if (pinned || hasBlocking) {
                revealBar();
            } else if (barOpen && !isPointInBarZone(lastPointerX, lastPointerY)) {
                scheduleHideBar(300);
            }
        };

        const scheduleDrawerLock = () => {
            if (!active || drawerLockRaf) return;
            drawerLockRaf = window.requestAnimationFrame(() => { drawerLockRaf = 0; syncDrawerLock(false); });
        };

        onCleanup(() => {
            if (drawerLockRaf) { window.cancelAnimationFrame(drawerLockRaf); drawerLockRaf = 0; }
            lastDrawerLockSig = '';
        });

        const setupHolderObservers = () => {
            const holder = doc.getElementById('top-settings-holder');
            if (!holder) return false;

            mountToTopBar();
            drawersManager.tagGhostIconButtons(holder);
            drawersManager.setupHotswapEnhance();
            const drawerObserver = new MutationObserver((mutations) => {
                let topbarLayoutChanged = false;
                let drawerStateChanged = false;
                for (const m of mutations) {
                    const target = m.target;
                    if (!(target instanceof Element)) continue;
                    if (m.type === 'childList') {
                        if (target === holder) {
                            const onlyUtilsMove = [...m.addedNodes, ...m.removedNodes].every((n) => n === utilsWrap);
                            if (!onlyUtilsMove) {
                                topbarLayoutChanged = true;
                                drawersManager.scheduleTagGhostButtons(holder);
                            } else if (holder.lastElementChild !== utilsWrap) {
                                // 若第三方脚本单独将 #virgo-bar-utils 移离末尾，立即归位且不自触发死循环
                                topbarLayoutChanged = true;
                            }
                            continue;
                        }
                        if (target.parentElement === holder) {
                            topbarLayoutChanged = true;
                        }
                        if (m.addedNodes.length > 0) {
                            const drawerContent = target.closest('.drawer-content');
                            if (drawerContent) {
                                for (const n of m.addedNodes) {
                                    if (n instanceof Element) {
                                        drawersManager.scheduleTagGhostButtons(drawerContent);
                                        break;
                                    }
                                }
                            }
                        }
                    } else if (m.type === 'attributes') {
                        if (target.classList.contains('drawer-content')) {
                            if (m.attributeName === 'class') drawerStateChanged = true;
                        } else if (target.parentElement === holder || target.classList.contains('drawer-toggle')) {
                            topbarLayoutChanged = true;
                        }
                    }
                }
                if (topbarLayoutChanged) {
                    mountToTopBar();
                    scheduleDockWidth();
                }
                if (drawerStateChanged) scheduleDrawerLock();
            });

            drawerObserver.observe(holder, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ['class', 'style', 'hidden']
            });

            const resizeObserver = new ResizeObserver(() => scheduleDockWidth());
            resizeObserver.observe(holder);

            onCleanup(() => {
                drawerObserver.disconnect();
                resizeObserver.disconnect();
            });
            return true;
        };

        if (!setupHolderObservers()) {
            const bodyObs = new MutationObserver(() => {
                if (setupHolderObservers()) bodyObs.disconnect();
            });
            bodyObs.observe(doc.body, { childList: true, subtree: true });
            onCleanup(() => bodyObs.disconnect());
        }

        let pinSyncTimer = 0;
        const onPinCheckboxChange = (e) => {
            const id = e.target?.id;
            if (id === 'lm_button_panel_pin' || id === 'rm_button_panel_pin' || id === 'WI_panel_pin') {
                if (pinSyncTimer) window.clearTimeout(pinSyncTimer);
                pinSyncTimer = window.setTimeout(() => {
                    pinSyncTimer = 0;
                    if (active) syncDrawerLock(true);
                }, 60);
            }
        };
        doc.addEventListener('change', onPinCheckboxChange, true);
        onCleanup(() => {
            if (pinSyncTimer) {
                window.clearTimeout(pinSyncTimer);
                pinSyncTimer = 0;
            }
            doc.removeEventListener('change', onPinCheckboxChange, true);
        });

        // 8. 监听系统深浅色切换（单面扩展配色激活时锁定基座，不受系统深浅色串色）
        const onSystemSchemeChange = () => {
            if (!activePalette?.baseScheme && SCHEMES[schemeIndex].mode === 'system') {
                applyScheme(false);
            }
        };
        systemLightMedia.addEventListener('change', onSystemSchemeChange);
        onCleanup(() => systemLightMedia.removeEventListener('change', onSystemSchemeChange));

        // 9. 初始化完成，激活所有样式与隐藏态
        applyScheme(false);
        syncPinUI(false);
        const initialDrawers = inspectDrawers();
        syncCenterDrawerAttr(initialDrawers.hasCenter);
        root.setAttribute('data-virgo-ready', '1');
        if (pinned || initialDrawers.hasBlocking) setBarState(true);
        else setBarState(false);

        onCleanup(() => {
            root.removeAttribute('data-virgo-ready');
            root.removeAttribute('data-virgo-bar');
            root.removeAttribute('data-virgo-pinned');
            root.removeAttribute('data-virgo-center-drawer');
        });

        return {
            destroy,
            setPalette,
            syncTimestamps: chatManager.syncTimestamps,
            syncDefaultAvatars: chatManager.syncDefaultAvatars,
            getState: () => ({
                scheme: activePalette?.baseScheme || resolveEffectiveScheme(SCHEMES[schemeIndex].mode),
                savedScheme: SCHEMES[schemeIndex].mode,
                palette: activePalette?.id || 'default',
                pinned,
                barOpen,
                dockWidth: currentDockWidth
            }),
            refresh: () => {
                applyScheme(false);
                mountToTopBar();
                scheduleDockWidth();
                drawersManager.tagGhostIconButtons();
                syncDrawerLock(true);
                drawersManager.setupHotswapEnhance();
                drawersManager.syncMobileBgZoom();
                chatManager.refresh();
            }
        };
    } catch (err) {
        destroy();
        throw err;
    }
}
