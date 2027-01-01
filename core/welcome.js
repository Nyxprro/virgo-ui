/*
 * Virgo UI — 欢迎页多视图画廊、按角色合并多存档与按需搜索模块
 * 职责：
 * 1. 仅监听 `#chat` 直接子节点变化（零流式吐字开销），自动同步 `html[data-virgo-welcome="1"]`。
 * 2. 极简 Apple 抬头：常态仅保留 [魔法棒] + [视图] 两枚图标（卡片 ≥ 6 时浮出极淡 🔍 搜索钮）；
 *    轻点 [视图] 在 body 挂载毛玻璃浮泡，统一提供：排列方式（画廊 / 网格 / 列表 · 桌面/手机独立记忆）、
 *    按角色合并多存档开关（默认关闭）与原生「最近对话上限设置…」代理入口。
 * 3. 零 DOM 搬迁：按 data-avatar / data-group 自动归组，折叠子存档保留原生节点在 DOM 中不丢事件，
 *    左上角 N 档 胶囊与卡片 ⋯ 菜单兜底入口共用 body 级毛玻璃「角色存档清单」浮层；
 *    搜索实时穿透被折叠的子存档并仅基于当前可见卡片驱动翻页、微点/页码与高清立绘按需解码。
 */

const LAYOUT_DESKTOP_KEY = 'virgo-welcome-layout-desktop';
const LAYOUT_MOBILE_KEY = 'virgo-welcome-layout-mobile';
const GROUP_CHARS_KEY = 'virgo-welcome-group-chars';
const WELCOME_DOCK_PINNED_KEY = 'virgo-welcome-dock-pinned';

const VALID_LAYOUTS = new Set(['carousel', 'grid', 'list']);
const LAYOUT_OPTIONS = [
    { id: 'carousel', label: '画廊', icon: 'fa-images' },
    { id: 'grid', label: '网格', icon: 'fa-table-cells-large' },
    { id: 'list', label: '列表', icon: 'fa-list' }
];

const AUTO_TIMESTAMP_SUBTITLE_RE =
    /^(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}(?:[\sT@_-]*\d{1,2}\s*h\s*\d{1,2}\s*m(?:\s*\d{1,2}\s*s)?(?:\s*\d+\s*ms)?|[\sT@_-]+\d{1,2}:\d{2}(?::\d{2})?)?|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}(?:\s+\d{1,2}:\d{2})?)$/i;

const OWN_DOM_CLASSES = [
    'virgo-carousel-dot',
    'virgo-carousel-counter',
    'virgo-carousel-nav',
    'virgo-carousel-dots',
    'virgo-card-more-btn',
    'virgo-archive-badge',
    'virgo-card-archives-action',
    'virgo-list-chat-subtitle',
    'virgo-welcome-empty-search'
];

function getTimeGreeting() {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 11) return '早上好';
    if (hour >= 11 && hour < 14) return '中午好';
    if (hour >= 14 && hour < 18) return '下午好';
    if (hour >= 18 && hour < 23) return '晚上好';
    return '夜深了';
}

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

function normalizeLayout(val) {
    return VALID_LAYOUTS.has(val) ? val : 'carousel';
}

function isOwnInjectedNode(node) {
    if (!(node instanceof Element)) return false;
    for (const cls of OWN_DOM_CLASSES) {
        if (node.classList.contains(cls)) return true;
    }
    return false;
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

// 提取有意义的自定义存档副标：剥离与角色名重复的前缀、.jsonl 后缀，并过滤默认时间戳式文件名
function stripCharPrefixAndExt(charName, rawFile) {
    let text = String(rawFile || '').trim().replace(/\.jsonl$/i, '').trim();
    if (!text) return '';
    const cleanChar = String(charName || '').trim();
    if (cleanChar) {
        if (text.toLowerCase() === cleanChar.toLowerCase()) return '';
        if (text.toLowerCase().startsWith(cleanChar.toLowerCase())) {
            text = text.slice(cleanChar.length).replace(/^[\s\-–—_:：·/\\]+/, '').trim();
        }
    }
    return text;
}

function extractMeaningfulChatSubtitle(charName, rawFile) {
    const text = stripCharPrefixAndExt(charName, rawFile);
    if (!text) return '';
    if (AUTO_TIMESTAMP_SUBTITLE_RE.test(text)) return '';
    return text;
}

// 为角色存档清单格式化更可读的标题：优先自定义名；若为默认时间戳文件名则美化为简洁日期时间，避免重复角色名与 @19h10m00s 噪音
function formatArchiveDisplayTitle(meta, idx) {
    if (meta.subtitle) return meta.subtitle;
    const stripped = stripCharPrefixAndExt(meta.charName, meta.rawFile);
    if (stripped) {
        const tsMatch = stripped.match(/^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2})[\sT@_-]+(\d{1,2})\s*h\s*(\d{1,2})\s*m/i);
        if (tsMatch) {
            return `${tsMatch[1]} ${tsMatch[2].padStart(2, '0')}:${tsMatch[3].padStart(2, '0')}`;
        }
        return stripped;
    }
    return meta.dateLong || meta.dateShort || `存档 #${idx + 1}`;
}

function isBlankDataGif(src) {
    return typeof src === 'string' && /^data:image\/gif;base64,/i.test(src.trim());
}

function getEffectiveAvatarSrc(img) {
    if (!(img instanceof HTMLImageElement)) return '';
    const lazySrc = (img.dataset?.baiBaiToolkitLazyAvatarSrc || '').trim();
    if (lazySrc) return lazySrc;
    const curSrc = (img.currentSrc || '').trim();
    if (curSrc && !isBlankDataGif(curSrc)) return curSrc;
    const attrSrc = (img.getAttribute('src') || '').trim();
    if (attrSrc && !isBlankDataGif(attrSrc)) return attrSrc;
    return '';
}

function isCardPinned(card) {
    return Boolean(card?.querySelector('.recentChatPinned, .chatActions .pinChat.active'));
}

function readCardMeta(card) {
    const charName = (card.querySelector('.chatName .characterName')?.textContent || '').trim();
    const rawFileAttr = (card.getAttribute('data-file') || '').trim();
    let rawChatSpan = '';
    const chatNameEl = card.querySelector('.chatName');
    if (chatNameEl) {
        const spans = chatNameEl.querySelectorAll(':scope > span:not(.virgo-list-chat-subtitle)');
        if (spans.length > 0) {
            rawChatSpan = (spans[spans.length - 1].textContent || '').trim();
        }
    }
    const rawFile = rawFileAttr || rawChatSpan;
    const subtitle = extractMeaningfulChatSubtitle(charName, rawFile);
    const msgEl = card.querySelector('.chatMessage');
    const msgTitle = (msgEl?.getAttribute('title') || '').trim();
    const msgText = (msgEl?.textContent || '').trim();
    const message = msgText || msgTitle;
    const dateEl = card.querySelector('.chatDate');
    const dateShort = (dateEl?.textContent || '').trim();
    const dateLong = (dateEl?.getAttribute('title') || '').trim();
    const countText = (card.querySelector('.chatStats .counterBlock small')?.textContent || '').trim();
    const avatarImg = card.querySelector('.avatar img');
    const avatarSrc = getEffectiveAvatarSrc(avatarImg);
    const pinned = isCardPinned(card);
    const searchHaystack = `${charName}\n${rawFile}\n${rawChatSpan}\n${msgText}\n${msgTitle}`.toLowerCase();
    return {
        charName,
        rawFile,
        subtitle,
        message,
        dateShort,
        dateLong,
        countText,
        avatarSrc,
        pinned,
        searchHaystack
    };
}

