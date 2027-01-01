/*
 * Virgo UI — 聊天楼层交互与阅读层辅助模块
 * 职责：
 * 1. 零 `:has()` 轻量同步聊天楼层操作态（展开更多按钮 / 正文及思维链编辑态 `.virgo-mes-actions-open`）。
 * 2. 聊天时间戳前端无损精简（当天 HH:MM / 昨天 HH:MM / 同年 MM/DD HH:MM / 跨年 YYYY/MM/DD HH:MM，
 *    保留原完整时间与 API/模型 title 悬停提示，仅浅层观察 `#chat` 直接子节点零流式开销）。
 * 3. 默认问号头像 -> Apple 通讯录首字徽章（聊天区 + 用户设定管理抽屉，默认路径 + 16×16 灰度指纹双保险，零自定义头像误伤）。
 * 4. 保护角色卡自绘透明 iframe（CSS 默认 color-scheme: normal 防首帧白闪与 sandbox 失效，仅对显式声明深浅色的同源 iframe 放行）。
 * 5. 长对话智能「回底 ↓」微胶囊与长按拖拽快滑（仅监听 `#chat` passive scroll + rAF 节流，零流式开销；距底 > 420px 浮出，短按平滑回底，长按 240ms 相对位移快滑 + 3px 右缘进度微轨与当前楼层微标）。
 */

const MES_ACTION_TRIGGER_SEL =
    '.extraMesButtonsHint, .mes_edit, .mes_edit_done, .mes_edit_cancel, .mes_reasoning_edit, .mes_reasoning_edit_done, .mes_reasoning_edit_cancel';
