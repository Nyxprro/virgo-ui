/*
 * Virgo UI — 桌面端顶栏自动隐藏、日夜配色与零 :has() 状态管理模块
 * 特性：
 * - Windows 任务栏式自动隐藏悬浮毛玻璃顶栏（顶部热区唤出、连续边界防抽搐、420ms 宽容延迟收起）
 * - 打开任意非固定抽屉自动锁定常驻，并同步 `data-virgo-center-drawer` 替代原生 `body:has()` 提层
 * - 顶栏右侧两枚克制图标：日夜配色切换（默认暮夜灰深色 / 晴空冰雾浅色 / 跟随系统）与图钉固定（Alt+T）
 * - 底部输入胶囊聚焦态与消息操作区状态均以轻量类/属性驱动，全样式表零 `:has()` 开销
 */

const SCHEME_STORAGE_KEY = 'virgo-color-scheme';
const PIN_STORAGE_KEY = 'virgo-bar-pinned';
const BG_MOB_COLS_STORAGE_KEY = 'virgo-bg-mob-cols';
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

export function createVirgoRuntime({ onBackdropChange } = {}) {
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
        // 1. 配色模式（默认：暮夜灰深色）
        const savedScheme = readPref(SCHEME_STORAGE_KEY, 'dark');
        let schemeIndex = SCHEMES.findIndex((item) => item.mode === savedScheme);
        if (schemeIndex < 0) schemeIndex = 0;

        const systemLightMedia = window.matchMedia('(prefers-color-scheme: light)');
        const narrowScreenMedia = window.matchMedia('(max-width: 768px)');
        const coarseTouchMedia = window.matchMedia('(hover: none) and (pointer: coarse)');
        const isMobileTouchMode = () => narrowScreenMedia.matches || coarseTouchMedia.matches;
        let activeToast = null;

        const dismissToast = () => {
            try {
                activeToast?.remove?.();
            } catch {}
            activeToast = null;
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
            const current = SCHEMES[schemeIndex];
            if (popSchemeIcon) popSchemeIcon.className = 'fa-solid ' + current.icon;
            if (popSchemeBadge) popSchemeBadge.textContent = current.short;
            if (popPinBtn) popPinBtn.setAttribute('aria-pressed', String(pinned));
            if (popPinBadge) {
                popPinBadge.textContent = pinned ? '已固定' : '自动隐藏';
                popPinBadge.dataset.active = pinned ? '1' : '0';
            }
        };

        const applyScheme = (notify = false) => {
            const current = SCHEMES[schemeIndex];
            root.setAttribute('data-virgo-scheme', current.mode);
            const iconEl = schemeBtn.querySelector('i');
            if (iconEl) iconEl.className = 'fa-solid ' + current.icon;
            const tip = `Virgo UI 配色：${current.label}（点击切换）`;
            schemeBtn.title = tip;
            schemeBtn.setAttribute('aria-label', tip);
            syncPopoverUI();
            syncThemeColorMeta();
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

        const cycleScheme = () => {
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
            if (!active) return;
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
            if (!active) return;
            if (e.key === 'Escape' && popoverOpen) {
                setPopoverOpen(false);
                return;
            }
            if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key.toLowerCase() === 't') {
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

        // 5.5 零 :has() 识别各抽屉工具栏纯图标按钮并轻量化为幽灵图标（卸载时无痕清除）
        const isDangerIconButton = (btn) =>
            btn.classList.contains('red_button') ||
            btn.classList.contains('redWarningBG') ||
            btn.classList.contains('fa-trash') ||
            btn.classList.contains('fa-trash-can') ||
            Boolean(btn.querySelector('.fa-trash, .fa-trash-can'));

        const tagGhostIconButtons = (scope = doc) => {
            if (!active || !scope) return;
            const buttons = scope.classList?.contains('drawer-content')
                ? scope.querySelectorAll('.menu_button')
                : scope.querySelectorAll('.drawer-content .menu_button');
            for (const btn of buttons) {
                if (btn.classList.contains('virgo-ghost-icon-btn')) continue;
                if (btn.classList.contains('mes_edit_done') || btn.classList.contains('mes_edit_cancel')) continue;
                if ((btn.textContent || '').trim().length > 0) continue;
                const hasIcon =
                    btn.matches('.fa-solid, .fa-regular, .fa-brands, .fas, .far, .fab') ||
                    Boolean(btn.querySelector('i, svg, .fa-solid, .fa-regular, .fa-brands'));
                if (!hasIcon) continue;
                btn.classList.add('virgo-ghost-icon-btn');
                if (isDangerIconButton(btn)) btn.classList.add('virgo-ghost-icon-danger');
            }
        };

        let ghostTagRaf = 0;
        const pendingGhostScopes = new Set();
        const scheduleTagGhostButtons = (scope) => {
            if (!active || !scope) return;
            pendingGhostScopes.add(scope);
            if (ghostTagRaf) return;
            ghostTagRaf = window.requestAnimationFrame(() => {
                ghostTagRaf = 0;
                if (!active) {
                    pendingGhostScopes.clear();
                    return;
                }
                const scopes = Array.from(pendingGhostScopes);
                pendingGhostScopes.clear();
                for (const s of scopes) {
                    if (s === doc || s.isConnected) tagGhostIconButtons(s);
                }
            });
        };

        onCleanup(() => {
            if (ghostTagRaf) {
                window.cancelAnimationFrame(ghostTagRaf);
                ghostTagRaf = 0;
            }
            pendingGhostScopes.clear();
            doc.querySelectorAll('.virgo-ghost-icon-btn').forEach((el) =>
                el.classList.remove('virgo-ghost-icon-btn', 'virgo-ghost-icon-danger')
            );
        });

        // 5.6 右侧角色管理栏收藏热切换（#HotSwapWrapper .hotswap）：PC 滚轮横向滚动 + 超出一排自动显示展开/收起钮
        let hotswapCleanup = null;
        let scheduleHotswapSyncRef = null;
        let syncMobileBgZoomRef = null;
        let closeOpenBgMobileMenusRef = null;
        let scheduleDefaultAvatarsSyncRef = null;
        const setupHotswapEnhance = () => {
            if (hotswapCleanup) {
                scheduleHotswapSyncRef?.();
                return true;
            }
            const wrapper = doc.getElementById('HotSwapWrapper');
            const hotswap = wrapper?.querySelector('.hotswap');
            if (!wrapper || !hotswap) return false;

            let toggleBtn = wrapper.querySelector('#virgo-hotswap-toggle');
            if (!toggleBtn) {
                toggleBtn = doc.createElement('button');
                toggleBtn.id = 'virgo-hotswap-toggle';
                toggleBtn.type = 'button';
                toggleBtn.className = 'virgo-hotswap-toggle interactable';
                toggleBtn.hidden = true;
                toggleBtn.setAttribute('aria-expanded', 'false');
                toggleBtn.title = '展开全部收藏角色';
                toggleBtn.setAttribute('aria-label', '展开全部收藏角色');
                const chevron = doc.createElement('i');
                chevron.className = 'fa-solid fa-chevron-down';
                chevron.setAttribute('aria-hidden', 'true');
                toggleBtn.appendChild(chevron);
                wrapper.appendChild(toggleBtn);
            }

            let expanded = false;
            let syncRaf = 0;

            const setExpanded = (next) => {
                expanded = Boolean(next);
                wrapper.classList.toggle('virgo-hotswap-expanded', expanded);
                toggleBtn.setAttribute('aria-expanded', String(expanded));
                const tip = expanded ? '收起收藏栏为单排横滑' : '展开全部收藏角色';
                toggleBtn.title = tip;
                toggleBtn.setAttribute('aria-label', tip);
                if (!expanded) hotswap.scrollTop = 0;
            };

            const syncHotswapToggle = () => {
                syncRaf = 0;
                if (!active || !wrapper.isConnected || !hotswap.isConnected) return;
                const avatarCount = hotswap.querySelectorAll(':scope > .avatar').length;
                if (avatarCount < 2) {
                    if (expanded) setExpanded(false);
                    toggleBtn.hidden = true;
                    return;
                }
                if (expanded) {
                    toggleBtn.hidden = false;
                    return;
                }
                const clientW = hotswap.clientWidth;
                if (clientW <= 0) return;
                toggleBtn.hidden = hotswap.scrollWidth <= clientW + 2;
            };

            const scheduleHotswapSync = () => {
                if (syncRaf) return;
                syncRaf = window.requestAnimationFrame(syncHotswapToggle);
            };
            scheduleHotswapSyncRef = scheduleHotswapSync;

            const onToggleClick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                setExpanded(!expanded);
                scheduleHotswapSync();
            };

            const onHotswapWheel = (e) => {
                if (!active || expanded) return;
                if (hotswap.scrollWidth <= hotswap.clientWidth + 1) return;
                if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || e.deltaY === 0) return;
                e.preventDefault();
                const delta = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * 120 : e.deltaY;
                hotswap.scrollLeft += delta;
            };

            toggleBtn.addEventListener('click', onToggleClick);
            hotswap.addEventListener('wheel', onHotswapWheel, { passive: false });

            const hotswapObs = new MutationObserver(scheduleHotswapSync);
            hotswapObs.observe(hotswap, { childList: true });

            const hotswapResize = new ResizeObserver(scheduleHotswapSync);
            hotswapResize.observe(wrapper);
            hotswapResize.observe(hotswap);

            scheduleHotswapSync();

            hotswapCleanup = () => {
                scheduleHotswapSyncRef = null;
                if (syncRaf) {
                    window.cancelAnimationFrame(syncRaf);
                    syncRaf = 0;
                }
                hotswapObs.disconnect();
                hotswapResize.disconnect();
                toggleBtn.removeEventListener('click', onToggleClick);
                hotswap.removeEventListener('wheel', onHotswapWheel);
                wrapper.classList.remove('virgo-hotswap-expanded');
                toggleBtn.remove();
            };
            return true;
        };
        onCleanup(() => {
            hotswapCleanup?.();
            hotswapCleanup = null;
        });

        const syncDrawerLock = () => {
            if (!active) return;
            const { hasBlocking, hasCenter } = inspectDrawers();
            syncCenterDrawerAttr(hasCenter);
            setupHotswapEnhance();
            const bgDrawer = doc.getElementById('Backgrounds');
            if (bgDrawer?.classList.contains('openDrawer')) {
                syncMobileBgZoomRef?.();
            } else {
                closeOpenBgMobileMenusRef?.();
            }
            const personaDrawer = doc.getElementById('PersonaManagement');
            if (personaDrawer?.classList.contains('openDrawer')) {
                scheduleDefaultAvatarsSyncRef?.(false);
            }
            if (hasBlocking || hasCenter) {
                const holder = doc.getElementById('top-settings-holder');
                holder?.querySelectorAll('.drawer-content.openDrawer').forEach((d) => scheduleTagGhostButtons(d));
            }
            if (pinned || hasBlocking) {
                revealBar();
            } else if (barOpen && !isPointInBarZone(lastPointerX, lastPointerY)) {
                scheduleHideBar(300);
            }
        };

        const setupHolderObservers = () => {
            const holder = doc.getElementById('top-settings-holder');
            if (!holder) return false;

            mountToTopBar();
            tagGhostIconButtons(holder);
            setupHotswapEnhance();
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
                                scheduleTagGhostButtons(holder);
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
                                        scheduleTagGhostButtons(drawerContent);
                                        break;
                                    }
                                }
                            }
                        }
                    } else if (m.type === 'attributes') {
                        if (target.classList.contains('drawer-content')) {
                            drawerStateChanged = true;
                        } else if (target.parentElement === holder || target.classList.contains('drawer-toggle')) {
                            topbarLayoutChanged = true;
                        }
                    }
                }
                if (topbarLayoutChanged) {
                    mountToTopBar();
                    scheduleDockWidth();
                }
                if (drawerStateChanged) syncDrawerLock();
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
                    if (active) syncDrawerLock();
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

        // 6. 轻量同步“展开更多消息按钮 / 编辑态”，避免使用高开销的 .mes:has()
        const MES_ACTION_TRIGGER_SEL =
            '.extraMesButtonsHint, .mes_edit, .mes_edit_done, .mes_edit_cancel, .mes_reasoning_edit, .mes_reasoning_edit_done, .mes_reasoning_edit_cancel';
        const MES_ACTION_OPEN_SEL = '.extraMesButtons.visible, .edit_textarea, .reasoning_edit_textarea';
        let mesActionsRaf = 0;
        let mesActionsTimer = 0;

        const syncMesActionsState = (focusMes = null) => {
            if (!active) return;
            doc.querySelectorAll('.mes.virgo-mes-actions-open').forEach((el) => {
                if (!el.isConnected || !el.querySelector(MES_ACTION_OPEN_SEL)) {
                    el.classList.remove('virgo-mes-actions-open');
                }
            });
            if (focusMes && focusMes.isConnected) {
                const keepOpen = Boolean(focusMes.querySelector(MES_ACTION_OPEN_SEL));
                focusMes.classList.toggle('virgo-mes-actions-open', keepOpen);
            }
        };

        const scheduleMesActionsSync = (focusMes = null) => {
            if (mesActionsRaf) window.cancelAnimationFrame(mesActionsRaf);
            mesActionsRaf = window.requestAnimationFrame(() => {
                mesActionsRaf = 0;
                syncMesActionsState(focusMes);
            });
            if (mesActionsTimer) window.clearTimeout(mesActionsTimer);
            mesActionsTimer = window.setTimeout(() => {
                mesActionsTimer = 0;
                syncMesActionsState(focusMes);
            }, 260);
        };

        const onChatClick = (e) => {
            const target = e.target;
            if (!(target instanceof Element)) return;
            const hint = target.closest(MES_ACTION_TRIGGER_SEL);
            const hasOpenMes = Boolean(doc.querySelector('.mes.virgo-mes-actions-open'));
            if (!hint && !hasOpenMes) return;
            const mes = hint ? hint.closest('.mes') : null;
            scheduleMesActionsSync(mes);
        };
        const onChatEscape = (e) => {
            if (e.key !== 'Escape') return;
            if (!doc.querySelector('.mes.virgo-mes-actions-open')) return;
            scheduleMesActionsSync(null);
        };
        doc.addEventListener('click', onChatClick, true);
        doc.addEventListener('keydown', onChatEscape, true);
        onCleanup(() => {
            if (mesActionsRaf) {
                window.cancelAnimationFrame(mesActionsRaf);
                mesActionsRaf = 0;
            }
            if (mesActionsTimer) {
                window.clearTimeout(mesActionsTimer);
                mesActionsTimer = 0;
            }
            doc.removeEventListener('click', onChatClick, true);
            doc.removeEventListener('keydown', onChatEscape, true);
            doc.querySelectorAll('.mes.virgo-mes-actions-open').forEach((el) =>
                el.classList.remove('virgo-mes-actions-open')
            );
        });

        // 6.5 聊天时间戳前端无损精简（仅展示层缩写：当天 HH:MM / 昨天 HH:MM / 同年 MM/DD HH:MM / 跨年 YYYY/MM/DD HH:MM；
        //     保留原完整时间与 API/模型 title 悬停提示，不改动聊天 JSON，仅浅层观察 #chat childList 零流式开销，停用 100% 还原）
        const MONTH_MAP = {
            jan: 0, january: 0,
            feb: 1, february: 1,
            mar: 2, march: 2,
            apr: 3, april: 3,
            may: 4,
            jun: 5, june: 5,
            jul: 6, july: 6,
            aug: 7, august: 7,
            sep: 8, sept: 8, september: 8,
            oct: 9, october: 9,
            nov: 10, november: 10,
            dec: 11, december: 11
        };

        const pad2 = (n) => (n < 10 ? `0${n}` : String(n));

        const buildValidDate = (y, mIdx, d, h, min) => {
            if (y < 1990 || y > 2100 || mIdx < 0 || mIdx > 11 || d < 1 || d > 31 || h < 0 || h > 23 || min < 0 || min > 59) {
                return null;
            }
            const dt = new Date(y, mIdx, d, h, min, 0, 0);
            if (Number.isNaN(dt.getTime()) || dt.getMonth() !== mIdx || dt.getDate() !== d) return null;
            return dt;
        };

        const applyMeridiem = (hour, ap, zhPeriod = '') => {
            let h = hour;
            if (ap) {
                const upper = ap.toUpperCase();
                if (upper === 'PM' && h < 12) h += 12;
                else if (upper === 'AM' && h === 12) h = 0;
            } else if (zhPeriod) {
                if ((zhPeriod === '下午' || zhPeriod === '傍晚' || zhPeriod === '晚上') && h < 12) h += 12;
                else if (zhPeriod === '中午' && h >= 1 && h <= 11) h += 12;
                else if (zhPeriod === '凌晨' && h === 12) h = 0;
            }
            return h;
        };

        const parseDateText = (text) => {
            const s = String(text || '').trim().replace(/\s+/g, ' ');
            if (!s) return null;

            // 1) 英文常规（December 24, 2026 7:05 PM / Dec 24, 2026, 19:05）
            let m = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?:,?\s+at)?\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
            if (m) {
                const mon = MONTH_MAP[m[1].toLowerCase()];
                if (mon !== undefined) {
                    return buildValidDate(Number(m[3]), mon, Number(m[2]), applyMeridiem(Number(m[4]), m[6]), Number(m[5]));
                }
            }

            // 2) 英文日-月-年（24 December 2026 19:05 / 24 Dec 2026, 7:05 pm）
            m = s.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})(?:,?\s+at)?\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
            if (m) {
                const mon = MONTH_MAP[m[2].toLowerCase()];
                if (mon !== undefined) {
                    return buildValidDate(Number(m[3]), mon, Number(m[1]), applyMeridiem(Number(m[4]), m[6]), Number(m[5]));
                }
            }

            // 3) 中文格式（2026年12月24日晚上7点05分 / 2026年12月24日 19:05 / 2026年12月24日下午7:05）
            m = s.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日\s*(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上)?\s*(\d{1,2})[:点时](\d{1,2})(?:分)?(?::\d{2})?\s*(AM|PM)?$/i);
            if (m) {
                return buildValidDate(Number(m[1]), Number(m[2]) - 1, Number(m[3]), applyMeridiem(Number(m[5]), m[7], m[4] || ''), Number(m[6]));
            }

            // 4) 数字 ISO / 斜杠年-月-日（2026-12-24 19:05 / 2026/12/24 7:05 PM）
            m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})[T,\s]+(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
            if (m) {
                return buildValidDate(Number(m[1]), Number(m[2]) - 1, Number(m[3]), applyMeridiem(Number(m[4]), m[6]), Number(m[5]));
            }

            // 5) 美式数字月/日/年（12/24/2026, 7:05 PM）
            m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})[,\s]+(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
            if (m) {
                return buildValidDate(Number(m[3]), Number(m[1]) - 1, Number(m[2]), applyMeridiem(Number(m[4]), m[6]), Number(m[5]));
            }

            // 6) 酒馆 humanizedDateTime（2026-12-24@19h05m12s）
            m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})@(\d{1,2})h(\d{1,2})m/i);
            if (m) {
                return buildValidDate(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
            }

            return null;
        };

        const parseTimestampDate = (rawText, mesEl) => {
            const parsed = parseDateText(rawText);
            if (parsed) return parsed;
            const mesIdAttr = mesEl?.getAttribute('mesid');
            if (mesIdAttr !== null && mesIdAttr !== '') {
                const idx = Number(mesIdAttr);
                try {
                    const sd = globalThis.SillyTavern?.getContext?.()?.chat?.[idx]?.send_date;
                    if (typeof sd === 'number' && Number.isFinite(sd)) {
                        const dt = new Date(sd);
                        if (!Number.isNaN(dt.getTime())) return dt;
                    } else if (typeof sd === 'string' && sd.trim()) {
                        const fromSd = parseDateText(sd);
                        if (fromSd) return fromSd;
                        const tsNum = Date.parse(sd);
                        if (Number.isFinite(tsNum)) return new Date(tsNum);
                    }
                } catch {}
            }
            return null;
        };

        const formatCompactTimestamp = (date, now) => {
            const hhmm = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
            const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
            const msgDayStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
            const dayDiff = Math.round((todayStart - msgDayStart) / 86400000);
            if (dayDiff === 0) return hhmm;
            if (dayDiff === 1) return `昨天 ${hhmm}`;
            if (date.getFullYear() === now.getFullYear()) {
                return `${pad2(date.getMonth() + 1)}/${pad2(date.getDate())} ${hhmm}`;
            }
            return `${date.getFullYear()}/${pad2(date.getMonth() + 1)}/${pad2(date.getDate())} ${hhmm}`;
        };

        const getTimestampText = (ts) => {
            let out = '';
            for (const node of ts.childNodes) {
                if (node.nodeType === Node.TEXT_NODE) out += node.nodeValue || '';
            }
            return out.trim();
        };

        const setTimestampText = (ts, nextText) => {
            const textNodes = [];
            for (const node of ts.childNodes) {
                if (node.nodeType === Node.TEXT_NODE) textNodes.push(node);
            }
            const hasLeadingEl = Boolean(ts.firstElementChild && (!textNodes[0] || ts.firstElementChild.compareDocumentPosition(textNodes[0]) & Node.DOCUMENT_POSITION_FOLLOWING));
            const value = `${hasLeadingEl ? ' ' : ''}${nextText}`;
            if (textNodes.length > 0) {
                const targetNode = textNodes.find((n) => (n.nodeValue || '').trim().length > 0) || textNodes[0];
                targetNode.nodeValue = value;
                for (const n of textNodes) {
                    if (n !== targetNode) n.nodeValue = '';
                }
            } else {
                ts.appendChild(doc.createTextNode(value));
            }
        };

        const formatTimestampEl = (ts, now, dayKey) => {
            if (!(ts instanceof HTMLElement)) return;
            const currentText = getTimestampText(ts);
            if (!currentText) return;

            const isAlreadyShort = Boolean(ts.dataset.virgoShortTs && currentText === ts.dataset.virgoShortTs);
            if (isAlreadyShort && ts.dataset.virgoTsDayKey === dayKey) return;

            const rawText = isAlreadyShort ? (ts.dataset.virgoRawTs || currentText) : currentText;
            const currentTitle = ts.getAttribute('title') || '';
            if (!isAlreadyShort) {
                if (ts.dataset.virgoOrigTitle === undefined || ts.dataset.virgoAppliedTitle !== currentTitle) {
                    ts.dataset.virgoOrigTitle = currentTitle;
                }
            }

            const date = parseTimestampDate(rawText, ts.closest('.mes'));
            if (!date) {
                if (!isAlreadyShort) {
                    delete ts.dataset.virgoRawTs;
                    delete ts.dataset.virgoShortTs;
                    delete ts.dataset.virgoTsDayKey;
                }
                return;
            }

            const shortText = formatCompactTimestamp(date, now);
            ts.dataset.virgoRawTs = rawText;
            ts.dataset.virgoShortTs = shortText;
            ts.dataset.virgoTsDayKey = dayKey;

            if (currentText !== shortText) {
                setTimestampText(ts, shortText);
            }

            const origTitle = ts.dataset.virgoOrigTitle || '';
            const nextTitle = origTitle ? `${rawText}\n${origTitle}` : rawText;
            if (currentTitle !== nextTitle) {
                ts.setAttribute('title', nextTitle);
            }
            ts.dataset.virgoAppliedTitle = nextTitle;
        };

        const restoreTimestamps = () => {
            doc.querySelectorAll('#chat .mes .timestamp[data-virgo-raw-ts]').forEach((ts) => {
                if (!(ts instanceof HTMLElement)) return;
                const rawText = ts.dataset.virgoRawTs;
                if (rawText && getTimestampText(ts) === ts.dataset.virgoShortTs) {
                    setTimestampText(ts, rawText);
                }
                if (ts.dataset.virgoAppliedTitle !== undefined && (ts.getAttribute('title') || '') === ts.dataset.virgoAppliedTitle) {
                    const origTitle = ts.dataset.virgoOrigTitle || '';
                    if (origTitle) ts.setAttribute('title', origTitle);
                    else ts.removeAttribute('title');
                }
                delete ts.dataset.virgoRawTs;
                delete ts.dataset.virgoShortTs;
                delete ts.dataset.virgoTsDayKey;
                delete ts.dataset.virgoOrigTitle;
                delete ts.dataset.virgoAppliedTitle;
            });
        };

        let tsSyncRaf = 0;
        let chatTsObserver = null;
        let observedChatEl = null;

        const syncTimestamps = () => {
            tsSyncRaf = 0;
            if (!active) return;
            const chat = doc.getElementById('chat');
            if (!chat) return;
            if (chat !== observedChatEl) {
                chatTsObserver?.disconnect();
                chatTsObserver = new MutationObserver(() => scheduleTimestampSync());
                chatTsObserver.observe(chat, { childList: true });
                observedChatEl = chat;
            }
            const now = new Date();
            const dayKey = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
            chat.querySelectorAll('.mes .timestamp').forEach((ts) => formatTimestampEl(ts, now, dayKey));
        };

        const scheduleTimestampSync = () => {
            if (!active || tsSyncRaf) return;
            tsSyncRaf = window.requestAnimationFrame(syncTimestamps);
        };

        syncTimestamps();
        onCleanup(() => {
            if (tsSyncRaf) {
                window.cancelAnimationFrame(tsSyncRaf);
                tsSyncRaf = 0;
            }
            chatTsObserver?.disconnect();
            chatTsObserver = null;
            observedChatEl = null;
            restoreTimestamps();
        });

        // 6.6 默认问号头像 -> Apple 通讯录首字徽章（聊天区 + 用户设定管理抽屉）
        //     通过「默认路径匹配 + 16×16 灰度指纹缓存」双保险识别酒馆新建人设复制出来的默认问号图，
        //     零网络请求、零流式开销、零自定义头像误伤、不改动 img[src] 与原文件，停用 100% 还原。
        const USER_DEFAULT_FP = new Uint8Array([
            101,101,101,101,101,94,83,77,78,83,94,101,101,101,101,101,
            101,101,101,101,76,19,7,2,2,7,19,74,101,101,101,101,
            101,101,101,98,11,0,31,55,53,25,0,9,98,101,101,101,
            101,101,101,92,0,17,73,10,13,85,2,0,88,101,101,101,
            101,101,101,68,0,3,10,0,27,75,0,0,66,101,101,101,
            101,101,101,50,0,1,1,30,63,8,0,0,50,101,101,101,
            101,101,101,99,37,0,0,43,28,0,0,36,99,101,101,101,
            101,101,101,101,94,17,0,37,25,0,16,93,101,101,101,101,
            101,101,101,101,100,55,0,0,0,0,55,100,101,101,101,101,
            101,101,101,92,47,9,0,1,1,0,9,47,92,101,101,101,
            86,67,32,2,0,1,1,1,1,1,1,0,3,33,67,86,
            11,1,0,1,1,1,1,1,1,1,1,1,1,0,1,11,
            1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,
            0,0,0,0,1,1,1,1,1,1,1,1,0,0,0,0,
            71,58,47,38,32,25,24,23,23,23,25,31,38,47,58,71,
            101,101,101,101,101,100,99,99,99,99,100,101,101,101,101,101
        ]);
        const DEFAULT_USER_URL_RE = /(?:^|[/?&=])user-default\.png(?:$|[?#&])/i;
        const DEFAULT_AI_URL_RE = /(?:^|[/?&=])ai4\.png(?:$|[?#&])/i;
        const MONOGRAM_TRIM_RE = /^[\s"'`~·•\-_—【】\[\]（）()《》「」『』@#]+/;

        const defaultAvatarCache = new Map();
        const pendingAvatarImgs = new WeakSet();
        let fpCanvas = null;
        let fpCtx = null;
        let avatarSyncRaf = 0;
        let avatarSyncInvalidate = false;
        let chatAvatarObserver = null;
        let observedChatForAvatar = null;
        let personaAvatarObserver = null;
        let observedPersonaBlock = null;

        const extractMonogram = (rawName, fallback = 'U') => {
            const s = String(rawName || '').trim();
            if (!s || /^\[unnamed persona\]$/i.test(s) || /^unnamed persona$/i.test(s)) return fallback;
            const stripped = s.replace(MONOGRAM_TRIM_RE, '') || s;
            const first = Array.from(stripped)[0] || fallback;
            return /^[a-z]$/.test(first) ? first.toUpperCase() : first;
        };

        const matchesUserDefaultFingerprint = (img) => {
            if (!img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) return null;
            try {
                if (!fpCanvas) {
                    fpCanvas = doc.createElement('canvas');
                    fpCanvas.width = 16;
                    fpCanvas.height = 16;
                    fpCtx = fpCanvas.getContext('2d', { willReadFrequently: true });
                }
                if (!fpCtx) return false;
                fpCtx.clearRect(0, 0, 16, 16);
                fpCtx.drawImage(img, 0, 0, 16, 16);
                const data = fpCtx.getImageData(0, 0, 16, 16).data;
                let lumaDiff = 0;
                let chromaSum = 0;
                for (let i = 0, p = 0; p < 256; i += 4, p++) {
                    const r = data[i];
                    const g = data[i + 1];
                    const b = data[i + 2];
                    const luma = (r * 77 + g * 150 + b * 29) >> 8;
                    lumaDiff += Math.abs(luma - USER_DEFAULT_FP[p]);
                    chromaSum += Math.abs(r - g) + Math.abs(g - b);
                }
                return lumaDiff / 256 <= 12 && chromaSum / 256 <= 6;
            } catch {
                return false;
            }
        };

        const clearAvatarMonogram = (avatarEl) => {
            if (avatarEl.hasAttribute('data-virgo-monogram')) {
                avatarEl.removeAttribute('data-virgo-monogram');
            }
            if (avatarEl.hasAttribute('data-virgo-monogram-role')) {
                avatarEl.removeAttribute('data-virgo-monogram-role');
            }
        };

        const applyAvatarMonogram = (avatarEl, nameText, role) => {
            const ch = extractMonogram(nameText, role === 'ai' ? 'A' : 'U');
            if (avatarEl.getAttribute('data-virgo-monogram') !== ch) {
                avatarEl.setAttribute('data-virgo-monogram', ch);
            }
            if (role === 'ai') {
                if (avatarEl.getAttribute('data-virgo-monogram-role') !== 'ai') {
                    avatarEl.setAttribute('data-virgo-monogram-role', 'ai');
                }
            } else if (avatarEl.hasAttribute('data-virgo-monogram-role')) {
                avatarEl.removeAttribute('data-virgo-monogram-role');
            }
        };

        const inspectAvatarEl = (avatarEl, nameText, role, pendingReloadSrcs = null) => {
            if (!(avatarEl instanceof HTMLElement)) return;
            const img = avatarEl.querySelector(':scope > img');
            if (!(img instanceof HTMLImageElement)) {
                clearAvatarMonogram(avatarEl);
                return;
            }
            const rawSrc = img.getAttribute('src') || '';
            const src = rawSrc ? (img.complete && img.currentSrc ? img.currentSrc : (img.src || rawSrc)) : '';
            if (!src) {
                clearAvatarMonogram(avatarEl);
                return;
            }

            // 快路径 1：直接匹配内置默认图文件名
            if (DEFAULT_USER_URL_RE.test(src)) {
                applyAvatarMonogram(avatarEl, nameText, role === 'ai' ? 'ai' : 'user');
                return;
            }
            if (role === 'ai') {
                if (DEFAULT_AI_URL_RE.test(src)) {
                    applyAvatarMonogram(avatarEl, nameText, 'ai');
                } else {
                    clearAvatarMonogram(avatarEl);
                }
                return;
            }

            // 若人设列表里同名 src 正在重载，先跳过指纹采样并清掉旧徽章，防 #chat 旧解码帧反过来投毒缓存
            if (pendingReloadSrcs?.has(src)) {
                clearAvatarMonogram(avatarEl);
                return;
            }

            // 快路径 2：命中缓存结果（整场对话同人设仅算一次指纹）
            if (defaultAvatarCache.has(src)) {
                if (defaultAvatarCache.get(src)) applyAvatarMonogram(avatarEl, nameText, 'user');
                else clearAvatarMonogram(avatarEl);
                return;
            }

            // 仅对已解码完成的同源用户/人设图做 16×16 灰度指纹判定
            const matched = matchesUserDefaultFingerprint(img);
            if (matched === null) {
                clearAvatarMonogram(avatarEl);
                pendingReloadSrcs?.add(src);
                if (!pendingAvatarImgs.has(img)) {
                    pendingAvatarImgs.add(img);
                    const onSettled = (isError) => {
                        pendingAvatarImgs.delete(img);
                        img.removeEventListener('load', onLoad);
                        img.removeEventListener('error', onError);
                        if (!active) return;
                        defaultAvatarCache.delete(src);
                        if (isError) {
                            clearAvatarMonogram(avatarEl);
                        } else {
                            scheduleDefaultAvatarsSync(false);
                        }
                    };
                    const onLoad = () => onSettled(false);
                    const onError = () => onSettled(true);
                    img.addEventListener('load', onLoad, { once: true });
                    img.addEventListener('error', onError, { once: true });
                }
                return;
            }
            defaultAvatarCache.set(src, matched);
            if (matched) applyAvatarMonogram(avatarEl, nameText, 'user');
            else clearAvatarMonogram(avatarEl);
        };

        const syncDefaultAvatars = () => {
            avatarSyncRaf = 0;
            if (!active) return;
            if (avatarSyncInvalidate) {
                defaultAvatarCache.clear();
                avatarSyncInvalidate = false;
            }

            const pendingReloadSrcs = new Set();

            // 先扫 #user_avatar_block 再扫 #chat：原地覆写同名头像时优先以人设抽屉新图为准，防止 #chat 旧解码帧污染缓存
            const personaBlock = doc.getElementById('user_avatar_block');
            if (personaBlock) {
                if (personaBlock !== observedPersonaBlock) {
                    personaAvatarObserver?.disconnect();
                    personaAvatarObserver = new MutationObserver(() => scheduleDefaultAvatarsSync(true));
                    personaAvatarObserver.observe(personaBlock, { childList: true });
                    observedPersonaBlock = personaBlock;
                }
                personaBlock.querySelectorAll('.avatar-container').forEach((card) => {
                    const avatarEl = card.querySelector('.avatar');
                    if (!avatarEl) return;
                    const nameText = card.querySelector('.ch_name')?.textContent || '';
                    inspectAvatarEl(avatarEl, nameText, 'user', pendingReloadSrcs);
                });
            }

            const chat = doc.getElementById('chat');
            if (chat) {
                if (chat !== observedChatForAvatar) {
                    chatAvatarObserver?.disconnect();
                    chatAvatarObserver = new MutationObserver(() => scheduleDefaultAvatarsSync(false));
                    chatAvatarObserver.observe(chat, { childList: true });
                    observedChatForAvatar = chat;
                }
                chat.querySelectorAll('.mes:not(.smallSysMes)').forEach((mes) => {
                    const avatarEl = mes.querySelector('.mesAvatarWrapper > .avatar');
                    if (!avatarEl) return;
                    const isUser = mes.getAttribute('is_user') === 'true';
                    const nameText = mes.querySelector('.name_text')?.textContent || mes.getAttribute('ch_name') || '';
                    inspectAvatarEl(avatarEl, nameText, isUser ? 'user' : 'ai', pendingReloadSrcs);
                });
            }
        };

        const scheduleDefaultAvatarsSync = (invalidate = false) => {
            if (!active) return;
            if (invalidate) avatarSyncInvalidate = true;
            if (avatarSyncRaf) return;
            avatarSyncRaf = window.requestAnimationFrame(syncDefaultAvatars);
        };
        scheduleDefaultAvatarsSyncRef = scheduleDefaultAvatarsSync;

        syncDefaultAvatars();
        onCleanup(() => {
            scheduleDefaultAvatarsSyncRef = null;
            if (avatarSyncRaf) {
                window.cancelAnimationFrame(avatarSyncRaf);
                avatarSyncRaf = 0;
            }
            chatAvatarObserver?.disconnect();
            chatAvatarObserver = null;
            observedChatForAvatar = null;
            personaAvatarObserver?.disconnect();
            personaAvatarObserver = null;
            observedPersonaBlock = null;
            defaultAvatarCache.clear();
            fpCanvas = null;
            fpCtx = null;
            doc.querySelectorAll('.avatar[data-virgo-monogram]').forEach((el) => clearAvatarMonogram(el));
        });

        // 7. 监听系统深浅色切换
        const onSystemSchemeChange = () => {
            if (SCHEMES[schemeIndex].mode === 'system') syncThemeColorMeta();
        };
        systemLightMedia.addEventListener('change', onSystemSchemeChange);
        onCleanup(() => systemLightMedia.removeEventListener('change', onSystemSchemeChange));

        // 8. 保护角色卡自绘透明 iframe（CSS 默认 color-scheme: normal 防首帧白闪与 sandbox 失效，仅对显式声明深浅色的同源 iframe 放行）
        const iframeSelector = '#chat .mes iframe';
        const markIframe = (iframe) => {
            try {
                const childDoc = iframe.contentDocument;
                if (!childDoc?.documentElement) {
                    iframe.removeAttribute('data-virgo-scheme-declared');
                    return;
                }
                const meta = childDoc.querySelector('meta[name="color-scheme" i]')?.content || '';
                const computedScheme =
                    childDoc.defaultView?.getComputedStyle(childDoc.documentElement)?.colorScheme || 'normal';
                const hasDeclared =
                    /(?:^|\s)(?:light|dark)(?:\s|$)/i.test(meta) ||
                    (computedScheme !== 'normal' && computedScheme !== '');
                iframe.toggleAttribute('data-virgo-scheme-declared', hasDeclared);
            } catch {
                iframe.removeAttribute('data-virgo-scheme-declared');
            }
        };
        const onIframeLoad = (e) => {
            if (e.target instanceof Element && e.target.tagName === 'IFRAME' && e.target.matches(iframeSelector)) {
                markIframe(e.target);
            }
        };
        doc.addEventListener('load', onIframeLoad, true);
        doc.querySelectorAll(iframeSelector).forEach(markIframe);
        onCleanup(() => {
            doc.removeEventListener('load', onIframeLoad, true);
            doc.querySelectorAll('iframe[data-virgo-scheme-declared]').forEach((el) =>
                el.removeAttribute('data-virgo-scheme-declared')
            );
        });

        // 8.5 “其他开场”弹窗触控滚动与拖拽隔离修复（零流式开销：仅监听 document.body 直接子节点的弹窗挂载/卸载）
        const enhancedGreetingLists = new Map();

        const isLiveGreetingList = (el) =>
            el instanceof HTMLElement &&
            el.classList.contains('alternate_greetings_list') &&
            Boolean(el.closest('.popup')) &&
            !el.closest('.template_element, #alternate_greetings_template');

        const ensureGreetingHandle = (item) => {
            if (!(item instanceof HTMLElement) || !item.classList.contains('alternate_greeting')) return;
            const actions = item.querySelector('.alternate_greeting_actions');
            if (!actions || actions.querySelector(':scope > .virgo-greeting-handle')) return;
            const handle = doc.createElement('span');
            handle.className = 'virgo-greeting-handle interactable';
            handle.setAttribute('role', 'button');
            handle.tabIndex = 0;
            handle.title = '按住此处拖拽排序';
            handle.setAttribute('aria-label', '按住此处拖拽排序');
            const gripIcon = doc.createElement('i');
            gripIcon.className = 'fa-solid fa-grip-vertical';
            gripIcon.setAttribute('aria-hidden', 'true');
            const gripLabel = doc.createElement('span');
            gripLabel.className = 'virgo-greeting-handle-label';
            gripLabel.textContent = '排序';
            handle.append(gripIcon, gripLabel);
            actions.prepend(handle);
        };

        const teardownGreetingList = (list) => {
            const state = enhancedGreetingLists.get(list);
            if (!state) return;
            enhancedGreetingLists.delete(list);
            if (state.retryRaf) {
                window.cancelAnimationFrame(state.retryRaf);
                state.retryRaf = 0;
            }
            state.listObserver?.disconnect();
            list.removeEventListener('touchstart', state.onTouchStart);
            list.removeEventListener('touchmove', state.onTouchMove);
            list.removeEventListener('touchend', state.onTouchEnd);
            list.removeEventListener('touchcancel', state.onTouchEnd);
            list.removeEventListener('click', state.onClickCapture, true);
            list.removeEventListener('toggle', state.syncToggleAllBtn, true);
            state.toggleAllBtn?.remove();
            if (state.popup) state.popup.classList.remove('virgo-alt-greetings-popup');
            if (list.isConnected) {
                list.querySelectorAll('.virgo-greeting-handle').forEach((el) => el.remove());
                if (state.handleApplied) {
                    try {
                        const $ = window.jQuery;
                        if (typeof $ === 'function') {
                            const $list = $(list);
                            if ($list.data('ui-sortable') || $list.data('uiSortable') || $list.hasClass('ui-sortable')) {
                                $list.sortable('option', 'handle', state.origHandle ?? false);
                            }
                        }
                    } catch {}
                }
            }
        };

        const enhanceGreetingList = (list) => {
            if (!active || !isLiveGreetingList(list) || enhancedGreetingLists.has(list)) return;
            const popup = list.closest('.popup');
            if (!popup) return;
            popup.classList.add('virgo-alt-greetings-popup');

            const container = list.closest('.alternate_grettings');
            const titleRow = container?.querySelector(':scope > .title_restorable') || null;
            const addBtn = titleRow?.querySelector('.add_alternate_greeting') || null;

            let toggleAllBtn = null;
            if (titleRow && !titleRow.querySelector('.virgo-greetings-toggle-all')) {
                toggleAllBtn = doc.createElement('button');
                toggleAllBtn.type = 'button';
                toggleAllBtn.className = 'menu_button menu_button_icon virgo-greetings-toggle-all';
                toggleAllBtn.hidden = true;
                const toggleIcon = doc.createElement('i');
                toggleIcon.className = 'fa-solid fa-angles-up';
                toggleIcon.setAttribute('aria-hidden', 'true');
                const toggleLabel = doc.createElement('span');
                toggleLabel.textContent = '全部折叠';
                toggleAllBtn.append(toggleIcon, toggleLabel);
                if (addBtn) titleRow.insertBefore(toggleAllBtn, addBtn);
                else titleRow.appendChild(toggleAllBtn);
            }

            const syncToggleAllBtn = () => {
                if (!toggleAllBtn) return;
                const detailsList = list.querySelectorAll('.alternate_greeting > details');
                toggleAllBtn.hidden = detailsList.length < 2;
                if (detailsList.length < 2) return;
                const anyOpen = Array.from(detailsList).some((d) => d.open);
                const icon = toggleAllBtn.querySelector('i');
                const label = toggleAllBtn.querySelector('span');
                if (icon) icon.className = anyOpen ? 'fa-solid fa-angles-up' : 'fa-solid fa-angles-down';
                if (label) label.textContent = anyOpen ? '全部折叠' : '全部展开';
                toggleAllBtn.title = anyOpen ? '折叠全部开场白以便浏览或拖拽排序' : '展开全部开场白';
                toggleAllBtn.setAttribute('aria-label', toggleAllBtn.title);
            };

            if (toggleAllBtn) {
                toggleAllBtn.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const detailsList = list.querySelectorAll('.alternate_greeting > details');
                    const anyOpen = Array.from(detailsList).some((d) => d.open);
                    detailsList.forEach((d) => {
                        d.open = !anyOpen;
                    });
                    syncToggleAllBtn();
                });
            }

            // 垂直滑动防误触守卫（双保险：在限制 sortable handle 基础上，再拦截滑动刚结束时浏览器偶发派发给 <summary> 的残留 click）
            let touchTracking = false;
            let touchStartX = 0;
            let touchStartY = 0;
            let touchMoved = false;
            let suppressSummaryClickUntil = 0;

            const onTouchStart = (e) => {
                if (!e.touches || e.touches.length !== 1) {
                    touchTracking = false;
                    return;
                }
                const target = e.target;
                if (target instanceof Element && target.closest('.virgo-greeting-handle')) {
                    touchTracking = false;
                    return;
                }
                touchTracking = true;
                touchMoved = false;
                touchStartX = e.touches[0].clientX;
                touchStartY = e.touches[0].clientY;
            };

            const onTouchMove = (e) => {
                if (!touchTracking || touchMoved || !e.touches || e.touches.length !== 1) return;
                const dx = Math.abs(e.touches[0].clientX - touchStartX);
                const dy = Math.abs(e.touches[0].clientY - touchStartY);
                if (dy > 8 || dx > 8) {
                    touchMoved = true;
                }
            };

            const onTouchEnd = () => {
                if (touchTracking && touchMoved) {
                    suppressSummaryClickUntil = performance.now() + 450;
                }
                touchTracking = false;
                touchMoved = false;
            };

            const onClickCapture = (e) => {
                if (suppressSummaryClickUntil <= 0) return;
                if (performance.now() < suppressSummaryClickUntil) {
                    const target = e.target;
                    if (target instanceof Element && target.closest('summary')) {
                        e.preventDefault();
                        e.stopPropagation();
                        suppressSummaryClickUntil = 0;
                    }
                } else {
                    suppressSummaryClickUntil = 0;
                }
            };

            list.addEventListener('touchstart', onTouchStart, { passive: true });
            list.addEventListener('touchmove', onTouchMove, { passive: true });
            list.addEventListener('touchend', onTouchEnd, { passive: true });
            list.addEventListener('touchcancel', onTouchEnd, { passive: true });
            list.addEventListener('click', onClickCapture, true);
            list.addEventListener('toggle', syncToggleAllBtn, true);

            const state = {
                popup,
                toggleAllBtn,
                syncToggleAllBtn,
                onTouchStart,
                onTouchMove,
                onTouchEnd,
                onClickCapture,
                listObserver: null,
                handleApplied: false,
                origHandle: false,
                retryRaf: 0
            };
            enhancedGreetingLists.set(list, state);

            const applySortableHandle = (retriesLeft = 2) => {
                if (!active || !list.isConnected || !enhancedGreetingLists.has(list)) return;
                try {
                    const $ = window.jQuery;
                    if (typeof $ === 'function') {
                        const $list = $(list);
                        if ($list.data('ui-sortable') || $list.data('uiSortable') || $list.hasClass('ui-sortable')) {
                            if (!state.handleApplied) {
                                state.origHandle = $list.sortable('option', 'handle');
                            }
                            $list.sortable('option', 'handle', '.virgo-greeting-handle');
                            state.handleApplied = true;
                            return;
                        }
                    }
                } catch {}
                if (retriesLeft > 0) {
                    state.retryRaf = window.requestAnimationFrame(() => {
                        state.retryRaf = 0;
                        applySortableHandle(retriesLeft - 1);
                    });
                }
            };

            const syncItems = () => {
                for (const child of list.children) {
                    ensureGreetingHandle(child);
                }
                syncToggleAllBtn();
            };

            syncItems();
            applySortableHandle(2);

            const listObserver = new MutationObserver(() => {
                if (!active) return;
                syncItems();
                if (!state.handleApplied) applySortableHandle(0);
            });
            listObserver.observe(list, { childList: true });
            state.listObserver = listObserver;
        };

        const scanGreetingPopupsInNode = (node) => {
            if (!(node instanceof Element)) return;
            if (isLiveGreetingList(node)) {
                enhanceGreetingList(node);
                return;
            }
            if (!node.classList.contains('popup') && node.tagName !== 'DIALOG') return;
            node.querySelectorAll('.alternate_greetings_list').forEach(enhanceGreetingList);
        };

        doc.querySelectorAll('.popup .alternate_greetings_list').forEach(enhanceGreetingList);

        const popupBodyObserver = new MutationObserver((mutations) => {
            if (!active) return;
            for (const m of mutations) {
                for (const added of m.addedNodes) {
                    scanGreetingPopupsInNode(added);
                }
                if (m.removedNodes.length > 0 && enhancedGreetingLists.size > 0) {
                    for (const list of Array.from(enhancedGreetingLists.keys())) {
                        if (!list.isConnected) teardownGreetingList(list);
                    }
                }
            }
        });
        popupBodyObserver.observe(doc.body, { childList: true });
        onCleanup(() => {
            popupBodyObserver.disconnect();
            for (const list of Array.from(enhancedGreetingLists.keys())) {
                teardownGreetingList(list);
            }
        });

        // 8.5 手机端背景图库独立缩放（1~3 列，默认 2 列，不覆写桌面 5 列云端设置）+ 菜单点空白/`Esc` 收起
        const BG_MOB_MIN_COLS = 1;
        const BG_MOB_MAX_COLS = 3;
        const clampBgMobCols = (v) => {
            const n = parseInt(v, 10);
            if (!Number.isFinite(n)) return 2;
            return Math.max(BG_MOB_MIN_COLS, Math.min(BG_MOB_MAX_COLS, n));
        };
        let bgMobCols = clampBgMobCols(readPref(BG_MOB_COLS_STORAGE_KEY, '2'));
        let bgMenuCloseTimer = 0;

        const syncMobileBgZoom = () => {
            const zoomInBtn = doc.getElementById('bg_thumb_zoom_in');
            const zoomOutBtn = doc.getElementById('bg_thumb_zoom_out');
            if (!narrowScreenMedia.matches) {
                setRootVarIfChanged('--virgo-bg-mob-cols', null);
                setRootVarIfChanged('--virgo-bg-mob-ratio', null);
                setRootVarIfChanged('--virgo-bg-mob-folder-cols', null);
                const hostCols = parseInt(root.style.getPropertyValue('--bg-thumb-columns'), 10);
                if (Number.isFinite(hostCols)) {
                    if (zoomInBtn) zoomInBtn.disabled = hostCols <= 2;
                    if (zoomOutBtn) zoomOutBtn.disabled = hostCols >= 8;
                }
                return;
            }
            const ratio = bgMobCols === 1 ? '16 / 10' : (bgMobCols === 3 ? '6 / 5' : '4 / 3');
            const folderCols = bgMobCols === 1 ? '2' : '3';
            setRootVarIfChanged('--virgo-bg-mob-cols', String(bgMobCols));
            setRootVarIfChanged('--virgo-bg-mob-ratio', ratio);
            setRootVarIfChanged('--virgo-bg-mob-folder-cols', folderCols);
            if (zoomInBtn) zoomInBtn.disabled = bgMobCols <= BG_MOB_MIN_COLS;
            if (zoomOutBtn) zoomOutBtn.disabled = bgMobCols >= BG_MOB_MAX_COLS;
        };
        syncMobileBgZoomRef = syncMobileBgZoom;

        const closeOpenBgMobileMenus = () => {
            if (bgMenuCloseTimer) {
                window.clearTimeout(bgMenuCloseTimer);
                bgMenuCloseTimer = 0;
            }
            const bgDrawer = doc.getElementById('Backgrounds');
            if (!bgDrawer) return;
            bgDrawer.querySelectorAll('.bg_example.mobile-menu-open, .bg_folder_tile.mobile-menu-open')
                .forEach((el) => el.classList.remove('mobile-menu-open'));
        };
        closeOpenBgMobileMenusRef = closeOpenBgMobileMenus;

        const onBgZoomClickCapture = (e) => {
            if (!active || !narrowScreenMedia.matches) return;
            const target = e.target;
            if (!(target instanceof Element)) return;
            const zoomBtn = target.closest('#bg_thumb_zoom_in, #bg_thumb_zoom_out');
            if (zoomBtn) {
                e.preventDefault();
                e.stopImmediatePropagation();
                e.stopPropagation();
                const delta = zoomBtn.id === 'bg_thumb_zoom_in' ? -1 : 1;
                const next = clampBgMobCols(bgMobCols + delta);
                if (next !== bgMobCols) {
                    bgMobCols = next;
                    writePref(BG_MOB_COLS_STORAGE_KEY, bgMobCols);
                }
                syncMobileBgZoom();
                return;
            }
            const bgDrawer = target.closest('#Backgrounds');
            if (!bgDrawer) return;
            if (target.closest('.mobile-only-menu-toggle')) return;
            if (target.closest('.jg-menu')) {
                if (target.closest('.jg-button')) {
                    if (bgMenuCloseTimer) window.clearTimeout(bgMenuCloseTimer);
                    bgMenuCloseTimer = window.setTimeout(() => {
                        bgMenuCloseTimer = 0;
                        closeOpenBgMobileMenus();
                    }, 0);
                }
                return;
            }
            const openMenuTile = bgDrawer.querySelector('.bg_example.mobile-menu-open, .bg_folder_tile.mobile-menu-open');
            if (!openMenuTile) return;
            if (openMenuTile.contains(target)) {
                // 点击已展开菜单卡片自身预览图（胶囊外）时仅收起菜单，防误切换壁纸或误进文件夹
                e.preventDefault();
                e.stopImmediatePropagation();
                e.stopPropagation();
            }
            closeOpenBgMobileMenus();
        };

        const onBgEscKey = (e) => {
            if (e.key === 'Escape') closeOpenBgMobileMenus();
        };

        doc.addEventListener('click', onBgZoomClickCapture, true);
        doc.addEventListener('keydown', onBgEscKey);
        const onNarrowBgChange = () => syncMobileBgZoom();
        narrowScreenMedia.addEventListener?.('change', onNarrowBgChange);
        syncMobileBgZoom();
        onCleanup(() => {
            syncMobileBgZoomRef = null;
            closeOpenBgMobileMenusRef = null;
            if (bgMenuCloseTimer) {
                window.clearTimeout(bgMenuCloseTimer);
                bgMenuCloseTimer = 0;
            }
            doc.removeEventListener('click', onBgZoomClickCapture, true);
            doc.removeEventListener('keydown', onBgEscKey);
            narrowScreenMedia.removeEventListener?.('change', onNarrowBgChange);
            setRootVarIfChanged('--virgo-bg-mob-cols', null);
            setRootVarIfChanged('--virgo-bg-mob-ratio', null);
            setRootVarIfChanged('--virgo-bg-mob-folder-cols', null);
            const zoomInBtn = doc.getElementById('bg_thumb_zoom_in');
            const zoomOutBtn = doc.getElementById('bg_thumb_zoom_out');
            const hostCols = parseInt(root.style.getPropertyValue('--bg-thumb-columns'), 10);
            if (Number.isFinite(hostCols)) {
                if (zoomInBtn) zoomInBtn.disabled = hostCols <= 2;
                if (zoomOutBtn) zoomOutBtn.disabled = hostCols >= 8;
            }
            closeOpenBgMobileMenus();
        });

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
            syncTimestamps: scheduleTimestampSync,
            syncDefaultAvatars: scheduleDefaultAvatarsSync,
            getState: () => ({
                scheme: SCHEMES[schemeIndex].mode,
                pinned,
                barOpen,
                dockWidth: currentDockWidth
            }),
            refresh: () => {
                syncThemeColorMeta();
                mountToTopBar();
                scheduleDockWidth();
                tagGhostIconButtons();
                syncDrawerLock();
                setupHotswapEnhance();
                syncMobileBgZoom();
                scheduleTimestampSync();
                scheduleDefaultAvatarsSync(true);
            }
        };
    } catch (err) {
        destroy();
        throw err;
    }
}