function getCardGroupKey(card, fallbackIndex, meta = null) {
    const groupId = (card.getAttribute('data-group') || '').trim();
    if (groupId) return `group:${groupId}`;
    const avatar = (card.getAttribute('data-avatar') || '').trim();
    if (avatar) return `avatar:${avatar}`;
    const charName = meta ? meta.charName : (card.querySelector('.chatName .characterName')?.textContent || '').trim();
    if (charName) return `name:${charName}`;
    return `single:${fallbackIndex}`;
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

        const recentWrap = panel.querySelector('.welcomeRecent');
        if (!recentWrap) {
            const waitObs = new MutationObserver(() => {
                if (active && panel.isConnected && panel.querySelector('.welcomeRecent')) {
                    waitObs.disconnect();
                    bindWelcomePanel(panel);
                }
            });
            waitObs.observe(panel, { childList: true, subtree: true });
            panelCleanups.push(() => waitObs.disconnect());
            return;
        }
        observedPanel = panel;

        const onPanelCleanup = (fn) => panelCleanups.push(fn);
        const narrowScreenMedia = window.matchMedia('(max-width: 768px)');
        const reducedMotionMedia = window.matchMedia('(prefers-reduced-motion: reduce)');

        // 每卡元数据 WeakMap 缓存：搜索高频打字时零 DOM 扫描，由 MutationObserver 监听变动自动清空失效
        let cardMetaCache = new WeakMap();
        let mo = null;
        const invalidateCardMeta = (card = null) => {
            if (card) cardMetaCache.delete(card);
            else cardMetaCache = new WeakMap();
        };
        const getCardMeta = (card) => {
            if (!card) return readCardMeta(card);
            let meta = cardMetaCache.get(card);
            if (!meta) {
                meta = readCardMeta(card);
                cardMetaCache.set(card, meta);
            }
            return meta;
        };

        // 0. 视图与合并偏好（桌面与手机排列模式独立记忆；合并开关与常驻扩展栏均默认关闭）
        let desktopLayout = normalizeLayout(readPref(LAYOUT_DESKTOP_KEY, 'carousel'));
        let mobileLayout = normalizeLayout(readPref(LAYOUT_MOBILE_KEY, 'carousel'));
        let groupByChar = readPref(GROUP_CHARS_KEY, '0') === '1';
        let welcomeDockPinned = readPref(WELCOME_DOCK_PINNED_KEY, '0') === '1';
        let currentLayout = narrowScreenMedia.matches ? mobileLayout : desktopLayout;

        let searchOpen = false;
        let searchQuery = '';
        let viewPopoverOpen = false;
        let activeArchiveGroupKey = null;
        let currentGroupsMap = new Map();
        let targetScrollLeft = null;
        let targetResetTimer = 0;

        const getEffectiveLayout = () => (narrowScreenMedia.matches ? mobileLayout : desktopLayout);

        const getList = () => recentWrap.querySelector('.recentChatList');
        const resetCarouselScroll = () => {
            if (currentLayout !== 'carousel') return;
            const list = getList();
            if (!list) return;
            targetScrollLeft = null;
            if (targetResetTimer) {
                window.clearTimeout(targetResetTimer);
                targetResetTimer = 0;
            }
            list.scrollLeft = 0;
        };
        const getCards = () => {
            const list = getList();
            return list ? Array.from(list.querySelectorAll(':scope > .recentChat')) : [];
        };
        const getVisibleCards = () =>
            getCards().filter(
                (c) => !c.classList.contains('virgo-card-collapsed') && !c.classList.contains('virgo-card-filtered')
            );

        // 1. 极简 Apple 时段问候抬头（常态仅留 [魔法棒] + [视图]，卡片 ≥ 6 时浮出极淡 🔍）
        let hero = panel.querySelector(':scope > .virgo-welcome-hero');
        if (hero) hero.remove();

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

        // 1.1 按需搜索图标（卡片 ≥ 6 时显现）
        const searchBtn = doc.createElement('div');
        searchBtn.className = 'virgo-welcome-search-btn interactable';
        searchBtn.setAttribute('role', 'button');
        searchBtn.tabIndex = 0;
        searchBtn.setAttribute('aria-expanded', 'false');
        searchBtn.title = '筛选最近对话';
        searchBtn.setAttribute('aria-label', '筛选最近对话');
        searchBtn.innerHTML = '<i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>';
        searchBtn.hidden = true;

        // 1.2 魔法棒扩展工具栏按钮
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
            setViewPopoverOpen(false);
            toggleWelcomeDock();
        });
        extDockBtn.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                setViewPopoverOpen(false);
                toggleWelcomeDock();
            }
        });

        // 1.3 视图浮泡触发钮（统一收纳排列方式、合并开关与原生最近对话上限设置）
        const viewBtn = doc.createElement('div');
        viewBtn.className = 'virgo-welcome-view-btn interactable';
        viewBtn.setAttribute('role', 'button');
        viewBtn.tabIndex = 0;
        viewBtn.setAttribute('aria-haspopup', 'dialog');
        viewBtn.setAttribute('aria-expanded', 'false');
        viewBtn.title = '主页视图与收纳设置';
        viewBtn.setAttribute('aria-label', '主页视图与收纳设置');
        viewBtn.innerHTML = '<i class="fa-solid fa-sliders" aria-hidden="true"></i>';

        actionsWrap.append(searchBtn, extDockBtn, viewBtn);
        hero.appendChild(actionsWrap);

        // 1.4 就地展开细毛玻璃搜索条（挂在 hero 下方，默认隐藏）
        const searchBar = doc.createElement('div');
        searchBar.className = 'virgo-welcome-search-bar';
        searchBar.hidden = true;

        const searchIcon = doc.createElement('i');
        searchIcon.className = 'fa-solid fa-magnifying-glass virgo-welcome-search-ico';
        searchIcon.setAttribute('aria-hidden', 'true');

        const searchInput = doc.createElement('input');
        searchInput.type = 'search';
        searchInput.className = 'virgo-welcome-search-input';
        searchInput.placeholder = '搜索角色名、存档名或聊天摘要…';
        searchInput.setAttribute('aria-label', '搜索最近对话');
        searchInput.autocomplete = 'off';
        searchInput.spellcheck = false;

        const searchCountBadge = doc.createElement('span');
        searchCountBadge.className = 'virgo-welcome-search-count';
        searchCountBadge.hidden = true;

        const searchClearBtn = doc.createElement('button');
        searchClearBtn.type = 'button';
        searchClearBtn.className = 'virgo-welcome-search-clear interactable';
        searchClearBtn.title = '清空搜索';
        searchClearBtn.setAttribute('aria-label', '清空搜索');
        searchClearBtn.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';

        searchBar.append(searchIcon, searchInput, searchCountBadge, searchClearBtn);

        panel.prepend(searchBar);
        panel.prepend(hero);
        onPanelCleanup(() => {
            hero.remove();
            searchBar.remove();
        });

        // 2. 挂载于 body 的「视图」毛玻璃浮泡（彻底避开容器裁切，z-index 严格低于原生 .popup / dialog）
        doc.getElementById('virgo-welcome-view-popover')?.remove();
        const viewPopover = doc.createElement('div');
        viewPopover.id = 'virgo-welcome-view-popover';
        viewPopover.setAttribute('role', 'dialog');
        viewPopover.setAttribute('aria-label', '主页视图设置');
        viewPopover.hidden = true;

        const layoutSection = doc.createElement('div');
        layoutSection.className = 'virgo-wv-section';

        const layoutLabel = doc.createElement('div');
        layoutLabel.className = 'virgo-wv-label';
        layoutLabel.textContent = '排列方式';

        const layoutSegmented = doc.createElement('div');
        layoutSegmented.className = 'virgo-wv-segmented';
        layoutSegmented.setAttribute('role', 'radiogroup');
        layoutSegmented.setAttribute('aria-label', '排列方式');

        const layoutBtnMap = new Map();
        for (const opt of LAYOUT_OPTIONS) {
            const btn = doc.createElement('button');
            btn.type = 'button';
            btn.className = 'virgo-wv-seg-btn interactable';
            btn.dataset.layout = opt.id;
            btn.setAttribute('role', 'radio');
            btn.setAttribute('aria-checked', 'false');
            btn.innerHTML = `<i class="fa-solid ${opt.icon}" aria-hidden="true"></i><span>${opt.label}</span>`;
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                setLayoutMode(opt.id);
            });
            layoutSegmented.appendChild(btn);
            layoutBtnMap.set(opt.id, btn);
        }
        layoutSection.append(layoutLabel, layoutSegmented);

        const syncWelcomeDockPinnedAttr = () => {
            if (welcomeDockPinned) root.setAttribute('data-virgo-welcome-dock-pinned', '1');
            else root.removeAttribute('data-virgo-welcome-dock-pinned');
        };

        const groupRow = doc.createElement('button');
        groupRow.type = 'button';
        groupRow.className = 'virgo-wv-toggle-row interactable';
        groupRow.dataset.setting = 'group-chars';
        groupRow.setAttribute('role', 'switch');
        groupRow.setAttribute('aria-checked', String(groupByChar));

        const groupTextWrap = doc.createElement('span');
        groupTextWrap.className = 'virgo-wv-toggle-text';
        const groupTitle = doc.createElement('span');
        groupTitle.className = 'virgo-wv-toggle-title';
        groupTitle.textContent = '按角色合并多存档';
        const groupDesc = doc.createElement('span');
        groupDesc.className = 'virgo-wv-toggle-desc';
        groupDesc.textContent = '同角色多存档收进单张封面';
        groupTextWrap.append(groupTitle, groupDesc);

        const groupSwitch = doc.createElement('span');
        groupSwitch.className = 'virgo-wv-switch';
        groupSwitch.setAttribute('aria-hidden', 'true');

        groupRow.append(groupTextWrap, groupSwitch);
        groupRow.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            groupByChar = !groupByChar;
            writePref(GROUP_CHARS_KEY, groupByChar ? '1' : '0');
            syncViewPopoverUI();
            applyCardsState();
            resetCarouselScroll();
            scheduleSync();
        });

        const limitHint = doc.createElement('div');
        limitHint.className = 'virgo-wv-limit-hint';
        limitHint.hidden = true;

        const dockPinRow = doc.createElement('button');
        dockPinRow.type = 'button';
        dockPinRow.className = 'virgo-wv-toggle-row interactable';
        dockPinRow.dataset.setting = 'welcome-dock-pinned';
        dockPinRow.setAttribute('role', 'switch');
        dockPinRow.setAttribute('aria-checked', String(welcomeDockPinned));

        const dockPinTextWrap = doc.createElement('span');
        dockPinTextWrap.className = 'virgo-wv-toggle-text';
        const dockPinTitle = doc.createElement('span');
        dockPinTitle.className = 'virgo-wv-toggle-title';
        dockPinTitle.textContent = '主页常驻扩展栏';
        const dockPinDesc = doc.createElement('span');
        dockPinDesc.className = 'virgo-wv-toggle-desc';
        dockPinDesc.textContent = '默认显示底部 QR 与扩展按钮';
        dockPinTextWrap.append(dockPinTitle, dockPinDesc);

        const dockPinSwitch = doc.createElement('span');
        dockPinSwitch.className = 'virgo-wv-switch';
        dockPinSwitch.setAttribute('aria-hidden', 'true');

        dockPinRow.append(dockPinTextWrap, dockPinSwitch);
        dockPinRow.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            welcomeDockPinned = !welcomeDockPinned;
            writePref(WELCOME_DOCK_PINNED_KEY, welcomeDockPinned ? '1' : '0');
            syncWelcomeDockPinnedAttr();
            setWelcomeDockOpen(welcomeDockPinned);
            syncViewPopoverUI();
        });

        const popoverDivider = doc.createElement('div');
        popoverDivider.className = 'virgo-wv-divider';

        const nativeSettingsRow = doc.createElement('button');
        nativeSettingsRow.type = 'button';
        nativeSettingsRow.className = 'virgo-wv-action-row interactable';
        nativeSettingsRow.innerHTML =
            '<i class="fa-solid fa-gear" aria-hidden="true"></i>' +
            '<span class="virgo-wv-action-label">最近对话上限设置…</span>' +
            '<i class="fa-solid fa-chevron-right virgo-wv-action-arrow" aria-hidden="true"></i>';
        nativeSettingsRow.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            setViewPopoverOpen(false);
            closeArchiveModal();
            const nativeSettingsBtn = panel.querySelector('.recentChatsSettings');
            nativeSettingsBtn?.click();
        });

        viewPopover.append(layoutSection, groupRow, limitHint, dockPinRow, popoverDivider, nativeSettingsRow);
        doc.body.appendChild(viewPopover);
        onPanelCleanup(() => {
            viewPopoverOpen = false;
            viewPopover.remove();
        });

        const positionViewPopover = () => {
            if (!viewPopoverOpen || viewPopover.hidden) return;
            const rect = viewBtn.getBoundingClientRect();
            const vw = window.innerWidth || 1280;
            const vh = window.innerHeight || 800;
            const popW = viewPopover.offsetWidth || 264;
            const popH = viewPopover.offsetHeight || 240;
            let left = rect.right - popW;
            left = Math.max(10, Math.min(vw - popW - 10, left));
            let top = rect.bottom + 8;
            if (top + popH > vh - 12 && rect.top - popH - 8 > 12) {
                top = rect.top - popH - 8;
            }
            viewPopover.style.left = `${Math.round(left)}px`;
            viewPopover.style.top = `${Math.round(top)}px`;
        };

        const syncViewPopoverUI = () => {
            const eff = getEffectiveLayout();
            for (const [id, btn] of layoutBtnMap) {
                const isActive = id === eff;
                btn.classList.toggle('is-active', isActive);
                btn.setAttribute('aria-checked', String(isActive));
            }
            groupRow.setAttribute('aria-checked', String(groupByChar));
            groupRow.classList.toggle('is-on', groupByChar);
            dockPinRow.setAttribute('aria-checked', String(welcomeDockPinned));
            dockPinRow.classList.toggle('is-on', welcomeDockPinned);

            const totalCards = getCards().length;
            const hasNativeSettings = Boolean(panel.querySelector('.recentChatsSettings'));
            popoverDivider.hidden = !hasNativeSettings;
            nativeSettingsRow.hidden = !hasNativeSettings;

            if (groupByChar && totalCards >= 15 && hasNativeSettings) {
                limitHint.textContent = `当前已加载 ${totalCards} 条近期记录，可在下方调大上限以收纳更多存档`;
                limitHint.hidden = false;
            } else {
                limitHint.hidden = true;
            }
        };

        const setViewPopoverOpen = (open) => {
            const next = Boolean(open && active);
            viewPopoverOpen = next;
            viewBtn.setAttribute('aria-expanded', String(next));
            viewBtn.classList.toggle('is-active', next);
            viewPopover.hidden = !next;
            if (next) {
                closeAllCardActions();
                syncViewPopoverUI();
                positionViewPopover();
            }
        };

        viewBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            setViewPopoverOpen(!viewPopoverOpen);
        });
        viewBtn.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                setViewPopoverOpen(!viewPopoverOpen);
            }
        });

        // 3. 统一挂载于 body 的毛玻璃「角色存档清单」浮层（画廊 / 网格 / 列表共用）
        doc.getElementById('virgo-welcome-archive-modal')?.remove();
        const archiveModal = doc.createElement('div');
        archiveModal.id = 'virgo-welcome-archive-modal';
        archiveModal.setAttribute('role', 'dialog');
        archiveModal.setAttribute('aria-modal', 'true');
        archiveModal.setAttribute('aria-label', '角色存档清单');
        archiveModal.hidden = true;

        const archiveSheet = doc.createElement('div');
        archiveSheet.className = 'virgo-archive-sheet';

        const archiveHeader = doc.createElement('div');
        archiveHeader.className = 'virgo-archive-header';

        const archiveAvatarWrap = doc.createElement('div');
        archiveAvatarWrap.className = 'virgo-archive-avatar';
        const archiveAvatarImg = doc.createElement('img');
        archiveAvatarImg.alt = '';
        archiveAvatarImg.decoding = 'async';
        archiveAvatarWrap.appendChild(archiveAvatarImg);

        const archiveTitleWrap = doc.createElement('div');
        archiveTitleWrap.className = 'virgo-archive-heading';
        const archiveTitleEl = doc.createElement('div');
        archiveTitleEl.className = 'virgo-archive-title';
        const archiveCountEl = doc.createElement('div');
        archiveCountEl.className = 'virgo-archive-count';
        archiveTitleWrap.append(archiveTitleEl, archiveCountEl);

        const archiveCloseBtn = doc.createElement('button');
        archiveCloseBtn.type = 'button';
        archiveCloseBtn.className = 'virgo-archive-close interactable';
        archiveCloseBtn.title = '关闭';
        archiveCloseBtn.setAttribute('aria-label', '关闭存档清单');
        archiveCloseBtn.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';

        archiveHeader.append(archiveAvatarWrap, archiveTitleWrap, archiveCloseBtn);

        const archiveListEl = doc.createElement('div');
        archiveListEl.className = 'virgo-archive-list';
        archiveListEl.setAttribute('role', 'list');

        archiveSheet.append(archiveHeader, archiveListEl);
        archiveModal.appendChild(archiveSheet);
        doc.body.appendChild(archiveModal);

        const closeArchiveModal = () => {
            activeArchiveGroupKey = null;
            archiveModal.hidden = true;
            archiveListEl.innerHTML = '';
        };

        archiveCloseBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            closeArchiveModal();
        });
        archiveModal.addEventListener('click', (e) => {
            if (e.target === archiveModal) {
                e.preventDefault();
                e.stopPropagation();
                closeArchiveModal();
            }
        });
        onPanelCleanup(() => {
            closeArchiveModal();
            archiveModal.remove();
        });

        const renderArchiveModalForGroup = (groupKey) => {
            flushCardMutations({ deferRefresh: true });
            const cards = currentGroupsMap.get(groupKey);
            if (!cards || cards.length === 0) {
                closeArchiveModal();
                return;
            }
            const leadMeta = getCardMeta(cards[0]);
            archiveTitleEl.textContent = leadMeta.charName || '未命名角色';
            archiveCountEl.textContent = `共 ${cards.length} 个近期存档`;
            if (leadMeta.avatarSrc) {
                archiveAvatarImg.src = leadMeta.avatarSrc;
                archiveAvatarWrap.hidden = false;
            } else {
                archiveAvatarWrap.hidden = true;
            }

            archiveListEl.innerHTML = '';
            cards.forEach((card, idx) => {
                const meta = getCardMeta(card);
                const row = doc.createElement('div');
                row.className = 'virgo-archive-item interactable';
                if (meta.pinned) row.classList.add('is-pinned');
                row.setAttribute('role', 'listitem');
                row.tabIndex = 0;

                const main = doc.createElement('div');
                main.className = 'virgo-archive-item-main';

                const topLine = doc.createElement('div');
                topLine.className = 'virgo-archive-item-top';

                if (meta.pinned) {
                    const pinTag = doc.createElement('i');
                    pinTag.className = 'fa-solid fa-thumbtack virgo-archive-item-pin';
                    pinTag.title = '已置顶';
                    topLine.appendChild(pinTag);
                }

                const nameSpan = doc.createElement('span');
                nameSpan.className = 'virgo-archive-item-name';
                nameSpan.textContent = formatArchiveDisplayTitle(meta, idx);
                topLine.appendChild(nameSpan);

                if (idx === 0 && !meta.pinned) {
                    const latestTag = doc.createElement('span');
                    latestTag.className = 'virgo-archive-item-latest';
                    latestTag.textContent = '最近';
                    topLine.appendChild(latestTag);
                }
                main.appendChild(topLine);

                if (meta.message) {
                    const snippet = doc.createElement('div');
                    snippet.className = 'virgo-archive-item-msg';
                    snippet.textContent = meta.message;
                    main.appendChild(snippet);
                }

                const metaLine = doc.createElement('div');
                metaLine.className = 'virgo-archive-item-meta';
                if (meta.dateShort) {
                    const dt = doc.createElement('span');
                    dt.className = 'virgo-archive-item-date';
                    dt.textContent = meta.dateShort;
                    if (meta.dateLong) dt.title = meta.dateLong;
                    metaLine.appendChild(dt);
                }
                if (meta.countText) {
                    const cnt = doc.createElement('span');
                    cnt.className = 'virgo-archive-item-count';
                    const cntIcon = doc.createElement('i');
                    cntIcon.className = 'fa-solid fa-comment fa-xs';
                    cntIcon.setAttribute('aria-hidden', 'true');
                    cnt.append(cntIcon, doc.createTextNode(meta.countText));
                    metaLine.appendChild(cnt);
                }
                main.appendChild(metaLine);

                const rowActions = doc.createElement('div');
                rowActions.className = 'virgo-archive-item-actions';

                const makeProxyAction = (selector, iconClass, title, opts = {}) => {
                    const nativeBtn = card.querySelector(selector);
                    if (!nativeBtn) return null;
                    const btn = doc.createElement('button');
                    btn.type = 'button';
                    btn.className = `virgo-archive-act-btn interactable ${opts.extraClass || ''}`.trim();
                    btn.title = title;
                    btn.setAttribute('aria-label', title);
                    btn.innerHTML = `<i class="fa-solid ${iconClass} fa-fw" aria-hidden="true"></i>`;
                    btn.addEventListener('click', (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (opts.closeBefore) {
                            closeArchiveModal();
                        }
                        nativeBtn.click();
                    });
                    return btn;
                };

                const pinProxy = makeProxyAction('.chatActions .pinChat', 'fa-thumbtack', meta.pinned ? '取消置顶' : '置顶存档', {
                    extraClass: meta.pinned ? 'is-active' : '',
                    closeBefore: false
                });
                const renameProxy = makeProxyAction('.chatActions .renameChat', 'fa-pen-to-square', '重命名存档', {
                    closeBefore: true
                });
                const deleteProxy = makeProxyAction('.chatActions .deleteChat', 'fa-trash', '删除存档', {
                    extraClass: 'is-danger',
                    closeBefore: true
                });
                if (pinProxy) rowActions.appendChild(pinProxy);
                if (renameProxy) rowActions.appendChild(renameProxy);
                if (deleteProxy) rowActions.appendChild(deleteProxy);

                const openArchive = (e) => {
                    if (e.target instanceof Element && e.target.closest('.virgo-archive-item-actions')) return;
                    e.preventDefault();
                    e.stopPropagation();
                    closeArchiveModal();
                    card.click();
                };
                row.addEventListener('click', openArchive);
                row.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter' || e.key === ' ') openArchive(e);
                });

                row.append(main, rowActions);
                archiveListEl.appendChild(row);
            });
        };

        const openArchiveModal = (groupKey) => {
            if (!active) return;
            const cards = currentGroupsMap.get(groupKey);
            if (!cards || cards.length === 0) return;
            setViewPopoverOpen(false);
            closeAllCardActions();
            activeArchiveGroupKey = groupKey;
            renderArchiveModalForGroup(groupKey);
            archiveModal.hidden = false;
        };

        // 4. 画廊左右毛玻璃翻页箭头 + 底部极简微点/页码胶囊 + 空搜索提示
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

        const emptySearchEl = doc.createElement('div');
        emptySearchEl.className = 'virgo-welcome-empty-search';
        emptySearchEl.hidden = true;
        const emptySearchText = doc.createElement('span');
        emptySearchText.className = 'virgo-welcome-empty-text';
        const emptySearchResetBtn = doc.createElement('button');
        emptySearchResetBtn.type = 'button';
        emptySearchResetBtn.className = 'virgo-welcome-empty-reset interactable';
        emptySearchResetBtn.textContent = '清空筛选';
        emptySearchResetBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            clearSearch(false);
        });
        emptySearchEl.append(emptySearchText, emptySearchResetBtn);

        recentWrap.append(prevBtn, nextBtn, dotsWrap, emptySearchEl);
        onPanelCleanup(() => {
            prevBtn.remove();
            nextBtn.remove();
            dotsWrap.remove();
            emptySearchEl.remove();
        });

        // 5. 高清立绘按需预加载（画廊模式监听横向 .recentChatList；网格/列表切换至竖向 #chat）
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
            const lazySrc = (img.dataset?.baiBaiToolkitLazyAvatarSrc || '').trim();
            const effectiveSrc = lazySrc || rawSrc;
            const hiResUrl = resolveHiResAvatarUrl(effectiveSrc);
            if (!hiResUrl) {
                if (effectiveSrc !== img.dataset.virgoHiResLoaded && img.src !== img.dataset.virgoHiResLoaded) {
                    delete img.dataset.virgoHiRes;
                    delete img.dataset.virgoHiResLoaded;
                    delete img.dataset.virgoHiResFailed;
                    delete img.dataset.virgoOrigSrc;
                }
                return;
            }
            if (img.dataset.virgoHiResLoaded === hiResUrl) {
                if (img.src !== hiResUrl || lazySrc) {
                    delete img.dataset.baiBaiToolkitLazyAvatarSrc;
                    img.classList.remove('bai-bai-toolkit-lazy-avatar-pending');
                    img.closest('.avatar')?.classList.remove('bai-bai-toolkit-lazy-avatar-shell');
                    if (img.src !== hiResUrl) img.src = hiResUrl;
                }
                return;
            }
            if (img.dataset.virgoHiRes === hiResUrl || img.dataset.virgoHiResFailed === hiResUrl) return;

            img.dataset.virgoOrigSrc = effectiveSrc;
            img.dataset.virgoHiRes = hiResUrl;

            const applyLoaded = () => {
                if (!active || !img.isConnected) return;
                if (img.dataset.virgoHiRes !== hiResUrl) return;
                img.dataset.virgoHiResLoaded = hiResUrl;
                delete img.dataset.baiBaiToolkitLazyAvatarSrc;
                img.classList.remove('bai-bai-toolkit-lazy-avatar-pending');
                img.closest('.avatar')?.classList.remove('bai-bai-toolkit-lazy-avatar-shell');
                img.src = hiResUrl;
                invalidateCardMeta(img.closest('.recentChat'));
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
        let posterIoMode = null;
        let posterIoRoot = null;
        let observedCards = new WeakSet();

        const rebuildPosterObserver = (layoutMode) => {
            const nextMode = layoutMode === 'carousel' ? 'horizontal' : 'vertical';
            const ioRoot = nextMode === 'horizontal' ? getList() : doc.getElementById('chat');
            if (posterIo && posterIoMode === nextMode && posterIoRoot === ioRoot) return;
            posterIo?.disconnect();
            posterIo = null;
            posterIoMode = nextMode;
            posterIoRoot = ioRoot;
            observedCards = new WeakSet();

            if (typeof IntersectionObserver === 'undefined' || !ioRoot) return;

            posterIo = new IntersectionObserver(
                (entries) => {
                    for (const entry of entries) {
                        if (!entry.isIntersecting) continue;
                        upgradeCardPosters(entry.target);
                        posterIo?.unobserve(entry.target);
                    }
                },
                {
                    root: ioRoot,
                    rootMargin: nextMode === 'horizontal' ? '0px 360px' : '360px 0px'
                }
            );
        };
        onPanelCleanup(() => {
            posterIo?.disconnect();
            posterIo = null;
            posterIoMode = null;
            posterIoRoot = null;
        });

        const ensurePosterImagesEager = () => {
            const visible = getVisibleCards();
            const eagerLimit = currentLayout === 'carousel' ? 6 : 12;
            for (let i = 0; i < visible.length; i++) {
                const card = visible[i];
                if (i < eagerLimit || !posterIo) {
                    upgradeCardPosters(card);
                } else if (!observedCards.has(card)) {
                    observedCards.add(card);
                    posterIo.observe(card);
                }
            }
        };

        // 6. 触屏 ⋯ 操作菜单与全局空白/Esc 关闭管理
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

        const toggleCardActionsFor = (card) => {
            if (!card) return;
            setViewPopoverOpen(false);
            const willOpen = !card.classList.contains('virgo-actions-open');
            closeAllCardActions();
            if (willOpen) {
                card.classList.add('virgo-actions-open');
                card.querySelector(':scope > .virgo-card-more-btn')?.setAttribute('aria-expanded', 'true');
                hasOpenCardActions = true;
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
                moreBtn.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        e.stopPropagation();
                        toggleCardActionsFor(card);
                    }
                });
                card.appendChild(moreBtn);
            }
        };

        // 7. 核心状态同步：按角色合并多存档 + 列表有意义副标 + 按需搜索穿透筛选
        const clearCardArchiveUI = (card) => {
            card.classList.remove('virgo-has-archives');
            card.querySelector(':scope > .virgo-archive-badge')?.remove();
            card.querySelector('.chatActions > .virgo-card-archives-action')?.remove();
        };

        const syncCardListSubtitle = (card, meta) => {
            const chatNameEl = card.querySelector('.chatName');
            if (!chatNameEl) return;
            let tag = chatNameEl.querySelector(':scope > .virgo-list-chat-subtitle');
            if (meta.subtitle) {
                if (!tag) {
                    tag = doc.createElement('span');
                    tag.className = 'virgo-list-chat-subtitle';
                    chatNameEl.appendChild(tag);
                }
                if (tag.textContent !== meta.subtitle) {
                    tag.textContent = meta.subtitle;
                    tag.title = meta.subtitle;
                }
            } else if (tag) {
                tag.remove();
            }
        };

        const syncCardArchiveBadge = (card, groupKey, count) => {
            card.classList.add('virgo-has-archives');

            let badge = card.querySelector(':scope > .virgo-archive-badge');
            if (!badge) {
                badge = doc.createElement('button');
                badge.type = 'button';
                badge.className = 'virgo-archive-badge interactable';
                badge.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        e.stopPropagation();
                        const key = badge.dataset.virgoGroupKey;
                        if (key) openArchiveModal(key);
                    }
                });
                card.appendChild(badge);
            }
            badge.dataset.virgoGroupKey = groupKey;
            const label = `查看该角色全部 ${count} 个存档`;
            badge.title = label;
            badge.setAttribute('aria-label', label);
            const expectedText = `${count} 档`;
            if (badge.dataset.virgoCount !== String(count)) {
                badge.dataset.virgoCount = String(count);
                badge.innerHTML = `<i class="fa-solid fa-layer-group" aria-hidden="true"></i><span>${expectedText}</span>`;
            }

            // 同步向 .chatActions 胶囊提供「查看全部 N 个存档」兜底按钮（防手机误触）
            const actions = card.querySelector('.chatActions');
            if (actions) {
                let fallbackBtn = actions.querySelector(':scope > .virgo-card-archives-action');
                if (!fallbackBtn) {
                    fallbackBtn = doc.createElement('button');
                    fallbackBtn.type = 'button';
                    fallbackBtn.className = 'menu_button menu_button_icon virgo-card-archives-action';
                    fallbackBtn.innerHTML = '<i class="fa-solid fa-layer-group fa-fw" aria-hidden="true"></i>';
                    fallbackBtn.addEventListener('keydown', (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            e.stopPropagation();
                            closeAllCardActions();
                            const key = fallbackBtn.dataset.virgoGroupKey;
                            if (key) openArchiveModal(key);
                        }
                    });
                    actions.prepend(fallbackBtn);
                }
                fallbackBtn.dataset.virgoGroupKey = groupKey;
                fallbackBtn.title = label;
                fallbackBtn.setAttribute('aria-label', label);
            }
        };

        let syncListBinding = () => {};

        const applyCardsState = () => {
            if (!active) return;
            flushCardMutations({ deferRefresh: false });
            syncListBinding();
            rebuildPosterObserver(currentLayout);
            const cards = getCards();
            const totalCount = cards.length;
            const q = searchQuery.trim().toLowerCase();
            const isSearching = q.length > 0;

            // 控制按需 🔍 按钮显隐（卡片 ≥ 6 或搜索栏已打开时显现）
            const shouldShowSearchBtn = totalCount >= 6 || searchOpen || isSearching;
            searchBtn.hidden = !shouldShowSearchBtn;
            searchBtn.classList.toggle('is-active', searchOpen || isSearching);
            searchBtn.setAttribute('aria-expanded', String(searchOpen));

            // 1) 构建角色归组表与每卡无 :has() 置顶标记 + 列表副标（复用 WeakMap 缓存，搜索打字零重复 DOM 扫描）
            const groups = new Map();
            const metaMap = new Map();
            cards.forEach((card, idx) => {
                const meta = getCardMeta(card);
                metaMap.set(card, meta);
                card.classList.toggle('virgo-card-pinned', meta.pinned);
                syncCardListSubtitle(card, meta);

                const key = getCardGroupKey(card, idx, meta);
                let bucket = groups.get(key);
                if (!bucket) {
                    bucket = [];
                    groups.set(key, bucket);
                }
                bucket.push(card);
            });
            currentGroupsMap = groups;

            // 2) 应用搜索筛选 / 角色合并折叠（搜索时穿透被折叠子存档，清空后立刻恢复合并态）
            let visibleCount = 0;
            if (isSearching) {
                root.removeAttribute('data-virgo-welcome-grouped');
                for (const card of cards) {
                    card.classList.remove('virgo-card-collapsed');
                    clearCardArchiveUI(card);
                    const meta = metaMap.get(card);
                    const hit = Boolean(meta && meta.searchHaystack.includes(q));
                    card.classList.toggle('virgo-card-filtered', !hit);
                    if (hit) visibleCount++;
                }
            } else {
                if (groupByChar) root.setAttribute('data-virgo-welcome-grouped', '1');
                else root.removeAttribute('data-virgo-welcome-grouped');

                for (const card of cards) {
                    card.classList.remove('virgo-card-filtered');
                }

                if (groupByChar) {
                    for (const [key, bucket] of groups) {
                        // 主卡优先选置顶（否则取最新首项），与 ST/TT 原生排序一致
                        const primary = bucket.find((c) => metaMap.get(c)?.pinned) || bucket[0];
                        for (const card of bucket) {
                            if (card === primary) {
                                card.classList.remove('virgo-card-collapsed');
                                visibleCount++;
                                if (bucket.length > 1) {
                                    syncCardArchiveBadge(card, key, bucket.length);
                                } else {
                                    clearCardArchiveUI(card);
                                }
                            } else {
                                card.classList.add('virgo-card-collapsed');
                                clearCardArchiveUI(card);
                            }
                        }
                    }
                } else {
                    for (const card of cards) {
                        card.classList.remove('virgo-card-collapsed');
                        clearCardArchiveUI(card);
                        visibleCount++;
                    }
                }
            }

            // 3) 同步搜索计数、副标题与空搜索提示
            if (isSearching) {
                searchCountBadge.textContent = `${visibleCount} / ${totalCount}`;
                searchCountBadge.hidden = false;
                sub.textContent = `筛选 · ${visibleCount} 项`;
                if (visibleCount === 0 && totalCount > 0) {
                    emptySearchText.textContent = `未找到匹配「${searchQuery.trim()}」的近期对话`;
                    emptySearchEl.hidden = false;
                } else {
                    emptySearchEl.hidden = true;
                }
            } else {
                searchCountBadge.hidden = true;
                emptySearchEl.hidden = true;
                if (groupByChar && totalCount > visibleCount) {
                    sub.textContent = `最近对话 · ${visibleCount} 位角色`;
                } else {
                    sub.textContent = '最近对话';
                }
            }

            // 若角色存档浮层正在开启中，同步刷新其内容
            if (activeArchiveGroupKey && !archiveModal.hidden) {
                renderArchiveModalForGroup(activeArchiveGroupKey);
            }
            if (viewPopoverOpen) syncViewPopoverUI();

            ensurePosterImagesEager();
            ensureCardActionToggles();
            scheduleSync();
        };

        // 8. 排列模式切换与双端独立记忆
        const applyLayoutAttr = (forceRebuildIo = false) => {
            const next = getEffectiveLayout();
            const changed = next !== currentLayout;
            currentLayout = next;
            root.setAttribute('data-virgo-welcome-layout', next);
            if (changed || forceRebuildIo) {
                rebuildPosterObserver(next);
                ensurePosterImagesEager();
            }
            if (viewPopoverOpen) syncViewPopoverUI();
            scheduleSync();
        };

        const setLayoutMode = (mode) => {
            const norm = normalizeLayout(mode);
            if (narrowScreenMedia.matches) {
                mobileLayout = norm;
                writePref(LAYOUT_MOBILE_KEY, norm);
            } else {
                desktopLayout = norm;
                writePref(LAYOUT_DESKTOP_KEY, norm);
            }
            applyLayoutAttr(true);
            // 切回画廊时回到左端起点避免残留偏置
            resetCarouselScroll();
        };

        // 9. 搜索栏开关交互
        const setSearchOpen = (open, focusInput = true) => {
            searchOpen = Boolean(open);
            searchBar.hidden = !searchOpen;
            if (!searchOpen && searchQuery) {
                searchQuery = '';
                searchInput.value = '';
                applyCardsState();
                resetCarouselScroll();
                scheduleSync();
            } else {
                searchBtn.classList.toggle('is-active', searchOpen || searchQuery.trim().length > 0);
                searchBtn.setAttribute('aria-expanded', String(searchOpen));
            }
            if (searchOpen && focusInput) {
                window.requestAnimationFrame(() => searchInput.focus());
            }
        };

        const clearSearch = (closeBar = false) => {
            searchQuery = '';
            searchInput.value = '';
            if (closeBar) {
                setSearchOpen(false, false);
            } else {
                applyCardsState();
                resetCarouselScroll();
                scheduleSync();
                searchInput.focus();
            }
        };

        searchBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            setViewPopoverOpen(false);
            setSearchOpen(!searchOpen, true);
        });
        searchBtn.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                setViewPopoverOpen(false);
                setSearchOpen(!searchOpen, true);
            }
        });
        searchInput.addEventListener('input', () => {
            searchQuery = searchInput.value;
            applyCardsState();
            resetCarouselScroll();
            scheduleSync();
        });
        searchInput.addEventListener('keydown', (e) => {
            if (e.isComposing || e.keyCode === 229) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                if (searchInput.value) clearSearch(false);
                else setSearchOpen(false, false);
            }
        });
        searchClearBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (searchInput.value) clearSearch(false);
            else setSearchOpen(false, false);
        });

        // 10. 全局捕获与空白/Esc 收起逻辑
        // 在 window 捕获阶段先于任何 document 捕获监听（如 ST-BaiBai-Tools）拦截 N 档角标与触屏 ⋯ 按钮，
        // 避免点角标/更多按钮时被第三方插件捕获误开聊天；同时放行原生 .recentChat.click() 正常穿透。
        const onWindowClickCapture = (e) => {
            if (!active) return;
            const target = e.target;
            if (target instanceof Element && panel.contains(target)) {
                const archiveBadge = target.closest('.virgo-archive-badge');
                if (archiveBadge) {
                    e.preventDefault();
                    e.stopPropagation();
                    const key = archiveBadge.dataset.virgoGroupKey;
                    if (key) openArchiveModal(key);
                    return;
                }
                const archivesAction = target.closest('.virgo-card-archives-action');
                if (archivesAction) {
                    e.preventDefault();
                    e.stopPropagation();
                    closeAllCardActions();
                    const key = archivesAction.dataset.virgoGroupKey;
                    if (key) openArchiveModal(key);
                    return;
                }
                const moreBtn = target.closest('.virgo-card-more-btn');
                if (moreBtn) {
                    e.preventDefault();
                    e.stopPropagation();
                    toggleCardActionsFor(moreBtn.closest('.recentChat'));
                    return;
                }
            }
            if (viewPopoverOpen) {
                if (!(target instanceof Element) || !target.closest('#virgo-welcome-view-popover, .virgo-welcome-view-btn')) {
                    setViewPopoverOpen(false);
                }
            }
            if (!welcomeDockPinned && root.getAttribute('data-virgo-welcome-dock') === 'open') {
                if (
                    target instanceof Element &&
                    !target.closest(
                        '.virgo-welcome-ext-btn, #form_sheld, #options, #extensionsMenu, #qr-assistant, #quick-reply-backdrop, .popup, dialog, .drawer-content, .select2-container, .select2-dropdown, #virgo-welcome-view-popover, #virgo-welcome-archive-modal'
                    ) &&
                    target.closest('#chat, #bg1, #bg_custom')
                ) {
                    setWelcomeDockOpen(false);
                }
            }
            if (hasOpenCardActions) {
                const openCard = recentWrap.querySelector('.recentChat.virgo-actions-open');
                if (!openCard) {
                    hasOpenCardActions = false;
                } else if (!(target instanceof Element)) {
                    closeAllCardActions();
                } else if (target.closest('.chatActions')) {
                    window.requestAnimationFrame(closeAllCardActions);
                } else {
                    if (openCard.contains(target)) {
                        e.preventDefault();
                        e.stopPropagation();
                    }
                    closeAllCardActions();
                }
            }
        };

        const onGlobalEsc = (e) => {
            if (e.isComposing || e.keyCode === 229) return;
            if (e.key !== 'Escape') return;
            if (!archiveModal.hidden) {
                e.preventDefault();
                closeArchiveModal();
                return;
            }
            if (viewPopoverOpen) {
                e.preventDefault();
                setViewPopoverOpen(false);
                return;
            }
            if (hasOpenCardActions) {
                closeAllCardActions();
                return;
            }
            if (!welcomeDockPinned && root.getAttribute('data-virgo-welcome-dock') === 'open') {
                if (doc.querySelector('.popup:not([hidden]), dialog[open], #qr-assistant.visible, #quick-reply-backdrop.visible')) return;
                setWelcomeDockOpen(false);
            }
        };

        window.addEventListener('click', onWindowClickCapture, true);
        doc.addEventListener('keydown', onGlobalEsc);
        onPanelCleanup(() => {
            window.removeEventListener('click', onWindowClickCapture, true);
            doc.removeEventListener('keydown', onGlobalEsc);
            root.removeAttribute('data-virgo-welcome-dock');
            root.removeAttribute('data-virgo-welcome-dock-pinned');
            root.removeAttribute('data-virgo-welcome-layout');
            root.removeAttribute('data-virgo-welcome-grouped');
            closeAllCardActions();
            for (const card of getCards()) {
                card.classList.remove(
                    'virgo-card-pinned',
                    'virgo-has-archives',
                    'virgo-card-collapsed',
                    'virgo-card-filtered',
                    'virgo-actions-open'
                );
                card.querySelector(':scope > .virgo-card-more-btn')?.remove();
                card.querySelector(':scope > .virgo-archive-badge')?.remove();
                card.querySelector('.chatActions > .virgo-card-archives-action')?.remove();
                card.querySelector('.chatName > .virgo-list-chat-subtitle')?.remove();
            }
        });

        // 11. 画廊模式翻页计算（仅基于当前可见卡片；>9 停靠点自动收束为极简「当前 / 总数」胶囊）
        const getStepPx = () => {
            const cards = getVisibleCards();
            if (cards.length >= 2) {
                const delta = cards[1].offsetLeft - cards[0].offsetLeft;
                if (delta > 0) return delta;
            }
            if (cards.length === 1 && cards[0].offsetWidth > 0) {
                return cards[0].offsetWidth + 24;
            }
            return 292;
        };

        let lastDotsSignature = '';
        let syncRaf = 0;

        const syncCarouselUI = () => {
            syncRaf = 0;
            if (!active) return;
            const list = getList();
            if (!list) return;

            if (currentLayout !== 'carousel') {
                list.classList.remove('virgo-carousel-centered');
                prevBtn.classList.add('is-hidden');
                nextBtn.classList.add('is-hidden');
                dotsWrap.classList.add('is-hidden');
                if (viewPopoverOpen) positionViewPopover();
                return;
            }

            const cards = getVisibleCards();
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
            if (stopCount > 9) {
                const sig = `counter:${stopCount}`;
                if (sig !== lastDotsSignature) {
                    lastDotsSignature = sig;
                    dotsWrap.innerHTML = '';
                    const pill = doc.createElement('span');
                    pill.className = 'virgo-carousel-counter';
                    dotsWrap.appendChild(pill);
                }
                const pill = dotsWrap.firstElementChild;
                if (pill) pill.textContent = `${activeStop + 1} / ${stopCount}`;
            } else {
                const sig = `dots:${stopCount}`;
                if (sig !== lastDotsSignature) {
                    lastDotsSignature = sig;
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
            }
        };

        const scheduleSync = () => {
            if (syncRaf) return;
            syncRaf = window.requestAnimationFrame(syncCarouselUI);
        };
        onPanelCleanup(() => {
            if (syncRaf) window.cancelAnimationFrame(syncRaf);
        });

        const scrollToTarget = (nextLeft) => {
            const list = getList();
            if (!list) return;
            const maxScroll = Math.max(0, list.scrollWidth - list.clientWidth);
            targetScrollLeft = Math.max(0, Math.min(maxScroll, nextLeft));
            list.scrollTo({
                left: targetScrollLeft,
                behavior: reducedMotionMedia.matches ? 'auto' : 'smooth'
            });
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

        // 鼠标滚轮：仅画廊模式转为横向平滑翻页；网格与列表模式立即放行原生竖滚
        let wheelSnapTimer = 0;
        const onWheel = (e) => {
            if (currentLayout !== 'carousel') return;
            const list = getList();
            if (!list) return;
            const maxScroll = list.scrollWidth - list.clientWidth;
            if (maxScroll <= 4) return;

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

        // 监听列表滚动、#chat 竖滚（重定位浮泡）、卡片异步变化与断点切换（支持 .recentChatList 被宿主替换后自动重绑）
        let boundListEl = null;
        let unbindList = null;
        const onListScroll = () => { closeAllCardActions(); scheduleSync(); };
        syncListBinding = () => {
            const nextList = getList();
            if (nextList === boundListEl) return;
            unbindList?.();
            unbindList = null;
            boundListEl = nextList;
            if (!nextList) return;
            nextList.addEventListener('scroll', onListScroll, { passive: true });
            const ro = new ResizeObserver(scheduleSync);
            ro.observe(nextList);
            unbindList = () => { nextList.removeEventListener('scroll', onListScroll); ro.disconnect(); };
        };
        onPanelCleanup(() => { unbindList?.(); unbindList = null; boundListEl = null; });
        syncListBinding();

        const chatEl = doc.getElementById('chat');
        if (chatEl) {
            const onChatScroll = () => {
                if (viewPopoverOpen) positionViewPopover();
                closeAllCardActions();
            };
            chatEl.addEventListener('scroll', onChatScroll, { passive: true });
            onPanelCleanup(() => chatEl.removeEventListener('scroll', onChatScroll));
        }

        const processCardMutations = (mutations, triggerRefresh = true) => {
            let needsStateRefresh = false;
            let clearAllMeta = false;
            const dirtyCards = new Set();
            const pendingUpgradeImgs = new Set();

            for (const m of mutations) {
                const rawTarget = m.target;
                const targetEl = rawTarget instanceof Element ? rawTarget : rawTarget?.parentElement || null;
                if (
                    targetEl &&
                    (isOwnInjectedNode(targetEl) ||
                        targetEl.closest(
                            '.virgo-carousel-dots, .virgo-archive-badge, .virgo-welcome-empty-search, .virgo-card-more-btn, .virgo-card-archives-action, .virgo-list-chat-subtitle'
                        ))
                ) {
                    continue;
                }

                if (m.type === 'characterData') {
                    const card = targetEl?.closest('.recentChat');
                    if (card) dirtyCards.add(card);
                    else clearAllMeta = true;
                    needsStateRefresh = true;
                    continue;
                }

                if (m.type === 'attributes') {
                    const attr = m.attributeName;
                    if (attr === 'src' || attr === 'data-bai-bai-toolkit-lazy-avatar-src') {
                        if (targetEl instanceof HTMLImageElement && targetEl.closest('.recentChat .avatar')) {
                            const card = targetEl.closest('.recentChat');
                            if (card) dirtyCards.add(card);
                            if (
                                (attr === 'src' && targetEl.src !== targetEl.dataset.virgoHiRes) ||
                                (attr === 'data-bai-bai-toolkit-lazy-avatar-src' && targetEl.dataset.baiBaiToolkitLazyAvatarSrc)
                            ) {
                                pendingUpgradeImgs.add(targetEl);
                            }
                        }
                        continue;
                    }
                    if (attr === 'class') {
                        const card = targetEl?.closest('.recentChat');
                        const cached = card ? cardMetaCache.get(card) : null;
                        if (
                            targetEl?.classList.contains('pinChat') ||
                            targetEl?.classList.contains('recentChatPinned') ||
                            (card && cached && isCardPinned(card) !== cached.pinned)
                        ) {
                            if (card) dirtyCards.add(card);
                            else clearAllMeta = true;
                            needsStateRefresh = true;
                        }
                        continue;
                    }
                    if (
                        attr === 'data-file' ||
                        attr === 'data-avatar' ||
                        attr === 'data-group' ||
                        (attr === 'title' && targetEl?.matches('.chatMessage, .chatDate'))
                    ) {
                        const card = targetEl?.closest('.recentChat');
                        if (card) {
                            dirtyCards.add(card);
                            needsStateRefresh = true;
                        }
                    }
                    continue;
                }

                for (const node of [...m.addedNodes, ...m.removedNodes]) {
                    if (isOwnInjectedNode(node)) continue;
                    clearAllMeta = true;
                    needsStateRefresh = true;
                    break;
                }
            }

            if (clearAllMeta) {
                invalidateCardMeta();
            } else if (dirtyCards.size > 0) {
                for (const card of dirtyCards) invalidateCardMeta(card);
            }

            if (triggerRefresh) {
                for (const img of pendingUpgradeImgs) upgradePosterImg(img);
                if (needsStateRefresh) applyCardsState();
            }

            return { needsStateRefresh, pendingUpgradeImgs };
        };

        const flushCardMutations = ({ deferRefresh = false } = {}) => {
            if (!mo) return;
            const pending = mo.takeRecords();
            if (pending.length === 0) return;
            const { needsStateRefresh, pendingUpgradeImgs } = processCardMutations(pending, false);
            if ((deferRefresh && needsStateRefresh) || pendingUpgradeImgs.size > 0) {
                const imgsToUpgrade = Array.from(pendingUpgradeImgs);
                const shouldRefresh = deferRefresh && needsStateRefresh;
                queueMicrotask(() => {
                    if (!active || !panel.isConnected) return;
                    for (const img of imgsToUpgrade) upgradePosterImg(img);
                    if (shouldRefresh) applyCardsState();
                });
            }
        };

        mo = new MutationObserver((mutations) => {
            processCardMutations(mutations, true);
        });
        mo.observe(recentWrap, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
            attributeFilter: [
                'src',
                'class',
                'data-file',
                'data-avatar',
                'data-group',
                'title',
                'data-bai-bai-toolkit-lazy-avatar-src'
            ]
        });
        onPanelCleanup(() => {
            mo.disconnect();
            mo = null;
            invalidateCardMeta();
        });

        const onViewportChange = () => {
            applyLayoutAttr(false);
            if (viewPopoverOpen) positionViewPopover();
        };
        window.addEventListener('resize', onViewportChange, { passive: true });
        narrowScreenMedia.addEventListener('change', onViewportChange);
        onPanelCleanup(() => {
            window.removeEventListener('resize', onViewportChange);
            narrowScreenMedia.removeEventListener('change', onViewportChange);
        });

        // 初始同步
        syncWelcomeDockPinnedAttr();
        if (welcomeDockPinned) setWelcomeDockOpen(true);
        applyLayoutAttr(true);
        applyCardsState();
        let initSyncTimer = window.setTimeout(() => {
            initSyncTimer = 0;
            if (!active || !panel.isConnected) return;
            applyLayoutAttr(false);
            applyCardsState();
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
            root.removeAttribute('data-virgo-welcome-dock-pinned');
            root.removeAttribute('data-virgo-welcome-layout');
            root.removeAttribute('data-virgo-welcome-grouped');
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
        root.removeAttribute('data-virgo-welcome-dock-pinned');
        root.removeAttribute('data-virgo-welcome-layout');
        root.removeAttribute('data-virgo-welcome-grouped');
        doc.querySelectorAll('.recentChat .avatar img[data-virgo-orig-src]').forEach((img) => {
            const orig = img.dataset.virgoOrigSrc;
            if (orig) img.setAttribute('src', orig);
            delete img.dataset.virgoOrigSrc;
            delete img.dataset.virgoHiRes;
            delete img.dataset.virgoHiResLoaded;
            delete img.dataset.virgoHiResFailed;
        });
        doc.querySelectorAll('.recentChat').forEach((el) =>
            el.classList.remove(
                'virgo-actions-open',
                'virgo-card-pinned',
                'virgo-has-archives',
                'virgo-card-collapsed',
                'virgo-card-filtered'
            )
        );
        doc.querySelectorAll(
            '.virgo-welcome-hero, .virgo-welcome-search-bar, .virgo-welcome-empty-search, .virgo-carousel-nav, .virgo-carousel-dots, .virgo-card-more-btn, .virgo-archive-badge, .virgo-card-archives-action, .virgo-list-chat-subtitle, #virgo-welcome-view-popover, #virgo-welcome-archive-modal'
        ).forEach((el) => el.remove());
    };

    return {
        destroy,
        refresh: syncWelcomeState
    };
}
