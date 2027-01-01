/*
 * Virgo UI — 抽屉与弹窗交互增强模块
 * 职责：
 * 1. 零 `:has()` 识别各抽屉工具栏纯图标按钮并轻量化为幽灵图标（`.virgo-ghost-icon-btn`）。
 * 2. 右侧角色管理栏收藏热切换（`#HotSwapWrapper .hotswap`）：PC 滚轮横向滚动 + 超出一排自动显示展开/收起钮。
 * 3. 「其他开场」弹窗触控滚动与拖拽隔离：仅监听 document.body 直接子节点的弹窗挂载/卸载，注入专属拖拽手柄并绑定 jQuery UI sortable handle。
 * 4. 手机端背景图库独立 1–3 列缩放（独立存 localStorage，不覆写桌面 5 列设置）与菜单点空白/`Esc` 收起。
 * 5. 手机/纯触屏原生提示词列表移除键（🔗/）2.5s 二次点击防误触确认（零 DOM 注入，严格隔离柏宝箱 Vue 列表）。
 */

const BG_MOB_COLS_STORAGE_KEY = 'virgo-bg-mob-cols';
const BG_MOB_MIN_COLS = 1;
const BG_MOB_MAX_COLS = 3;
const DETACH_ARM_TIMEOUT_MS = 2500;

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

function clampBgMobCols(v) {
    const n = parseInt(v, 10);
    if (!Number.isFinite(n)) return 2;
    return Math.max(BG_MOB_MIN_COLS, Math.min(BG_MOB_MAX_COLS, n));
}

function isDangerIconButton(btn) {
    return (
        btn.classList.contains('red_button') ||
        btn.classList.contains('redWarningBG') ||
        btn.classList.contains('fa-trash') ||
        btn.classList.contains('fa-trash-can') ||
        Boolean(btn.querySelector('.fa-trash, .fa-trash-can'))
    );
}

function isLiveGreetingList(el) {
    return (
        el instanceof HTMLElement &&
        el.classList.contains('alternate_greetings_list') &&
        Boolean(el.closest('.popup')) &&
        !el.closest('.template_element, #alternate_greetings_template')
    );
}

