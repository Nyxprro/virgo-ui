/*
 * Virgo UI — 聊天楼层交互与阅读层辅助模块
 * 职责：
 * 1. 零 `:has()` 轻量同步聊天楼层操作态（展开更多按钮 / 正文及思维链编辑态 `.virgo-mes-actions-open`）。
 * 2. 聊天时间戳前端无损精简（当天 HH:MM / 昨天 HH:MM / 同年 MM/DD HH:MM / 跨年 YYYY/MM/DD HH:MM，
 *    保留原完整时间与 API/模型 title 悬停提示，仅浅层观察 `#chat` 直接子节点零流式开销）。
 * 3. 默认问号头像 -> Apple 通讯录首字徽章（聊天区 + 用户设定管理抽屉，默认路径 + 16×16 灰度指纹双保险，零自定义头像误伤）。
 * 4. 保护角色卡自绘透明 iframe（CSS 默认 color-scheme: normal 防首帧白闪与 sandbox 失效，仅对显式声明深浅色的同源 iframe 放行）。
 * 5. 长对话智能「回底 ↓」微胶囊（仅监听 `#chat` passive scroll + rAF 节流，零流式开销；距底 > 420px 浮出，回底自动消隐，生成中角标微光呼吸）。
 */

const MES_ACTION_TRIGGER_SEL =
    '.extraMesButtonsHint, .mes_edit, .mes_edit_done, .mes_edit_cancel, .mes_reasoning_edit, .mes_reasoning_edit_done, .mes_reasoning_edit_cancel';
const MES_ACTION_OPEN_SEL = '.extraMesButtons.visible, .edit_textarea, .reasoning_edit_textarea';
const IFRAME_SELECTOR = '#chat .mes iframe';
const SCROLL_BOTTOM_SHOW_PX = 420;
const SCROLL_BOTTOM_HIDE_PX = 120;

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

function pad2(n) {
    return n < 10 ? `0${n}` : String(n);
}

function buildValidDate(y, mIdx, d, h, min) {
    if (y < 1990 || y > 2100 || mIdx < 0 || mIdx > 11 || d < 1 || d > 31 || h < 0 || h > 23 || min < 0 || min > 59) {
        return null;
    }
    const dt = new Date(y, mIdx, d, h, min, 0, 0);
    if (Number.isNaN(dt.getTime()) || dt.getMonth() !== mIdx || dt.getDate() !== d) return null;
    return dt;
}

function applyMeridiem(hour, ap, zhPeriod = '') {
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
}

function parseDateText(text) {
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
}

function parseTimestampDate(rawText, mesEl) {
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
}

function formatCompactTimestamp(date, now) {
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
}

function getTimestampText(ts) {
    let out = '';
    for (const node of ts.childNodes) {
        if (node.nodeType === Node.TEXT_NODE) out += node.nodeValue || '';
    }
    return out.trim();
}

function extractMonogram(rawName, fallback = 'U') {
    const s = String(rawName || '').trim();
    if (!s || /^\[unnamed persona\]$/i.test(s) || /^unnamed persona$/i.test(s)) return fallback;
    const stripped = s.replace(MONOGRAM_TRIM_RE, '') || s;
    const first = Array.from(stripped)[0] || fallback;
    return /^[a-z]$/.test(first) ? first.toUpperCase() : first;
}

