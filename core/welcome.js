/*
 * Virgo UI — 方案 B：Apple TV 风格单排横向画廊主页模块
 * 职责：
 * 1. 仅监听 `#chat` 直接子节点变化（零流式吐字开销），自动同步 `html[data-virgo-welcome="1"]`。
 * 2. 注入克制的时段问候抬头与极淡设置入口（不移动原生节点，卸载零残留）。
 * 3. 超过 3 张最近对话卡片时，自动启用横向平滑画廊：左右毛玻璃圆形翻页箭头 + 鼠标滚轮横滑 + 极简页码微点；
 *    3 张及以内时自动居中且隐藏箭头与页码，保持一屏零滚动条。
 */

function getTimeGreeting() {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 11) return '早上好';
    if (hour >= 11 && hour < 14) return '中午好';
    if (hour >= 14 && hour < 18) return '下午好';
    if (hour >= 18 && hour < 23) return '晚上好';
    return '夜深了';
}

// 将 SillyTavern 默认 96×144 低清缩略图（/thumbnail?type=avatar&file=...）解析为高清原图 /characters/<file>
// 保留子路径与缓存时间戳参数，非缩略图（如 TauriTavern 原图/data URI/默认占位图）直接跳过
function resolveHiResAvatarUrl(rawSrc) {
    if (!rawSrc || typeof rawSrc !== 'string') return null;
    if (rawSrc.startsWith('data:') || rawSrc.startsWith('blob:')) return null;
    try {
        const parsed = new URL(rawSrc, window.location.href);
        if (!/(?:^|\/)thumbnail$/i.test(parsed.pathname)) return null;
        if (parsed.searchParams.get('type') !== 'avatar') return null;
        const file = parsed.searchParams.get('file');
        if (!file) return null;
        const segments = file.split('/').filter((s) => s && s !== '.' && s !== '..');
        if (segments.length === 0) return null;
        const encoded = segments.map((s) => encodeURIComponent(s)).join('/');
        const basePath = parsed.pathname.replace(/thumbnail$/i, '');
        const hiRes = new URL(`${basePath}characters/${encoded}`, parsed.origin);
        const ts = parsed.searchParams.get('t') || parsed.searchParams.get('v');
        if (ts) hiRes.searchParams.set('t', ts);
        return hiRes.href;
    } catch {
        return null;
    }
}