const MES_ACTION_OPEN_SEL = '.extraMesButtons.visible, .edit_textarea, .reasoning_edit_textarea';
const IFRAME_SELECTOR = '#chat .mes iframe';
const SCROLL_BOTTOM_SHOW_PX = 420;
const SCROLL_BOTTOM_HIDE_PX = 120;
const SCRUB_HOLD_MS = 240;
const SCRUB_CANCEL_MOVE_PX = 10;
const SCRUB_FINE_KNEE_PX = 44;
const SCRUB_CLICK_SUPPRESS_MS = 450;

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
const DEFAULT_USER_STATIC_RE = /(?:^|\/)img\/user-default\.png(?:$|[?#])/i;
const DEFAULT_AI_STATIC_RE = /(?:^|\/)img\/ai4\.png(?:$|[?#])/i;
const BLANK_DATA_GIF_RE = /^data:image\/gif;base64,/i;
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
    return parseDateText(rawText);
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

function mapScrubDelta(absDy, dirRate, refSpan) {
    if (absDy <= 0 || dirRate <= 0) return 0;
    const r0 = dirRate <= 4 ? dirRate : Math.min(dirRate, 4 + Math.log2(dirRate / 4) * 1.2);
    const knee = Math.min(SCRUB_FINE_KNEE_PX, Math.max(16, refSpan * 0.4));
    if (dirRate <= r0 + 0.001 || refSpan <= knee + 10) {
        return absDy * dirRate;
    }
    const r1 = Math.max(dirRate, (dirRate * refSpan - 0.5 * r0 * knee) / (refSpan - 0.5 * knee));
    if (absDy <= knee) {
        return r0 * absDy + ((r1 - r0) / (2 * knee)) * absDy * absDy;
    }
    return 0.5 * (r0 + r1) * knee + r1 * (absDy - knee);
}

function formatFloorLabel(mesEl, fallbackIdx) {
    const rawId = mesEl?.getAttribute?.('mesid');
    if (rawId !== null && rawId !== undefined && /^\d+$/.test(rawId.trim())) {
        return `#${rawId.trim()}`;
    }
    return `#${fallbackIdx}`;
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
        let chatObserver = null;
        let observedChatEl = null;
        let tsFullScan = true;
        let avatarFullScan = true;
        const pendingTsMes = new Set();
        const pendingAvatarMes = new Set();

        const collectMesFromNodes = (nodes, targetSet) => {
            for (const n of nodes) {
                if (!(n instanceof Element)) continue;
                if (n.classList.contains('mes')) targetSet.add(n);
                else if (n.childElementCount > 0) n.querySelectorAll('.mes').forEach((m) => targetSet.add(m));
            }
        };

        const ensureChatObserver = (chat) => {
            if (!chat || chat === observedChatEl) return;
            chatObserver?.disconnect();
            chatObserver = new MutationObserver((mutations) => {
                let hasAddedMes = false;
                for (const m of mutations) {
                    if (m.addedNodes.length > 0) {
                        const prevTs = pendingTsMes.size;
                        collectMesFromNodes(m.addedNodes, pendingTsMes);
                        collectMesFromNodes(m.addedNodes, pendingAvatarMes);
                        if (pendingTsMes.size > prevTs) hasAddedMes = true;
                    }
                    if (m.removedNodes.length > 0) {
                        tsFullScan = true;
                        avatarFullScan = true;
                    }
                }
                if (hasAddedMes || tsFullScan) scheduleTimestampSync(false);
                if (hasAddedMes || avatarFullScan) scheduleDefaultAvatarsSync(false);
            });
            chatObserver.observe(chat, { childList: true });
            observedChatEl = chat;
        };

        const syncTimestamps = () => {
            tsSyncRaf = 0;
            if (!active) return;
            const chat = doc.getElementById('chat');
            if (!chat) return;
            ensureChatObserver(chat);
            const now = new Date();
            const dayKey = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
            if (!tsFullScan && pendingTsMes.size > 0) {
                pendingTsMes.forEach((mes) => {
                    if (mes.isConnected) mes.querySelectorAll('.timestamp').forEach((ts) => formatTimestampEl(ts, now, dayKey));
                });
            } else {
                chat.querySelectorAll('.mes .timestamp').forEach((ts) => formatTimestampEl(ts, now, dayKey));
            }
            tsFullScan = false;
            pendingTsMes.clear();
            scheduleScrollBottomSync();
        };

        const scheduleTimestampSync = (full = true) => {
            if (!active) return;
            if (full) tsFullScan = true;
            if (tsSyncRaf) return;
            tsSyncRaf = window.requestAnimationFrame(syncTimestamps);
        };

        syncTimestamps();
        onCleanup(() => {
            if (tsSyncRaf) { window.cancelAnimationFrame(tsSyncRaf); tsSyncRaf = 0; }
            chatObserver?.disconnect();
            chatObserver = null;
            observedChatEl = null;
            pendingTsMes.clear();
            pendingAvatarMes.clear();
            restoreTimestamps();
        });

        // 3. 默认问号头像 -> Apple 通讯录首字徽章（聊天区 + 用户设定管理抽屉）
        // - 文件名快路径仅限只读内置静态图（img/user-default.png / img/ai4.png），用户目录/缩略图即使名为 user-default.png 也一律走真实像素指纹，防原地覆写换图被误杀；
        // - #user_avatar_block 按 <img> 实例（WeakMap）独立实测缓存并单向权威同步至 #chat，杜绝 #chat 旧解码帧污染人设列表；
        // - 捕获阶段 load/error + 跳过 1×1 懒加载占位图 + #user_avatar_block src 属性观察，根治首开抽屉与换图失联且零流式开销。
        const chatAvatarCache = new Map();
        const personaImgFpCache = new WeakMap();
        const loadedChatImgs = new WeakSet();
        let fpEpoch = 0;
        let fpCanvas = null;
        let fpCtx = null;
        let avatarSyncRaf = 0;
        let avatarSyncInvalidate = false;
        let personaAvatarObserver = null;
        let observedPersonaBlock = null;

        const matchesUserDefaultFingerprint = (img) => {
            if (!img.complete || img.naturalWidth <= 1 || img.naturalHeight <= 1) return null;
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

        const resolveAvatarImgSrc = (img) => {
            const rawSrc = (img.getAttribute('src') || '').trim();
            const src = rawSrc ? (img.complete && img.currentSrc ? img.currentSrc : (img.src || rawSrc)) : '';
            return { rawSrc, src };
        };

        const getPendingLazySrc = (img) => {
            const lazy = (img.dataset?.baiBaiToolkitLazyAvatarSrc || img.dataset?.src || '').trim();
            if (!lazy) return '';
            try {
                return new URL(lazy, doc.baseURI).href;
            } catch {
                return lazy;
            }
        };

        const isPlaceholderAvatarImg = (img, rawSrc, src) => (
            !src ||
            BLANK_DATA_GIF_RE.test(rawSrc) ||
            BLANK_DATA_GIF_RE.test(src) ||
            (img.complete && img.naturalWidth <= 1 && img.naturalHeight <= 1)
        );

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

        const inspectAvatarEl = (avatarEl, nameText, role, pendingReloadSrcs = null, source = 'chat') => {
            if (!(avatarEl instanceof HTMLElement)) return;
            const img = avatarEl.querySelector(':scope > img');
            if (!(img instanceof HTMLImageElement)) {
                clearAvatarMonogram(avatarEl);
                return;
            }
            const { rawSrc, src } = resolveAvatarImgSrc(img);

            // 快路径 1：仅匹配只读静态内置默认图（img/user-default.png 与 img/ai4.png）
            if (src && DEFAULT_USER_STATIC_RE.test(src)) {
                applyAvatarMonogram(avatarEl, nameText, role === 'ai' ? 'ai' : 'user');
                return;
            }
            if (role === 'ai') {
                if (src && DEFAULT_AI_STATIC_RE.test(src)) {
                    applyAvatarMonogram(avatarEl, nameText, 'ai');
                    return;
                }
                if (isPlaceholderAvatarImg(img, rawSrc, src)) {
                    const lazySrc = getPendingLazySrc(img);
                    if (lazySrc && DEFAULT_AI_STATIC_RE.test(lazySrc)) {
                        applyAvatarMonogram(avatarEl, nameText, 'ai');
                        return;
                    }
                }
                clearAvatarMonogram(avatarEl);
                return;
            }

            // 跳过空 src / 1×1 懒加载占位图（不跑指纹、不污染缓存、绝不阻断正文区已加载头像，等待真实头像 load 接管）
            if (isPlaceholderAvatarImg(img, rawSrc, src)) {
                const lazySrc = getPendingLazySrc(img);
                if (lazySrc && DEFAULT_USER_STATIC_RE.test(lazySrc)) {
                    applyAvatarMonogram(avatarEl, nameText, 'user');
                    return;
                }
                clearAvatarMonogram(avatarEl);
                return;
            }

            // 人设管理抽屉：按 <img> 实例独立实测，绝不盲信 #chat 的共享缓存；实测结果单向权威同步给 #chat
            if (source === 'persona') {
                const cached = personaImgFpCache.get(img);
                if (
                    cached &&
                    cached.epoch === fpEpoch &&
                    cached.src === src &&
                    cached.w === img.naturalWidth &&
                    cached.h === img.naturalHeight &&
                    cached.w > 1 &&
                    cached.h > 1
                ) {
                    chatAvatarCache.set(src, cached.matched);
                    if (cached.matched) applyAvatarMonogram(avatarEl, nameText, 'user');
                    else clearAvatarMonogram(avatarEl);
                    return;
                }
                const matched = matchesUserDefaultFingerprint(img);
                if (matched === null) {
                    clearAvatarMonogram(avatarEl);
                    pendingReloadSrcs?.add(src);
                    return;
                }
                personaImgFpCache.set(img, {
                    epoch: fpEpoch,
                    src,
                    w: img.naturalWidth,
                    h: img.naturalHeight,
                    matched
                });
                chatAvatarCache.set(src, matched);
                if (matched) applyAvatarMonogram(avatarEl, nameText, 'user');
                else clearAvatarMonogram(avatarEl);
                return;
            }

            // 聊天区：若人设列表里同名 src 正在重载/懒加载，先跳过指纹采样，防旧解码帧投毒缓存
            if (pendingReloadSrcs?.has(src)) {
                clearAvatarMonogram(avatarEl);
                return;
            }

            // 快路径 2：命中聊天区缓存结果（整场对话同人设仅算一次指纹）
            if (chatAvatarCache.has(src)) {
                if (chatAvatarCache.get(src)) applyAvatarMonogram(avatarEl, nameText, 'user');
                else clearAvatarMonogram(avatarEl);
                return;
            }

            // 仅对已解码完成的同源用户图做 16×16 灰度指纹判定
            const matched = matchesUserDefaultFingerprint(img);
            if (matched === null) {
                clearAvatarMonogram(avatarEl);
                pendingReloadSrcs?.add(src);
                return;
            }
            chatAvatarCache.set(src, matched);
            if (matched) applyAvatarMonogram(avatarEl, nameText, 'user');
            else clearAvatarMonogram(avatarEl);
        };

        const syncDefaultAvatars = () => {
            avatarSyncRaf = 0;
            if (!active) return;
            if (avatarSyncInvalidate) {
                fpEpoch++;
                chatAvatarCache.clear();
                avatarSyncInvalidate = false;
            }

            const pendingReloadSrcs = new Set();

            // 先扫 #user_avatar_block 再扫 #chat：人设抽屉实测结果单向权威同步给 #chat，防 #chat 旧解码帧反杀
            const personaBlock = doc.getElementById('user_avatar_block');
            if (personaBlock) {
                if (personaBlock !== observedPersonaBlock) {
                    personaAvatarObserver?.disconnect();
                    personaAvatarObserver = new MutationObserver((mutations) => {
                        let hasStructuralChange = false;
                        let hasSrcChange = false;
                        for (const m of mutations) {
                            if (m.type === 'childList') {
                                hasStructuralChange = true;
                                break;
                            }
                            if (m.type === 'attributes' && m.target instanceof HTMLImageElement) {
                                personaImgFpCache.delete(m.target);
                                hasSrcChange = true;
                            }
                        }
                        if (hasStructuralChange) scheduleDefaultAvatarsSync(true);
                        else if (hasSrcChange) scheduleDefaultAvatarsSync(false);
                    });
                    personaAvatarObserver.observe(personaBlock, {
                        childList: true,
                        subtree: true,
                        attributes: true,
                        attributeFilter: ['src']
                    });
                    observedPersonaBlock = personaBlock;
                }
                // 仅当人设管理抽屉实际可见时才记录正在加载中的同源 URL，避免关闭态抽屉内未加载的懒图/loading="lazy" 长期阻断正文区转徽章
                const personaPending = personaBlock.getClientRects().length > 0 ? pendingReloadSrcs : null;
                personaBlock.querySelectorAll('.avatar-container').forEach((card) => {
                    const avatarEl = card.querySelector('.avatar');
                    if (!avatarEl) return;
                    const nameText = card.querySelector('.ch_name')?.textContent || '';
                    inspectAvatarEl(avatarEl, nameText, 'user', personaPending, 'persona');
                });
            }

            const chat = doc.getElementById('chat');
            if (chat) {
                ensureChatObserver(chat);
                const targets = !avatarFullScan && pendingAvatarMes.size > 0
                    ? Array.from(pendingAvatarMes).filter((m) => m.isConnected && !m.classList.contains('smallSysMes'))
                    : chat.querySelectorAll('.mes:not(.smallSysMes)');
                targets.forEach((mes) => {
                    const avatarEl = mes.querySelector('.mesAvatarWrapper > .avatar');
                    if (!avatarEl) return;
                    const isUser = mes.getAttribute('is_user') === 'true';
                    const nameText = mes.querySelector('.name_text')?.textContent || mes.getAttribute('ch_name') || '';
                    inspectAvatarEl(avatarEl, nameText, isUser ? 'user' : 'ai', pendingReloadSrcs, 'chat');
                });
                avatarFullScan = false;
                pendingAvatarMes.clear();
            }
        };

        const scheduleDefaultAvatarsSync = (invalidate = false) => {
            if (!active) return;
            if (invalidate) { avatarSyncInvalidate = true; avatarFullScan = true; }
            if (avatarSyncRaf) return;
            avatarSyncRaf = window.requestAnimationFrame(syncDefaultAvatars);
        };

        // 捕获阶段实时接管人设列表与聊天区的 <img> load / error（零流式开销、支持所有懒加载插件与原地换图）
        const handleAvatarImgEvent = (e, isError) => {
            if (!active) return;
            const img = e.target;
            if (!(img instanceof HTMLImageElement)) return;
            const avatarEl = img.parentElement;
            if (!(avatarEl instanceof HTMLElement) || !avatarEl.classList.contains('avatar')) return;

            const personaCard = avatarEl.closest('#user_avatar_block .avatar-container');
            if (personaCard) {
                const { rawSrc, src } = resolveAvatarImgSrc(img);
                personaImgFpCache.delete(img);
                if (isError) {
                    if (src) chatAvatarCache.delete(src);
                    clearAvatarMonogram(avatarEl);
                    return;
                }
                if (isPlaceholderAvatarImg(img, rawSrc, src)) return;
                if (src) chatAvatarCache.delete(src);
                const nameText = personaCard.querySelector('.ch_name')?.textContent || '';
                inspectAvatarEl(avatarEl, nameText, 'user', null, 'persona');
                if (doc.getElementById('chat')) scheduleDefaultAvatarsSync(false);
                return;
            }

            const wrapper = avatarEl.parentElement;
            if (!(wrapper instanceof HTMLElement) || !wrapper.classList.contains('mesAvatarWrapper')) return;
            const mes = wrapper.closest('#chat .mes:not(.smallSysMes)');
            if (!mes) return;

            const { rawSrc, src } = resolveAvatarImgSrc(img);
            if (isError) {
                if (src) chatAvatarCache.delete(src);
                clearAvatarMonogram(avatarEl);
                return;
            }
            if (isPlaceholderAvatarImg(img, rawSrc, src)) return;
            const isUser = mes.getAttribute('is_user') === 'true';
            if (isUser) {
                if (loadedChatImgs.has(img)) {
                    if (src) chatAvatarCache.delete(src);
                } else {
                    loadedChatImgs.add(img);
                }
            }
            const nameText = mes.querySelector('.name_text')?.textContent || mes.getAttribute('ch_name') || '';
            inspectAvatarEl(avatarEl, nameText, isUser ? 'user' : 'ai', null, 'chat');
        };

        const onAvatarImgLoad = (e) => handleAvatarImgEvent(e, false);
        const onAvatarImgError = (e) => handleAvatarImgEvent(e, true);
        doc.addEventListener('load', onAvatarImgLoad, true);
        doc.addEventListener('error', onAvatarImgError, true);

        syncDefaultAvatars();
        onCleanup(() => {
            doc.removeEventListener('load', onAvatarImgLoad, true);
            doc.removeEventListener('error', onAvatarImgError, true);
            if (avatarSyncRaf) {
                window.cancelAnimationFrame(avatarSyncRaf);
                avatarSyncRaf = 0;
            }
            personaAvatarObserver?.disconnect();
            personaAvatarObserver = null;
            observedPersonaBlock = null;
            fpEpoch++;
            chatAvatarCache.clear();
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

        // 5. 长对话智能「回底 ↓」微胶囊 + 长按拖拽快滑（仅监听 #chat passive scroll + rAF 节流，零流式开销）
        const root = doc.documentElement;
        const scrollBottomBtn = doc.createElement('div');
        scrollBottomBtn.id = 'virgo-scroll-bottom-btn';
        scrollBottomBtn.className = 'virgo-scroll-bottom-btn interactable';
        scrollBottomBtn.setAttribute('role', 'button');
        scrollBottomBtn.tabIndex = -1;
        scrollBottomBtn.setAttribute('aria-hidden', 'true');
        scrollBottomBtn.title = '回到底部 · 长按上下拖动快滑';
        scrollBottomBtn.setAttribute('aria-label', '回到底部');
        scrollBottomBtn.innerHTML =
            '<i class="fa-solid fa-arrow-down" aria-hidden="true"></i>' +
            '<span class="virgo-scroll-bottom-dot" aria-hidden="true"></span>';

        const scrubHud = doc.createElement('div');
        scrubHud.id = 'virgo-scrub-hud';
        scrubHud.className = 'virgo-scrub-hud';
        scrubHud.setAttribute('aria-hidden', 'true');
        scrubHud.innerHTML =
            '<div class="virgo-scrub-rail"><div class="virgo-scrub-thumb"></div></div>' +
            '<div class="virgo-scrub-badge"></div>';
        const scrubRailEl = scrubHud.querySelector('.virgo-scrub-rail');
        const scrubThumbEl = scrubHud.querySelector('.virgo-scrub-thumb');
        const scrubBadgeEl = scrubHud.querySelector('.virgo-scrub-badge');

        let scrollBottomVisible = false;
        let scrollBottomRaf = 0;
        let scrollBoundChat = null;
        let lastFirstMes = null;

        const scrub = {
            pointerId: null,
            active: false,
            hasCapture: false,
            listenersBound: false,
            holdTimer: 0,
            frameRaf: 0,
            downX: 0,
            downY: 0,
            lastY: 0,
            pendingY: 0,
            anchorY: 0,
            anchorScrollTop: 0,
            upRate: 2,
            downRate: 2,
            upRefSpan: 320,
            downRefSpan: 140,
            mesList: [],
            lastBadgeText: '',
            lastEndAt: 0,
            suppressClickUntil: 0
        };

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
                doc.querySelectorAll('#virgo-scrub-hud').forEach((el) => {
                    if (el !== scrubHud) el.remove();
                });
                if (scrollBottomBtn.parentElement !== sheld) {
                    sheld.appendChild(scrollBottomBtn);
                }
                if (scrubHud.parentElement !== sheld) {
                    sheld.appendChild(scrubHud);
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

        const syncScrubRailAvoidance = () => {
            const railHandle = doc.getElementById('virgo-rail-handle');
            const avoidRail = Boolean(
                railHandle &&
                railHandle.isConnected &&
                railHandle.classList.contains('is-right') &&
                !railHandle.classList.contains('is-open') &&
                !railHandle.classList.contains('is-picking') &&
                railHandle.offsetWidth > 0
            );
            if (avoidRail) scrubHud.setAttribute('data-avoid-rail', '1');
            else scrubHud.removeAttribute('data-avoid-rail');
        };

        const resolveCurrentFloorLabel = (chat, scrollTop, maxScroll, progress) => {
            if (
                scrub.mesList.length > 0 &&
                (!scrub.mesList[0].isConnected || !scrub.mesList[scrub.mesList.length - 1].isConnected)
            ) {
                scrub.mesList = Array.from(chat.querySelectorAll(':scope > .mes:not(.displayNone):not([hidden])'));
            }
            let mesList = scrub.mesList;
            let count = mesList.length;
            if (count === 0) return `${Math.round(progress * 100)}%`;
            if (count === 1 || scrollTop <= 2) return formatFloorLabel(mesList[0], 0);
            if (maxScroll - scrollTop <= 2) return formatFloorLabel(mesList[count - 1], count - 1);

            const chatRect = chat.getBoundingClientRect();
            const ch = Math.max(1, chatRect.height);
            const bottomBlend = Math.max(0, Math.min(1, 1 - (maxScroll - scrollTop) / ch));
            const probeY = chatRect.top + Math.min(88, ch * 0.18) + bottomBlend * (ch * 0.62);

            const search = (list) => {
                let lo = 0;
                let hi = list.length - 1;
                let best = 0;
                while (lo <= hi) {
                    const mid = (lo + hi) >> 1;
                    const node = list[mid];
                    if (!node.isConnected) return -1;
                    const top = node.getBoundingClientRect().top;
                    if (top <= probeY) {
                        best = mid;
                        lo = mid + 1;
                    } else {
                        hi = mid - 1;
                    }
                }
                return best;
            };

            let best = search(mesList);
            if (best < 0) {
                scrub.mesList = Array.from(chat.querySelectorAll(':scope > .mes:not(.displayNone):not([hidden])'));
                mesList = scrub.mesList;
                count = mesList.length;
                if (count === 0) return `${Math.round(progress * 100)}%`;
                best = Math.max(0, search(mesList));
            }
            return formatFloorLabel(mesList[best], best);
        };

        const updateScrubHud = (chat, scrollTop, maxScroll) => {
            const progress = maxScroll > 0 ? Math.max(0, Math.min(1, scrollTop / maxScroll)) : 0;
            // 读阶段与写阶段严格分离，避免拖拽每帧触发多次强制同步重排
            const actualRailH = scrubRailEl?.clientHeight || 0;
            const railH = actualRailH > 0 ? actualRailH : 240;
            const visibleRatio = chat.scrollHeight > 0 ? chat.clientHeight / chat.scrollHeight : 0.25;
            const label = scrubBadgeEl ? resolveCurrentFloorLabel(chat, scrollTop, maxScroll, progress) : '';
            const badgeH = scrubBadgeEl ? (scrub.badgeH || (scrub.badgeH = scrubBadgeEl.offsetHeight || 24)) : 24;

            const maxThumbH = Math.max(16, Math.min(64, Math.floor(railH * 0.55)));
            const thumbH = Math.round(Math.max(16, Math.min(maxThumbH, railH * visibleRatio)));
            const thumbY = Math.round(progress * Math.max(0, railH - thumbH));
            if (scrubThumbEl) {
                scrubThumbEl.style.height = `${thumbH}px`;
                scrubThumbEl.style.transform = `translate3d(0, ${thumbY}px, 0)`;
            }
            if (scrubBadgeEl) {
                if (scrub.lastBadgeText !== label) {
                    scrub.lastBadgeText = label;
                    scrubBadgeEl.textContent = label;
                }
                const badgeY = Math.round(Math.max(0, Math.min(railH - badgeH, thumbY + (thumbH - badgeH) / 2)));
                scrubBadgeEl.style.transform = `translate3d(0, ${badgeY}px, 0)`;
            }
        };

        const flushScrubFrame = () => {
            if (scrub.frameRaf) {
                window.cancelAnimationFrame(scrub.frameRaf);
                scrub.frameRaf = 0;
            }
            if (!active || !scrub.active) return;
            const chat = doc.getElementById('chat');
            if (!chat || root.getAttribute('data-virgo-welcome') === '1' || chat.clientHeight <= 0) {
                endScrub(false);
                return;
            }
            const liveMaxScroll = Math.max(0, chat.scrollHeight - chat.clientHeight);
            const dy = scrub.pendingY - scrub.anchorY;
            let deltaScroll = 0;
            if (dy < 0) {
                deltaScroll = -mapScrubDelta(-dy, scrub.upRate, scrub.upRefSpan);
            } else if (dy > 0) {
                deltaScroll = mapScrubDelta(dy, scrub.downRate, scrub.downRefSpan);
            }
            const targetTop = Math.max(0, Math.min(liveMaxScroll, Math.round(scrub.anchorScrollTop + deltaScroll)));
            if (Math.abs(chat.scrollTop - targetTop) >= 1) {
                chat.scrollTop = targetTop;
            }
            updateScrubHud(chat, chat.scrollTop, liveMaxScroll);
        };

        const onScrubTouchMove = (e) => {
            if (scrub.active && e.cancelable) {
                e.preventDefault();
            }
        };

        const onScrubSelectStart = (e) => {
            if (scrub.active) e.preventDefault();
        };

        const onScrubContextMenu = (e) => {
            if (scrub.pointerId !== null || scrub.active) {
                e.preventDefault();
            }
        };

        const onScrubKeyDown = (e) => {
            if (e.key === 'Escape' && (scrub.active || scrub.pointerId !== null)) {
                e.preventDefault();
                e.stopPropagation();
                endScrub(scrub.active);
            }
        };

        const onScrubInterrupt = () => {
            if (scrub.pointerId !== null || scrub.active) {
                endScrub(scrub.active);
            }
        };

        const onScrubVisibilityChange = () => {
            if (doc.hidden && (scrub.pointerId !== null || scrub.active)) {
                endScrub(scrub.active);
            }
        };

        const onScrubPointerMove = (e) => {
            if (scrub.pointerId === null || e.pointerId !== scrub.pointerId) return;
            if (e.isTrusted && e.pointerType === 'mouse' && typeof e.buttons === 'number' && (e.buttons & 1) === 0) {
                endScrub(scrub.active);
                return;
            }
            scrub.lastY = e.clientY;
            if (!scrub.active) {
                if (Math.hypot(e.clientX - scrub.downX, e.clientY - scrub.downY) > SCRUB_CANCEL_MOVE_PX) {
                    endScrub(false);
                }
                return;
            }
            if (e.cancelable) e.preventDefault();
            scrub.pendingY = e.clientY;
            if (!scrub.frameRaf) {
                scrub.frameRaf = window.requestAnimationFrame(flushScrubFrame);
            }
        };

        const onScrubPointerEnd = (e) => {
            if (scrub.pointerId === null || e.pointerId !== scrub.pointerId) return;
            if (scrub.active) {
                scrub.pendingY = e.clientY;
                flushScrubFrame();
                if (e.cancelable) e.preventDefault();
                endScrub(true);
            } else {
                endScrub(false);
            }
        };

        const onScrubPointerCancel = (e) => {
            if (scrub.pointerId === null || e.pointerId !== scrub.pointerId) return;
            endScrub(scrub.active);
        };

        const onScrubLostCapture = (e) => {
            if (scrub.active && scrub.hasCapture && (scrub.pointerId === null || e.pointerId === scrub.pointerId)) {
                endScrub(true);
            }
        };

        const attachScrubListeners = () => {
            if (scrub.listenersBound) return;
            scrub.listenersBound = true;
            window.addEventListener('pointermove', onScrubPointerMove);
            window.addEventListener('pointerup', onScrubPointerEnd);
            window.addEventListener('pointercancel', onScrubPointerCancel);
            window.addEventListener('blur', onScrubInterrupt);
            window.addEventListener('touchmove', onScrubTouchMove, { passive: false });
            scrollBottomBtn.addEventListener('lostpointercapture', onScrubLostCapture);
            doc.addEventListener('keydown', onScrubKeyDown, true);
            doc.addEventListener('selectstart', onScrubSelectStart);
            doc.addEventListener('contextmenu', onScrubContextMenu, true);
            doc.addEventListener('visibilitychange', onScrubVisibilityChange);
        };

        const detachScrubListeners = () => {
            if (!scrub.listenersBound) return;
            scrub.listenersBound = false;
            window.removeEventListener('pointermove', onScrubPointerMove);
            window.removeEventListener('pointerup', onScrubPointerEnd);
            window.removeEventListener('pointercancel', onScrubPointerCancel);
            window.removeEventListener('blur', onScrubInterrupt);
            window.removeEventListener('touchmove', onScrubTouchMove);
            scrollBottomBtn.removeEventListener('lostpointercapture', onScrubLostCapture);
            doc.removeEventListener('keydown', onScrubKeyDown, true);
            doc.removeEventListener('selectstart', onScrubSelectStart);
            doc.removeEventListener('contextmenu', onScrubContextMenu, true);
            doc.removeEventListener('visibilitychange', onScrubVisibilityChange);
        };

        function endScrub(wasScrubbing) {
            if (scrub.holdTimer) {
                window.clearTimeout(scrub.holdTimer);
                scrub.holdTimer = 0;
            }
            if (scrub.frameRaf) {
                window.cancelAnimationFrame(scrub.frameRaf);
                scrub.frameRaf = 0;
            }
            const pid = scrub.pointerId;
            const hadCapture = scrub.hasCapture;
            scrub.pointerId = null;
            scrub.hasCapture = false;
            scrub.active = false;
            scrub.mesList = [];
            scrub.lastBadgeText = '';

            detachScrubListeners();

            if (hadCapture && pid !== null) {
                try {
                    if (scrollBottomBtn.hasPointerCapture?.(pid)) {
                        scrollBottomBtn.releasePointerCapture(pid);
                    }
                } catch {}
            }

            root.removeAttribute('data-virgo-scrubbing');
            scrollBottomBtn.classList.remove('virgo-scrubbing');
            scrubHud.classList.remove('virgo-active');

            if (wasScrubbing) {
                const now = Date.now();
                scrub.lastEndAt = now;
                scrub.suppressClickUntil = now + SCRUB_CLICK_SUPPRESS_MS;
                scheduleScrollBottomSync();
            }
        }

        const activateScrub = () => {
            scrub.holdTimer = 0;
            if (!active || scrub.pointerId === null || !scrollBottomVisible) {
                endScrub(false);
                return;
            }
            const chat = doc.getElementById('chat');
            if (!chat || root.getAttribute('data-virgo-welcome') === '1' || chat.clientHeight <= 0) {
                endScrub(false);
                return;
            }
            const maxScroll = Math.max(0, chat.scrollHeight - chat.clientHeight);
            if (maxScroll <= 4) {
                endScrub(false);
                return;
            }

            scrub.active = true;
            scrub.anchorY = scrub.lastY;
            scrub.pendingY = scrub.lastY;
            scrub.anchorScrollTop = chat.scrollTop;
            scrub.lastBadgeText = '';
            scrub.badgeH = 0;
            scrub.mesList = Array.from(chat.querySelectorAll(':scope > .mes:not(.displayNone):not([hidden])'));

            syncScrubRailAvoidance();
            root.setAttribute('data-virgo-scrubbing', '1');
            scrollBottomBtn.classList.add('virgo-scrubbing');
            scrubHud.classList.add('virgo-active');

            const vh = (window.visualViewport?.height && window.visualViewport.height > 160)
                ? Math.min(window.innerHeight || window.visualViewport.height, window.visualViewport.height)
                : (window.innerHeight || 800);
            const railH = scrubRailEl?.clientHeight || Math.max(220, Math.round(vh * 0.52));
            const effectiveSpan = Math.max(200, Math.min(440, railH));
            const topSafe = (chat.getBoundingClientRect?.().top || 0) + 28;
            const upRoom = Math.max(140, scrub.anchorY - topSafe);
            const downRoom = Math.max(88, vh - 16 - scrub.anchorY);
            const baseRate = Math.max(1.8, maxScroll / effectiveSpan);
            const upNeeded = scrub.anchorScrollTop / Math.max(160, upRoom);
            const remainingDown = Math.max(0, maxScroll - scrub.anchorScrollTop);
            const downNeeded = remainingDown / Math.max(88, downRoom);

            scrub.upRefSpan = Math.min(effectiveSpan, Math.max(160, upRoom));
            scrub.downRefSpan = Math.min(effectiveSpan, Math.max(88, downRoom));
            scrub.upRate = Math.max(baseRate, Math.min(baseRate * 1.6, upNeeded));
            scrub.downRate = Math.max(baseRate, Math.min(baseRate * 2.4, downNeeded));

            try {
                if (typeof scrollBottomBtn.setPointerCapture === 'function') {
                    scrollBottomBtn.setPointerCapture(scrub.pointerId);
                    scrub.hasCapture = true;
                }
            } catch {
                scrub.hasCapture = false;
            }
            try {
                window.getSelection?.()?.removeAllRanges?.();
            } catch {}

            // 激活瞬间 0 跳动：不改动 chat.scrollTop，仅同步微轨滑块与当前楼层微标
            updateScrubHud(chat, scrub.anchorScrollTop, maxScroll);
        };

        const onScrollBottomPointerDown = (e) => {
            if (!active || !scrollBottomVisible) return;
            if (scrub.pointerId !== null) return;
            if (e.isPrimary === false) return;
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            if (root.getAttribute('data-virgo-welcome') === '1') return;

            if (Date.now() - scrub.lastEndAt > 80) {
                scrub.suppressClickUntil = 0;
            }

            scrub.pointerId = e.pointerId;
            scrub.active = false;
            scrub.hasCapture = false;
            scrub.downX = e.clientX;
            scrub.downY = e.clientY;
            scrub.lastY = e.clientY;
            scrub.pendingY = e.clientY;

            attachScrubListeners();
            scrub.holdTimer = window.setTimeout(activateScrub, SCRUB_HOLD_MS);
        };

        const onScrollBottomContextMenu = (e) => {
            e.preventDefault();
        };

        const onScrollBottomDragStart = (e) => {
            e.preventDefault();
        };

        const syncScrollBottom = () => {
            scrollBottomRaf = 0;
            if (!active) return;
            const chat = ensureScrollBottomMounted();
            if (!chat || root.getAttribute('data-virgo-welcome') === '1' || chat.clientHeight <= 0) {
                if (scrub.pointerId !== null || scrub.active) endScrub(false);
                lastFirstMes = null;
                setScrollBottomVisible(false);
                return;
            }
            if (scrub.active) {
                setScrollBottomVisible(true);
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
            if (scrub.active || Date.now() < scrub.suppressClickUntil) {
                e.stopImmediatePropagation?.();
                return;
            }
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
        scrollBottomBtn.addEventListener('pointerdown', onScrollBottomPointerDown);
        scrollBottomBtn.addEventListener('contextmenu', onScrollBottomContextMenu);
        scrollBottomBtn.addEventListener('dragstart', onScrollBottomDragStart);
        window.addEventListener('resize', scheduleScrollBottomSync, { passive: true });
        syncScrollBottom();

        onCleanup(() => {
            endScrub(false);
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
            scrollBottomBtn.removeEventListener('pointerdown', onScrollBottomPointerDown);
            scrollBottomBtn.removeEventListener('contextmenu', onScrollBottomContextMenu);
            scrollBottomBtn.removeEventListener('dragstart', onScrollBottomDragStart);
            scrollBottomBtn.remove();
            scrubHud.removeAttribute('data-avoid-rail');
            scrubHud.remove();
            root.removeAttribute('data-virgo-scrubbing');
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