export function createChatManager() {
    const doc = document;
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
                console.error('[Virgo UI] 清理聊天模块资源失败:', err);
            }
        }
        cleanups.length = 0;
    };

    try {
        // 1. 轻量同步“展开更多消息按钮 / 编辑态”，避免使用高开销的 .mes:has()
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

        // 2. 聊天时间戳前端无损精简（仅展示层缩写，停用 100% 还原）
        let scheduleScrollBottomSync = () => {};
        const setTimestampText = (ts, nextText) => {
            const textNodes = [];
            for (const node of ts.childNodes) {
                if (node.nodeType === Node.TEXT_NODE) textNodes.push(node);
            }
            const hasLeadingEl = Boolean(
                ts.firstElementChild &&
                    (!textNodes[0] || ts.firstElementChild.compareDocumentPosition(textNodes[0]) & Node.DOCUMENT_POSITION_FOLLOWING)
            );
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
            scheduleScrollBottomSync();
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

        // 3. 默认问号头像 -> Apple 通讯录首字徽章（聊天区 + 用户设定管理抽屉）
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

        syncDefaultAvatars();
        onCleanup(() => {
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

        // 4. 保护角色卡自绘透明 iframe（CSS 默认 color-scheme: normal 防首帧白闪与 sandbox 失效，仅对显式声明深浅色的同源 iframe 放行）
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
            if (e.target instanceof Element && e.target.tagName === 'IFRAME' && e.target.matches(IFRAME_SELECTOR)) {
                markIframe(e.target);
            }
        };

        doc.addEventListener('load', onIframeLoad, true);
        doc.querySelectorAll(IFRAME_SELECTOR).forEach(markIframe);
        onCleanup(() => {
            doc.removeEventListener('load', onIframeLoad, true);
            doc.querySelectorAll('iframe[data-virgo-scheme-declared]').forEach((el) =>
                el.removeAttribute('data-virgo-scheme-declared')
            );
        });

        // 5. 长对话智能「回底 ↓」微胶囊（仅监听 #chat passive scroll + rAF 节流，零流式开销）
        const root = doc.documentElement;
        const scrollBottomBtn = doc.createElement('div');
        scrollBottomBtn.id = 'virgo-scroll-bottom-btn';
        scrollBottomBtn.className = 'virgo-scroll-bottom-btn interactable';
        scrollBottomBtn.setAttribute('role', 'button');
        scrollBottomBtn.tabIndex = -1;
        scrollBottomBtn.setAttribute('aria-hidden', 'true');
        scrollBottomBtn.title = '回到底部';
        scrollBottomBtn.setAttribute('aria-label', '回到底部');
        scrollBottomBtn.innerHTML =
            '<i class="fa-solid fa-arrow-down" aria-hidden="true"></i>' +
            '<span class="virgo-scroll-bottom-dot" aria-hidden="true"></span>';

        let scrollBottomVisible = false;
        let scrollBottomRaf = 0;
        let scrollBoundChat = null;
        let lastFirstMes = null;

        const setScrollBottomVisible = (next) => {
            const flag = Boolean(next);
            if (scrollBottomVisible === flag) return;
            scrollBottomVisible = flag;
            scrollBottomBtn.classList.toggle('virgo-visible', flag);
            if (flag) {
                scrollBottomBtn.removeAttribute('aria-hidden');
                scrollBottomBtn.tabIndex = 0;
            } else {
                if (doc.activeElement === scrollBottomBtn) {
                    try { scrollBottomBtn.blur(); } catch {}
                }
                scrollBottomBtn.setAttribute('aria-hidden', 'true');
                scrollBottomBtn.tabIndex = -1;
            }
        };

        const ensureScrollBottomMounted = () => {
            const sheld = doc.getElementById('sheld');
            if (sheld) {
                doc.querySelectorAll('#virgo-scroll-bottom-btn').forEach((el) => {
                    if (el !== scrollBottomBtn) el.remove();
                });
                if (scrollBottomBtn.parentElement !== sheld) {
                    sheld.appendChild(scrollBottomBtn);
                }
            }
            const chat = doc.getElementById('chat');
            if (chat !== scrollBoundChat) {
                if (scrollBoundChat) {
                    scrollBoundChat.removeEventListener('scroll', scheduleScrollBottomSync);
                }
                scrollBoundChat = chat;
                lastFirstMes = null;
                if (chat) {
                    chat.addEventListener('scroll', scheduleScrollBottomSync, { passive: true });
                }
            }
            return chat;
        };

        const syncScrollBottom = () => {
            scrollBottomRaf = 0;
            if (!active) return;
            const chat = ensureScrollBottomMounted();
            if (!chat || root.getAttribute('data-virgo-welcome') === '1' || chat.clientHeight <= 0) {
                lastFirstMes = null;
                setScrollBottomVisible(false);
                return;
            }
            const firstMes = chat.querySelector(':scope > .mes');
            const chatChanged = firstMes !== lastFirstMes;
            lastFirstMes = firstMes;
            const distFromBottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight;
            const nextVisible = (chatChanged || !scrollBottomVisible)
                ? distFromBottom > SCROLL_BOTTOM_SHOW_PX
                : distFromBottom > SCROLL_BOTTOM_HIDE_PX;
            setScrollBottomVisible(nextVisible);
        };

        scheduleScrollBottomSync = () => {
            if (!active || scrollBottomRaf) return;
            scrollBottomRaf = window.requestAnimationFrame(syncScrollBottom);
        };

        const scrollChatToBottom = () => {
            const chat = doc.getElementById('chat');
            if (!chat) return;
            const reduced = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
            const targetTop = Math.max(0, chat.scrollHeight - chat.clientHeight);
            if (typeof chat.scrollTo === 'function') {
                chat.scrollTo({ top: targetTop, behavior: reduced ? 'auto' : 'smooth' });
            } else {
                chat.scrollTop = targetTop;
            }
            if (reduced || targetTop - chat.scrollTop <= SCROLL_BOTTOM_HIDE_PX) {
                scheduleScrollBottomSync();
            }
        };

        const onScrollBottomClick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            scrollChatToBottom();
        };
        const onScrollBottomKeyDown = (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                scrollChatToBottom();
            }
        };

        scrollBottomBtn.addEventListener('click', onScrollBottomClick);
        scrollBottomBtn.addEventListener('keydown', onScrollBottomKeyDown);
        window.addEventListener('resize', scheduleScrollBottomSync, { passive: true });
        syncScrollBottom();

        onCleanup(() => {
            if (scrollBottomRaf) {
                window.cancelAnimationFrame(scrollBottomRaf);
                scrollBottomRaf = 0;
            }
            if (scrollBoundChat) {
                scrollBoundChat.removeEventListener('scroll', scheduleScrollBottomSync);
                scrollBoundChat = null;
            }
            window.removeEventListener('resize', scheduleScrollBottomSync);
            scrollBottomBtn.removeEventListener('click', onScrollBottomClick);
            scrollBottomBtn.removeEventListener('keydown', onScrollBottomKeyDown);
            scrollBottomBtn.remove();
            scrollBottomVisible = false;
            lastFirstMes = null;
        });

        return {
            destroy,
            syncTimestamps: scheduleTimestampSync,
            syncDefaultAvatars: scheduleDefaultAvatarsSync,
            refresh: () => {
                scheduleTimestampSync();
                scheduleDefaultAvatarsSync(true);
                scheduleScrollBottomSync();
            }
        };
    } catch (err) {
        destroy();
        throw err;
    }
}