export function createWelcomeManager({ onBackdropChange } = {}) {
    const doc = document;
    const root = doc.documentElement;
    const cleanups = [];
    let active = true;

    const onCleanup = (fn) => cleanups.push(fn);

    let panelCleanups = [];
    let observedPanel = null;

    const cleanupPanelBindings = () => {
        for (let i = panelCleanups.length - 1; i >= 0; i--) {
            try {
                panelCleanups[i]();
            } catch {}
        }
        panelCleanups = [];
        observedPanel = null;
    };
    onCleanup(cleanupPanelBindings);

    const bindWelcomePanel = (panel) => {
        if (!active || !panel) return;
        cleanupPanelBindings();
        observedPanel = panel;

        const onPanelCleanup = (fn) => panelCleanups.push(fn);

        // 1. 极简 Apple 时段问候抬头
        let hero = panel.querySelector(':scope > .virgo-welcome-hero');
        if (!hero) {
            hero = doc.createElement('div');
            hero.className = 'virgo-welcome-hero';

            const titleWrap = doc.createElement('div');
            titleWrap.className = 'virgo-welcome-heading';

            const greeting = doc.createElement('h1');
            greeting.className = 'virgo-welcome-greeting';
            greeting.textContent = getTimeGreeting();

            const sub = doc.createElement('span');
            sub.className = 'virgo-welcome-sub';
            sub.textContent = '最近对话';

            titleWrap.append(greeting, sub);
            hero.appendChild(titleWrap);

            const actionsWrap = doc.createElement('div');
            actionsWrap.className = 'virgo-welcome-actions';

            const extDockBtn = doc.createElement('div');
            extDockBtn.className = 'virgo-welcome-ext-btn interactable';
            extDockBtn.setAttribute('role', 'button');
            extDockBtn.tabIndex = 0;
            extDockBtn.setAttribute('aria-expanded', 'false');
            extDockBtn.title = '展开扩展工具栏';
            extDockBtn.setAttribute('aria-label', '展开扩展工具栏');
            extDockBtn.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i>';

            const syncWelcomeDockBtn = (open) => {
                const tip = open ? '收起扩展工具栏' : '展开扩展工具栏';
                extDockBtn.setAttribute('aria-expanded', String(open));
                extDockBtn.title = tip;
                extDockBtn.setAttribute('aria-label', tip);
            };

            const setWelcomeDockOpen = (open) => {
                if (!active) return;
                if (open) {
                    root.setAttribute('data-virgo-welcome-dock', 'open');
                    doc.dispatchEvent(new CustomEvent('virgo:welcome-dock-open'));
                } else {
                    root.removeAttribute('data-virgo-welcome-dock');
                }
                syncWelcomeDockBtn(open);
            };

            const toggleWelcomeDock = () => {
                const isOpen = root.getAttribute('data-virgo-welcome-dock') === 'open';
                setWelcomeDockOpen(!isOpen);
            };

            extDockBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                toggleWelcomeDock();
            });
            extDockBtn.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    toggleWelcomeDock();
                }
            });

            const onWelcomeCanvasClick = (e) => {
                if (root.getAttribute('data-virgo-welcome-dock') !== 'open') return;
                const target = e.target;
                if (!(target instanceof Element)) return;
                if (target.closest('.virgo-welcome-ext-btn, #form_sheld, #options, #extensionsMenu, .popup, dialog, .drawer-content, .select2-container, .select2-dropdown')) {
                    return;
                }
                if (target.closest('#chat, #bg1, #bg_custom')) {
                    setWelcomeDockOpen(false);
                }
            };

            const onWelcomeEsc = (e) => {
                if (e.key !== 'Escape') return;
                if (root.getAttribute('data-virgo-welcome-dock') !== 'open') return;
                if (doc.querySelector('.popup:not([hidden]), dialog[open]')) return;
                setWelcomeDockOpen(false);
            };

            doc.addEventListener('click', onWelcomeCanvasClick, true);
            doc.addEventListener('keydown', onWelcomeEsc);
            onPanelCleanup(() => {
                doc.removeEventListener('click', onWelcomeCanvasClick, true);
                doc.removeEventListener('keydown', onWelcomeEsc);
                root.removeAttribute('data-virgo-welcome-dock');
            });

            actionsWrap.appendChild(extDockBtn);

            const nativeSettingsBtn = panel.querySelector('.recentChatsSettings');
            if (nativeSettingsBtn) {
                const gearProxy = doc.createElement('div');
                gearProxy.className = 'virgo-welcome-gear interactable';
                gearProxy.setAttribute('role', 'button');
                gearProxy.tabIndex = 0;
                gearProxy.title = nativeSettingsBtn.getAttribute('title') || '最近聊天设置';
                gearProxy.setAttribute('aria-label', gearProxy.title);
                gearProxy.innerHTML = '<i class="fa-solid fa-sliders" aria-hidden="true"></i>';
                gearProxy.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    nativeSettingsBtn.click();
                });
                gearProxy.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        nativeSettingsBtn.click();
                    }
                });
                actionsWrap.appendChild(gearProxy);
            }

            hero.appendChild(actionsWrap);
            panel.prepend(hero);
        }
        onPanelCleanup(() => hero?.remove());

        // 2. 横向画廊左右毛玻璃翻页箭头 + 底部极简状态微点
        const recentWrap = panel.querySelector('.welcomeRecent');
        if (!recentWrap) return;

        const makeArrowBtn = (dir, iconClass, label) => {
            const btn = doc.createElement('div');
            btn.className = `virgo-carousel-nav virgo-carousel-${dir} interactable`;
            btn.setAttribute('role', 'button');
            btn.tabIndex = 0;
            btn.title = label;
            btn.setAttribute('aria-label', label);
            btn.innerHTML = `<i class="fa-solid ${iconClass}" aria-hidden="true"></i>`;
            return btn;
        };

        const prevBtn = makeArrowBtn('prev', 'fa-chevron-left', '上一张');
        const nextBtn = makeArrowBtn('next', 'fa-chevron-right', '下一张');
        const dotsWrap = doc.createElement('div');
        dotsWrap.className = 'virgo-carousel-dots';
        dotsWrap.setAttribute('aria-hidden', 'true');

        recentWrap.append(prevBtn, nextBtn, dotsWrap);
        onPanelCleanup(() => {
            prevBtn.remove();
            nextBtn.remove();
            dotsWrap.remove();
        });

        const getList = () => recentWrap.querySelector('.recentChatList');
        const getCards = () => {
            const list = getList();
            return list ? Array.from(list.querySelectorAll(':scope > .recentChat')) : [];
        };

        // 1) 解除 TauriTavern 在横向容器/初始 .hidden 卡片上的 loading="lazy" 阻塞；
        // 2) 对 SillyTavern 低清 96×144 缩略图按视口近邻静默预加载并经 decode() 异步解码后再无闪切换至高清原图（404 时零损回退原缩略图）
        const upgradePosterImg = (img) => {
            if (!active || !(img instanceof HTMLImageElement)) return;
            if (img.getAttribute('loading') === 'lazy' || img.loading === 'lazy') {
                img.loading = 'eager';
                img.removeAttribute('loading');
            }
            if (img.decoding !== 'async') {
                img.decoding = 'async';
            }
            const rawSrc = img.getAttribute('src') || '';
            const hiResUrl = resolveHiResAvatarUrl(rawSrc);
            if (!hiResUrl) return;
            if (img.dataset.virgoHiRes === hiResUrl || img.dataset.virgoHiResFailed === hiResUrl) return;

            img.dataset.virgoOrigSrc = rawSrc;
            img.dataset.virgoHiRes = hiResUrl;

            const applyLoaded = () => {
                if (!active || !img.isConnected) return;
                if (img.dataset.virgoHiRes !== hiResUrl) return;
                img.src = hiResUrl;
            };

            const preloader = new Image();
            preloader.decoding = 'async';
            preloader.onload = () => {
                if (typeof preloader.decode === 'function') {
                    preloader.decode().then(applyLoaded, applyLoaded);
                } else {
                    applyLoaded();
                }
            };
            preloader.onerror = () => {
                if (img.dataset.virgoHiRes === hiResUrl) {
                    delete img.dataset.virgoHiRes;
                    img.dataset.virgoHiResFailed = hiResUrl;
                }
            };
            preloader.src = hiResUrl;
        };

        const upgradeCardPosters = (card) => {
            if (!card) return;
            const imgs = card.querySelectorAll('.avatar img');
            for (const img of imgs) upgradePosterImg(img);
        };

        let posterIo = null;
        const observedCards = new WeakSet();
        const ensurePosterImagesEager = () => {
            const cards = getCards();
            for (let i = 0; i < cards.length; i++) {
                const card = cards[i];
                // 首屏及下一页共 6 张直接升级；更远卡片交给横向近邻 IntersectionObserver 懒升级防冷启爆内存
                if (i < 6 || !posterIo) {
                    upgradeCardPosters(card);
                } else if (!observedCards.has(card)) {
                    observedCards.add(card);
                    posterIo.observe(card);
                }
            }
        };

        const listForIo = getList();
        if (listForIo && typeof IntersectionObserver !== 'undefined') {
            posterIo = new IntersectionObserver(
                (entries) => {
                    for (const entry of entries) {
                        if (!entry.isIntersecting) continue;
                        upgradeCardPosters(entry.target);
                        posterIo?.unobserve(entry.target);
                    }
                },
                { root: listForIo, rootMargin: '0px 360px' }
            );
            onPanelCleanup(() => {
                posterIo?.disconnect();
                posterIo = null;
            });
        }

        let hasOpenCardActions = false;
        const closeAllCardActions = () => {
            if (!hasOpenCardActions) return;
            hasOpenCardActions = false;
            for (const card of getCards()) {
                if (card.classList.contains('virgo-actions-open')) {
                    card.classList.remove('virgo-actions-open');
                    card.querySelector(':scope > .virgo-card-more-btn')?.setAttribute('aria-expanded', 'false');
                }
            }
        };

        const ensureCardActionToggles = () => {
            if (!active) return;
            for (const card of getCards()) {
                if (!card.querySelector('.chatActions')) continue;
                if (card.querySelector(':scope > .virgo-card-more-btn')) continue;
                const moreBtn = doc.createElement('div');
                moreBtn.className = 'virgo-card-more-btn interactable';
                moreBtn.setAttribute('role', 'button');
                moreBtn.tabIndex = 0;
                moreBtn.setAttribute('aria-label', '更多操作');
                moreBtn.setAttribute('aria-expanded', 'false');
                moreBtn.innerHTML = '<i class="fa-solid fa-ellipsis" aria-hidden="true"></i>';
                const toggleCardActions = (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const willOpen = !card.classList.contains('virgo-actions-open');
                    closeAllCardActions();
                    if (willOpen) {
                        card.classList.add('virgo-actions-open');
                        moreBtn.setAttribute('aria-expanded', 'true');
                        hasOpenCardActions = true;
                    }
                };
                moreBtn.addEventListener('click', toggleCardActions);
                moreBtn.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter' || e.key === ' ') toggleCardActions(e);
                });
                card.appendChild(moreBtn);
            }
        };

        const onCardActionOutsideClick = (e) => {
            if (!hasOpenCardActions) return;
            const openCard = recentWrap.querySelector('.recentChat.virgo-actions-open');
            if (!openCard) {
                hasOpenCardActions = false;
                return;
            }
            const target = e.target;
            if (!(target instanceof Element)) {
                closeAllCardActions();
                return;
            }
            if (target.closest('.virgo-card-more-btn')) return;
            if (target.closest('.chatActions')) {
                window.requestAnimationFrame(closeAllCardActions);
                return;
            }
            if (openCard.contains(target)) {
                e.preventDefault();
                e.stopPropagation();
            }
            closeAllCardActions();
        };

        const onCardActionEsc = (e) => {
            if (e.key === 'Escape') closeAllCardActions();
        };

        doc.addEventListener('click', onCardActionOutsideClick, true);
        doc.addEventListener('keydown', onCardActionEsc);
        onPanelCleanup(() => {
            doc.removeEventListener('click', onCardActionOutsideClick, true);
            doc.removeEventListener('keydown', onCardActionEsc);
            closeAllCardActions();
            recentWrap.querySelectorAll('.virgo-card-more-btn').forEach((el) => el.remove());
        });

        const getStepPx = () => {
            const cards = getCards();
            if (cards.length >= 2) {
                const delta = cards[1].offsetLeft - cards[0].offsetLeft;
                if (delta > 0) return delta;
            }
            if (cards.length === 1 && cards[0].offsetWidth > 0) {
                return cards[0].offsetWidth + 24;
            }
            return 292;
        };

        const narrowScreenMedia = window.matchMedia('(max-width: 768px)');
        let lastDotCount = -1;
        let syncRaf = 0;

        const syncCarouselUI = () => {
            syncRaf = 0;
            if (!active) return;
            const list = getList();
            if (!list) return;

            const cards = getCards();
            const isNarrow = narrowScreenMedia.matches;
            const maxScroll = Math.max(0, list.scrollWidth - list.clientWidth);
            const hasOverflow = isNarrow
                ? cards.length > 1 && maxScroll > 4
                : cards.length > 3 && maxScroll > 4;

            list.classList.toggle('virgo-carousel-centered', !hasOverflow);

            if (!hasOverflow) {
                prevBtn.classList.add('is-hidden');
                nextBtn.classList.add('is-hidden');
                dotsWrap.classList.add('is-hidden');
                return;
            }

            const left = list.scrollLeft;
            prevBtn.classList.toggle('is-hidden', left <= 4);
            nextBtn.classList.toggle('is-hidden', left >= maxScroll - 4);

            // 桌面：按停靠位置数计算微点（如 5 卡 3 视口 -> 3 点）；手机窄屏：每张卡对应 1 个微点随滑动实时高亮
            const step = getStepPx();
            const stopCount = isNarrow
                ? cards.length
                : Math.max(2, Math.round(maxScroll / step) + 1);
            const activeStop = isNarrow
                ? left >= maxScroll - 4
                    ? cards.length - 1
                    : Math.min(cards.length - 1, Math.max(0, Math.round(left / step)))
                : Math.min(stopCount - 1, Math.max(0, Math.round(left / step)));

            dotsWrap.classList.remove('is-hidden');
            if (stopCount !== lastDotCount) {
                lastDotCount = stopCount;
                dotsWrap.innerHTML = '';
                for (let i = 0; i < stopCount; i++) {
                    const dot = doc.createElement('span');
                    dot.className = 'virgo-carousel-dot';
                    dot.dataset.stop = String(i);
                    dotsWrap.appendChild(dot);
                }
            }
            const dots = dotsWrap.children;
            for (let i = 0; i < dots.length; i++) {
                dots[i].classList.toggle('is-active', i === activeStop);
            }
        };

        const scheduleSync = () => {
            if (syncRaf) return;
            syncRaf = window.requestAnimationFrame(syncCarouselUI);
        };
        onPanelCleanup(() => {
            if (syncRaf) window.cancelAnimationFrame(syncRaf);
        });

        let targetScrollLeft = null;
        let targetResetTimer = 0;

        const scrollToTarget = (nextLeft) => {
            const list = getList();
            if (!list) return;
            const maxScroll = Math.max(0, list.scrollWidth - list.clientWidth);
            targetScrollLeft = Math.max(0, Math.min(maxScroll, nextLeft));
            list.scrollTo({ left: targetScrollLeft, behavior: 'smooth' });
            if (targetResetTimer) window.clearTimeout(targetResetTimer);
            targetResetTimer = window.setTimeout(() => {
                targetScrollLeft = null;
                targetResetTimer = 0;
            }, 360);
        };

        const scrollByStep = (direction) => {
            const list = getList();
            if (!list) return;
            const step = getStepPx();
            const base = targetScrollLeft === null ? list.scrollLeft : targetScrollLeft;
            const currentStop = Math.round(base / step);
            scrollToTarget((currentStop + direction) * step);
        };

        const onPrevClick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            scrollByStep(-1);
        };
        const onNextClick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            scrollByStep(1);
        };

        prevBtn.addEventListener('click', onPrevClick);
        nextBtn.addEventListener('click', onNextClick);
        prevBtn.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') onPrevClick(e);
        });
        nextBtn.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') onNextClick(e);
        });

        dotsWrap.addEventListener('click', (e) => {
            const dot = e.target instanceof Element ? e.target.closest('.virgo-carousel-dot') : null;
            if (!dot) return;
            e.stopPropagation();
            const stop = Number(dot.dataset.stop || 0);
            scrollToTarget(stop * getStepPx());
        });

        // 鼠标滚轮直接转化为丝滑横向翻页（原生横向触控板直通浏览器惯性；纵向微步暂解 scroll-snap 防回弹卡死，离散滚轮步进平滑）
        let wheelSnapTimer = 0;
        const onWheel = (e) => {
            const list = getList();
            if (!list) return;
            const maxScroll = list.scrollWidth - list.clientWidth;
            if (maxScroll <= 4) return;

            // 原生横向双指滑动直接交给浏览器合成器与 scroll-snap 处理，零卡顿
            if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
            const delta = e.deltaY;
            if (!delta) return;

            e.preventDefault();
            const isFineTrackpad = e.deltaMode === 0 && Math.abs(delta) < 50;
            if (isFineTrackpad) {
                targetScrollLeft = null;
                if (targetResetTimer) {
                    window.clearTimeout(targetResetTimer);
                    targetResetTimer = 0;
                }
                list.style.scrollSnapType = 'none';
                list.scrollLeft = Math.max(0, Math.min(maxScroll, list.scrollLeft + delta));
                if (wheelSnapTimer) window.clearTimeout(wheelSnapTimer);
                wheelSnapTimer = window.setTimeout(() => {
                    wheelSnapTimer = 0;
                    const cur = getList();
                    if (cur) cur.style.scrollSnapType = '';
                }, 140);
                return;
            }
            if (wheelSnapTimer) {
                window.clearTimeout(wheelSnapTimer);
                wheelSnapTimer = 0;
                list.style.scrollSnapType = '';
            }
            const step = getStepPx();
            const base = targetScrollLeft === null ? list.scrollLeft : targetScrollLeft;
            scrollToTarget(base + Math.sign(delta) * step);
        };

        recentWrap.addEventListener('wheel', onWheel, { passive: false });
        onPanelCleanup(() => {
            recentWrap.removeEventListener('wheel', onWheel);
            if (targetResetTimer) window.clearTimeout(targetResetTimer);
            if (wheelSnapTimer) {
                window.clearTimeout(wheelSnapTimer);
                wheelSnapTimer = 0;
            }
            const cur = getList();
            if (cur) cur.style.scrollSnapType = '';
        });

        // 监听列表滚动、卡片异步加载与窗口缩放
        const listEl = getList();
        if (listEl) {
            const onListScroll = () => {
                closeAllCardActions();
                scheduleSync();
            };
            listEl.addEventListener('scroll', onListScroll, { passive: true });
            onPanelCleanup(() => listEl.removeEventListener('scroll', onListScroll));

            const ro = new ResizeObserver(scheduleSync);
            ro.observe(listEl);
            onPanelCleanup(() => ro.disconnect());
        }

        const mo = new MutationObserver((mutations) => {
            for (const m of mutations) {
                if (m.type === 'attributes') {
                    const target = m.target;
                    if (
                        target instanceof HTMLImageElement &&
                        target.closest('.recentChat .avatar') &&
                        target.src !== target.dataset.virgoHiRes
                    ) {
                        upgradePosterImg(target);
                    }
                    continue;
                }
                for (const node of [...m.addedNodes, ...m.removedNodes]) {
                    if (
                        node instanceof Element &&
                        (node.classList.contains('virgo-carousel-dot') ||
                            node.classList.contains('virgo-carousel-nav') ||
                            node.classList.contains('virgo-carousel-dots') ||
                            node.classList.contains('virgo-card-more-btn'))
                    ) {
                        continue;
                    }
                    ensurePosterImagesEager();
                    ensureCardActionToggles();
                    scheduleSync();
                    return;
                }
            }
        });
        mo.observe(recentWrap, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
        onPanelCleanup(() => mo.disconnect());

        window.addEventListener('resize', scheduleSync, { passive: true });
        narrowScreenMedia.addEventListener('change', scheduleSync);
        onPanelCleanup(() => {
            window.removeEventListener('resize', scheduleSync);
            narrowScreenMedia.removeEventListener('change', scheduleSync);
        });

        ensurePosterImagesEager();
        ensureCardActionToggles();
        scheduleSync();
        let initSyncTimer = window.setTimeout(() => {
            initSyncTimer = 0;
            if (!active || !panel.isConnected) return;
            ensurePosterImagesEager();
            ensureCardActionToggles();
            scheduleSync();
        }, 120);
        onPanelCleanup(() => {
            if (initSyncTimer) {
                window.clearTimeout(initSyncTimer);
                initSyncTimer = 0;
            }
        });
    };

    let lastIsWelcome = null;
    const syncWelcomeState = () => {
        if (!active) return;
        const chat = doc.getElementById('chat');
        const panel = chat?.querySelector(':scope > .welcomePanel') || chat?.querySelector('.welcomePanel');
        const isWelcome = Boolean(panel);

        if (panel) {
            root.setAttribute('data-virgo-welcome', '1');
            if (observedPanel !== panel) {
                bindWelcomePanel(panel);
            }
        } else {
            root.removeAttribute('data-virgo-welcome');
            root.removeAttribute('data-virgo-welcome-dock');
            cleanupPanelBindings();
        }

        if (lastIsWelcome !== isWelcome) {
            lastIsWelcome = isWelcome;
            onBackdropChange?.();
        }
    };

    const bindChatObserver = () => {
        const chat = doc.getElementById('chat');
        if (!chat) return false;
        syncWelcomeState();
        const chatObserver = new MutationObserver(syncWelcomeState);
        chatObserver.observe(chat, { childList: true });
        onCleanup(() => chatObserver.disconnect());
        return true;
    };

    if (!bindChatObserver() && doc.body) {
        const bodyObs = new MutationObserver(() => {
            if (bindChatObserver()) bodyObs.disconnect();
        });
        bodyObs.observe(doc.body, { childList: true, subtree: true });
        onCleanup(() => bodyObs.disconnect());
    }

    const destroy = () => {
        if (!active) return;
        active = false;
        cleanupPanelBindings();
        for (let i = cleanups.length - 1; i >= 0; i--) {
            try {
                cleanups[i]();
            } catch {}
        }
        cleanups.length = 0;
        root.removeAttribute('data-virgo-welcome');
        root.removeAttribute('data-virgo-welcome-dock');
        doc.querySelectorAll('.recentChat .avatar img[data-virgo-orig-src]').forEach((img) => {
            const orig = img.dataset.virgoOrigSrc;
            if (orig) img.setAttribute('src', orig);
            delete img.dataset.virgoOrigSrc;
            delete img.dataset.virgoHiRes;
            delete img.dataset.virgoHiResFailed;
        });
        doc.querySelectorAll('.recentChat.virgo-actions-open').forEach((el) =>
            el.classList.remove('virgo-actions-open')
        );
        doc.querySelectorAll('.virgo-welcome-hero, .virgo-carousel-nav, .virgo-carousel-dots, .virgo-card-more-btn').forEach((el) =>
            el.remove()
        );
    };

    return {
        destroy,
        refresh: syncWelcomeState
    };
}