export function createDrawersManager({ narrowScreenMedia } = {}) {
    const doc = document;
    const root = doc.documentElement;
    const narrowMedia = narrowScreenMedia || window.matchMedia('(max-width: 768px)');
    const coarseTouchMedia = window.matchMedia('(hover: none) and (pointer: coarse)');
    const cleanups = [];
    let active = true;

    const onCleanup = (fn) => cleanups.push(fn);

    const setRootVarIfChanged = (name, val) => {
        if (val === null || val === undefined) {
            if (root.style.getPropertyValue(name)) root.style.removeProperty(name);
        } else if (root.style.getPropertyValue(name) !== val) {
            root.style.setProperty(name, val);
        }
    };

    const destroy = () => {
        if (!active) return;
        active = false;
        for (let i = cleanups.length - 1; i >= 0; i--) {
            try {
                cleanups[i]();
            } catch (err) {
                console.error('[Virgo UI] 清理抽屉模块资源失败:', err);
            }
        }
        cleanups.length = 0;
    };

    try {
        // 1. 零 :has() 识别各抽屉工具栏纯图标按钮并轻量化为幽灵图标（卸载时无痕清除）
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

        // 2. 右侧角色管理栏收藏热切换（#HotSwapWrapper .hotswap）：PC 滚轮横向滚动 + 超出一排自动显示展开/收起钮
        let hotswapCleanup = null;
        let scheduleHotswapSyncRef = null;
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

        // 3. “其他开场”弹窗触控滚动与拖拽隔离修复（零流式开销：仅监听 document.body 直接子节点的弹窗挂载/卸载）
        const enhancedGreetingLists = new Map();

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
            list.removeEventListener('touchcancel', state.onTouchCancel);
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
                    suppressSummaryClickUntil = performance.now() + 280;
                }
                touchTracking = false;
                touchMoved = false;
            };

            const onTouchCancel = () => {
                touchTracking = false;
                touchMoved = false;
            };

            const onClickCapture = (e) => {
                if (suppressSummaryClickUntil <= 0) return;
                if (performance.now() < suppressSummaryClickUntil) {
                    const target = e.target;
                    if (
                        target instanceof Element &&
                        target.closest('summary') &&
                        !target.closest('.alternate_greeting_actions, button, a, input, textarea')
                    ) {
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
            list.addEventListener('touchcancel', onTouchCancel, { passive: true });
            list.addEventListener('click', onClickCapture, true);
            list.addEventListener('toggle', syncToggleAllBtn, true);

            const state = {
                popup,
                toggleAllBtn,
                syncToggleAllBtn,
                onTouchStart,
                onTouchMove,
                onTouchEnd,
                onTouchCancel,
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
        if (doc.body) {
            popupBodyObserver.observe(doc.body, { childList: true });
        }
        onCleanup(() => {
            popupBodyObserver.disconnect();
            for (const list of Array.from(enhancedGreetingLists.keys())) {
                teardownGreetingList(list);
            }
        });

        // 4. 手机端背景图库独立缩放（1~3 列，默认 2 列，不覆写桌面 5 列云端设置）+ 菜单点空白/`Esc` 收起
        let bgMobCols = clampBgMobCols(readPref(BG_MOB_COLS_STORAGE_KEY, '2'));
        let bgMenuCloseTimer = 0;

        const resetHostBgZoomButtons = () => {
            const zoomInBtn = doc.getElementById('bg_thumb_zoom_in');
            const zoomOutBtn = doc.getElementById('bg_thumb_zoom_out');
            const rawCols = root.style.getPropertyValue('--bg-thumb-columns') || window.getComputedStyle(root).getPropertyValue('--bg-thumb-columns');
            const hostCols = parseInt(rawCols, 10);
            if (zoomInBtn) zoomInBtn.disabled = Number.isFinite(hostCols) ? hostCols <= 2 : false;
            if (zoomOutBtn) zoomOutBtn.disabled = Number.isFinite(hostCols) ? hostCols >= 8 : false;
        };

        const syncMobileBgZoom = () => {
            const zoomInBtn = doc.getElementById('bg_thumb_zoom_in');
            const zoomOutBtn = doc.getElementById('bg_thumb_zoom_out');
            if (!narrowMedia.matches) {
                setRootVarIfChanged('--virgo-bg-mob-cols', null);
                setRootVarIfChanged('--virgo-bg-mob-ratio', null);
                setRootVarIfChanged('--virgo-bg-mob-folder-cols', null);
                resetHostBgZoomButtons();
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

        const onBgZoomClickCapture = (e) => {
            if (!active || !narrowMedia.matches) return;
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
        narrowMedia.addEventListener?.('change', onNarrowBgChange);
        syncMobileBgZoom();
        onCleanup(() => {
            if (bgMenuCloseTimer) {
                window.clearTimeout(bgMenuCloseTimer);
                bgMenuCloseTimer = 0;
            }
            doc.removeEventListener('click', onBgZoomClickCapture, true);
            doc.removeEventListener('keydown', onBgEscKey);
            narrowMedia.removeEventListener?.('change', onNarrowBgChange);
            setRootVarIfChanged('--virgo-bg-mob-cols', null);
            setRootVarIfChanged('--virgo-bg-mob-ratio', null);
            setRootVarIfChanged('--virgo-bg-mob-folder-cols', null);
            resetHostBgZoomButtons();
            closeOpenBgMobileMenus();
        });

        // 5. 手机/纯触屏原生提示词移除键（🔗/）防误触二次点击确认（零 DOM 注入，严格跳过柏宝箱 Vue 列表与桌面鼠标）
        let armedDetachEl = null;
        let armedDetachRow = null;
        let armedDetachTimer = 0;
        let armedDetachOrigTitle = null;
        let armedDetachToast = null;

        const dismissDetachToast = () => {
            const toast = armedDetachToast;
            armedDetachToast = null;
            if (!toast) return;
            try {
                if (
                    typeof toast.stop === 'function' &&
                    typeof toast.hide === 'function' &&
                    typeof window.toastr?.remove === 'function'
                ) {
                    // 规避 toastr v2.1.3 两个已知坑：必须先 hide() 才删节点，且若内含聚焦元素 remove() 会误端整个容器
                    if (doc.activeElement && toast[0]?.contains?.(doc.activeElement)) {
                        try {
                            doc.activeElement.blur?.();
                        } catch {}
                    }
                    toast.stop(true, true).hide();
                    window.toastr.remove(toast);
                } else {
                    toast.remove?.();
                }
            } catch {}
        };

        const clearArmedDetach = () => {
            if (armedDetachTimer) {
                window.clearTimeout(armedDetachTimer);
                armedDetachTimer = 0;
            }
            if (armedDetachEl) {
                armedDetachEl.classList.remove('virgo-detach-armed');
                armedDetachEl.removeAttribute('data-virgo-detach-armed');
                if (armedDetachOrigTitle === null) armedDetachEl.removeAttribute('title');
                else armedDetachEl.setAttribute('title', armedDetachOrigTitle);
                armedDetachEl = null;
                armedDetachOrigTitle = null;
            }
            if (armedDetachRow) {
                armedDetachRow.classList.remove('virgo-detach-row-armed');
                armedDetachRow = null;
            }
            dismissDetachToast();
        };

        const isNativeDetachBtn = (target) => {
            const targetEl = target instanceof Element ? target : target?.parentElement;
            if (!(targetEl instanceof Element)) return null;
            const btn = targetEl.closest('.prompt-manager-detach-action');
            if (!btn || btn.classList.contains('bai-bai-preset-prompt-action-button')) return null;
            const list = btn.closest('#completion_prompt_manager_list');
            if (!list || list.parentElement?.classList.contains('bai-bai-preset-vue-list-host')) return null;
            return btn;
        };

        const onDetachOutsidePointerDown = (e) => {
            if (!active || !armedDetachEl) return;
            const targetEl = e.target instanceof Element ? e.target : e.target?.parentElement;
            if (targetEl instanceof Element && armedDetachEl.contains(targetEl)) return;
            clearArmedDetach();
        };

        const onDetachClickCapture = (e) => {
            if (!active) return;
            const btn = isNativeDetachBtn(e.target);
            if (!btn) {
                if (armedDetachEl) clearArmedDetach();
                return;
            }
            if (!narrowMedia.matches && !coarseTouchMedia.matches) {
                clearArmedDetach();
                return;
            }
            if (armedDetachEl === btn) {
                // 2.5s 内二次点击：立即解除武装并放行原生移除事件
                clearArmedDetach();
                return;
            }
            // 首次点击：拦截原生无确认移除，高亮柔红确认胶囊并在 2.5s 后自动静默恢复
            e.preventDefault();
            e.stopImmediatePropagation();
            e.stopPropagation();
            clearArmedDetach();
            armedDetachEl = btn;
            armedDetachRow = btn.closest('li.completion_prompt_manager_prompt');
            armedDetachOrigTitle = btn.getAttribute('title');
            btn.classList.add('virgo-detach-armed');
            btn.setAttribute('data-virgo-detach-armed', '1');
            btn.setAttribute('title', '再点一次移出列表');
            armedDetachRow?.classList.add('virgo-detach-row-armed');
            armedDetachToast = window.toastr?.info('防误触：再点一次移出该预设条目', 'Virgo UI', {
                timeOut: 2200,
                extendedTimeOut: 200,
                progressBar: false,
                preventDuplicates: false,
                closeButton: false
            });
            armedDetachTimer = window.setTimeout(clearArmedDetach, DETACH_ARM_TIMEOUT_MS);
        };

        const onDetachEscKey = (e) => {
            if (e.key === 'Escape' && armedDetachEl) clearArmedDetach();
        };

        const onDetachMediaChange = () => {
            if (!narrowMedia.matches && !coarseTouchMedia.matches) clearArmedDetach();
        };

        doc.addEventListener('pointerdown', onDetachOutsidePointerDown, true);
        doc.addEventListener('click', onDetachClickCapture, true);
        doc.addEventListener('keydown', onDetachEscKey);
        narrowMedia.addEventListener?.('change', onDetachMediaChange);
        coarseTouchMedia.addEventListener?.('change', onDetachMediaChange);
        onCleanup(() => {
            doc.removeEventListener('pointerdown', onDetachOutsidePointerDown, true);
            doc.removeEventListener('click', onDetachClickCapture, true);
            doc.removeEventListener('keydown', onDetachEscKey);
            narrowMedia.removeEventListener?.('change', onDetachMediaChange);
            coarseTouchMedia.removeEventListener?.('change', onDetachMediaChange);
            clearArmedDetach();
        });

        return {
            destroy,
            tagGhostIconButtons,
            scheduleTagGhostButtons,
            setupHotswapEnhance,
            syncMobileBgZoom,
            closeOpenBgMobileMenus,
            refresh: () => {
                tagGhostIconButtons();
                setupHotswapEnhance();
                syncMobileBgZoom();
            }
        };
    } catch (err) {
        destroy();
        throw err;
    }
}
