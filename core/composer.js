/*
 * Virgo UI — 底部通透悬浮输入舱 & 可折叠扩展胶囊栏模块
 * 职责：
 * 1. 在 `#leftSendForm` 原生两个按钮右侧追加「展开/收起扩展胶囊」按钮，默认收起并持久化到 localStorage。
 * 2. 自动识别 `#send_form` 中除 `#nonQRFormItems` 与 `#file_form` 外的 `#qr--bar` 及第三方扩展按钮容器（如 RUBY/双马尾/TRANS-AM），
 *    在不移动原生/插件 DOM 节点的前提下标记 `.virgo-ext-tray-item`，展开时统一排布为输入框上方的左对齐毛玻璃胶囊。
 * 3. 零 `:has()` 驱动：实时同步输入框聚焦态（晴空果蓝描边）与非空输入态（发送键按需亮蓝）。
 * 4. 通过 ResizeObserver 动态同步 `#chat` 底部缓冲留白 `--virgo-composer-pad`，让聊天内容在玻璃背后通透流动且不遮挡末句。
 */

const EXT_DOCK_STORAGE_KEY = 'virgo-ext-dock-open';
const IGNORED_SEND_FORM_IDS = new Set(['nonQRFormItems', 'file_form', 'options', 'extensionsMenu']);

function readPref(key, fallback = '0') {
    try {
        const val = window.localStorage.getItem(key);
        return val === null ? fallback : val;
    } catch {
        return fallback;
    }
}

function writePref(key, value) {
    try {
        window.localStorage.setItem(key, String(value));
    } catch {}
}

function isTrayCandidate(el) {
    if (!(el instanceof HTMLElement)) return false;
    if (IGNORED_SEND_FORM_IDS.has(el.id)) return false;
    if (el.classList.contains('autoComplete-wrap') || el.classList.contains('autoComplete-detailsWrap')) return false;
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK' || tag === 'DIALOG') return false;
    if (tag === 'INPUT' && el.getAttribute('type') === 'file') return false;
    // 排除第三方挂载在 #send_form 内部的独立定位浮窗/弹窗，绝不随扩展胶囊栏被误收起或脱壳
    const pos = el.style.position || window.getComputedStyle(el).position;
    if (pos === 'fixed' || pos === 'absolute') return false;
    return true;
}

// 注意：不可用 getComputedStyle(el).display 判断，因为收起态我们自己的 CSS 会将 .virgo-ext-tray-item 设为 display: none
function isNodeNotHiddenByHost(el) {
    if (!(el instanceof HTMLElement)) return false;
    if (
        el.hidden ||
        el.classList.contains('displayNone') ||
        el.classList.contains('hidden') ||
        el.classList.contains('qrq-hidden-by-plugin') ||
        el.classList.contains('qrm-hidden') ||
        el.classList.contains('qrm-collapsed')
    ) return false;
    if (el.style.display === 'none') return false;
    return true;
}

function isVisibleWithinTray(node, trayRoot) {
    let cur = node;
    while (cur && cur !== trayRoot) {
        if (!isNodeNotHiddenByHost(cur)) return false;
        cur = cur.parentElement;
    }
    return isNodeNotHiddenByHost(trayRoot);
}

function hasVisibleTrayContent(el) {
    if (!isNodeNotHiddenByHost(el)) return false;
    const interactive = el.querySelectorAll('.qr--button, #qr--popoutTrigger, .qrm-chip, .qrm-toggle, button, .menu_button, [role="button"], a.interactable, div.interactable');
    if (interactive.length > 0) {
        for (const btn of interactive) {
            if (isVisibleWithinTray(btn, el)) return true;
        }
        if (el.id === 'qr--bar') return false;
    }
    for (const child of el.children) {
        if (isNodeNotHiddenByHost(child) && (child.childElementCount > 0 || (child.textContent || '').trim().length > 0)) {
            return true;
        }
    }
    return (el.textContent || '').trim().length > 0;
}

export function createComposerManager() {
    const doc = document;
    const root = doc.documentElement;
    const cleanups = [];
    let active = true;

    const onCleanup = (fn) => cleanups.push(fn);

    let dockOpen = readPref(EXT_DOCK_STORAGE_KEY, '0') === '1';

    // 1. 构建左下角第 3 枚按钮：展开 / 收起上方扩展胶囊栏
    const toggleBtn = doc.createElement('div');
    toggleBtn.id = 'virgo-ext-toggle';
    toggleBtn.className = 'virgo-ext-toggle interactable';
    toggleBtn.setAttribute('role', 'button');
    toggleBtn.tabIndex = 0;
    toggleBtn.innerHTML = '<i class="fa-solid fa-chevron-up" aria-hidden="true"></i>';

    const syncDockAttr = () => {
        if (dockOpen) root.setAttribute('data-virgo-ext-dock', 'open');
        else root.removeAttribute('data-virgo-ext-dock');
        toggleBtn.setAttribute('aria-expanded', String(dockOpen));
        const tip = dockOpen ? '收起快捷扩展栏' : '展开快捷扩展栏';
        toggleBtn.title = tip;
        toggleBtn.setAttribute('aria-label', tip);
    };

    const toggleDock = () => {
        dockOpen = !dockOpen;
        writePref(EXT_DOCK_STORAGE_KEY, dockOpen ? '1' : '0');
        syncDockAttr();
        scheduleComposerMeasure();
    };

    toggleBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleDock();
    });
    toggleBtn.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggleDock();
        }
    });
    onCleanup(() => toggleBtn.remove());

    // 2. 动态测量悬浮底栏高度，保证聊天最后一条始终能完全滚到玻璃框上方
    let measureRaf = 0;
    let lastMeasuredPad = 0;
    const measureComposerPad = () => {
        measureRaf = 0;
        if (!active) return;
        const formSheld = doc.getElementById('form_sheld');
        if (!formSheld) return;
        const h = Math.ceil(formSheld.offsetHeight);
        if (h > 0) {
            const nextPad = h + 22;
            if (nextPad !== lastMeasuredPad) {
                lastMeasuredPad = nextPad;
                root.style.setProperty('--virgo-composer-pad', `${nextPad}px`);
                doc.dispatchEvent(new CustomEvent('virgo:composer-pad-change'));
            }
        }
    };

    const scheduleComposerMeasure = () => {
        if (measureRaf) return;
        measureRaf = window.requestAnimationFrame(measureComposerPad);
    };
    onCleanup(() => {
        if (measureRaf) window.cancelAnimationFrame(measureRaf);
        root.style.removeProperty('--virgo-composer-pad');
    });

    // 3. 挂载按钮并扫描 #send_form 中的扩展胶囊项
    let scanRaf = 0;
    let sendFormObserver = null;
    const scanSendForm = () => {
        scanRaf = 0;
        if (!active) return;

        const leftSendForm = doc.getElementById('leftSendForm');
        if (leftSendForm && toggleBtn.parentElement !== leftSendForm) {
            leftSendForm.appendChild(toggleBtn);
        }

        const sendForm = doc.getElementById('send_form');
        if (!sendForm) return;

        let anyTray = false;
        for (const child of sendForm.children) {
            if (!isTrayCandidate(child)) {
                if (child.classList.contains('virgo-ext-tray-item')) {
                    child.classList.remove('virgo-ext-tray-item');
                }
                if (child.classList.contains('virgo-ext-tray-empty')) {
                    child.classList.remove('virgo-ext-tray-empty');
                }
                continue;
            }
            if (!child.classList.contains('virgo-ext-tray-item')) {
                child.classList.add('virgo-ext-tray-item');
            }
            const visible = hasVisibleTrayContent(child);
            if (child.classList.contains('virgo-ext-tray-empty') === visible) {
                child.classList.toggle('virgo-ext-tray-empty', !visible);
            }
            if (visible) anyTray = true;
        }

        const shouldHideToggle = !anyTray && !dockOpen;
        if (toggleBtn.classList.contains('virgo-ext-toggle-empty') !== shouldHideToggle) {
            toggleBtn.classList.toggle('virgo-ext-toggle-empty', shouldHideToggle);
        }
        // 同步清空本次自身类切换触发的观察记录，避免多空转一帧 rAF
        sendFormObserver?.takeRecords();
        scheduleComposerMeasure();
    };

    const scheduleScan = () => {
        if (scanRaf) return;
        scanRaf = window.requestAnimationFrame(scanSendForm);
    };
    onCleanup(() => {
        if (scanRaf) window.cancelAnimationFrame(scanRaf);
    });

    // 4. 零 :has() 同步输入框聚焦态与非空态（方案 A：有字亮晴空果蓝，空时柔和暗圆）
    const syncTextareaState = () => {
        if (!active) return;
        const ta = doc.getElementById('send_textarea');
        const sendForm = doc.getElementById('send_form');
        if (!ta || !sendForm) return;
        const hasText = ta.value.trim().length > 0;
        sendForm.classList.toggle('virgo-has-text', hasText);
        const focused = doc.activeElement === ta;
        sendForm.classList.toggle('virgo-input-focused', focused);
    };

    const onFocusIn = (e) => {
        if (e.target?.id === 'send_textarea') {
            doc.getElementById('send_form')?.classList.add('virgo-input-focused');
        }
    };
    const onFocusOut = (e) => {
        if (e.target?.id === 'send_textarea') {
            doc.getElementById('send_form')?.classList.remove('virgo-input-focused');
        }
    };
    const onInput = (e) => {
        if (e.target?.id === 'send_textarea') {
            syncTextareaState();
            scheduleComposerMeasure();
        }
    };
    let sendSyncTimer = 0;
    const scheduleTextareaSync = () => {
        window.requestAnimationFrame(syncTextareaState);
        if (sendSyncTimer) window.clearTimeout(sendSyncTimer);
        sendSyncTimer = window.setTimeout(() => {
            sendSyncTimer = 0;
            syncTextareaState();
        }, 90);
    };

    const onKeyDown = (e) => {
        if (e.target?.id === 'send_textarea' && e.key === 'Enter' && !e.shiftKey) {
            scheduleTextareaSync();
        }
    };
    const onKeyUp = (e) => {
        if (e.target?.id === 'send_textarea') {
            window.requestAnimationFrame(syncTextareaState);
        }
    };
    const onSendClick = (e) => {
        const target = e.target;
        if (target instanceof Element && target.closest('#send_but')) {
            scheduleTextareaSync();
        }
    };

    doc.addEventListener('focusin', onFocusIn, true);
    doc.addEventListener('focusout', onFocusOut, true);
    doc.addEventListener('input', onInput, true);
    doc.addEventListener('change', onInput, true);
    doc.addEventListener('keydown', onKeyDown, true);
    doc.addEventListener('keyup', onKeyUp, true);
    doc.addEventListener('click', onSendClick, true);

    onCleanup(() => {
        if (sendSyncTimer) {
            window.clearTimeout(sendSyncTimer);
            sendSyncTimer = 0;
        }
        doc.removeEventListener('focusin', onFocusIn, true);
        doc.removeEventListener('focusout', onFocusOut, true);
        doc.removeEventListener('input', onInput, true);
        doc.removeEventListener('change', onInput, true);
        doc.removeEventListener('keydown', onKeyDown, true);
        doc.removeEventListener('keyup', onKeyUp, true);
        doc.removeEventListener('click', onSendClick, true);
    });

    // 5. 观察 #send_form 与 #form_sheld（兼容异步注入的第三方插件按钮）
    const attachObservers = () => {
        const sendForm = doc.getElementById('send_form');
        const formSheld = doc.getElementById('form_sheld');
        if (!sendForm || !formSheld) return false;

        const mo = new MutationObserver((mutations) => {
            const nonQR = doc.getElementById('nonQRFormItems');
            const leftSendForm = doc.getElementById('leftSendForm');
            for (const m of mutations) {
                const target = m.target;
                if (target === toggleBtn || target === sendForm && m.type === 'attributes') continue;
                if (nonQR && target instanceof Node && nonQR.contains(target)) {
                    // 忽略输入框/图标内部高频属性变化，仅在 #leftSendForm 节点变动或按钮被移除时重挂
                    if (m.type === 'childList' && (!leftSendForm || toggleBtn.parentElement !== leftSendForm)) {
                        scheduleScan();
                        return;
                    }
                    continue;
                }
                scheduleScan();
                return;
            }
        });
        sendFormObserver = mo;
        mo.observe(sendForm, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['class', 'style', 'hidden']
        });
        onCleanup(() => {
            mo.disconnect();
            if (sendFormObserver === mo) sendFormObserver = null;
        });

        const ro = new ResizeObserver(scheduleComposerMeasure);
        try {
            ro.observe(formSheld, { box: 'border-box' });
        } catch {
            ro.observe(formSheld);
        }
        onCleanup(() => ro.disconnect());

        const onWelcomeDockOpen = () => scheduleScan();
        doc.addEventListener('virgo:welcome-dock-open', onWelcomeDockOpen);
        onCleanup(() => doc.removeEventListener('virgo:welcome-dock-open', onWelcomeDockOpen));

        syncDockAttr();
        scanSendForm();
        syncTextareaState();
        return true;
    };

    let observersAttached = attachObservers();
    let stopBodyWait = null;
    const startBoundedBodyWait = () => {
        if (!active || observersAttached || stopBodyWait || !doc.body) return;
        let waitRaf = 0;
        let stopTimer = 0;
        const bodyObs = new MutationObserver(() => {
            if (!active || observersAttached || waitRaf) return;
            waitRaf = window.requestAnimationFrame(() => {
                waitRaf = 0;
                if (!active || observersAttached) return;
                if (attachObservers()) {
                    observersAttached = true;
                    stopBodyWait?.();
                }
            });
        });
        stopBodyWait = () => {
            bodyObs.disconnect();
            if (waitRaf) { window.cancelAnimationFrame(waitRaf); waitRaf = 0; }
            if (stopTimer) { window.clearTimeout(stopTimer); stopTimer = 0; }
            stopBodyWait = null;
        };
        bodyObs.observe(doc.body, { childList: true, subtree: true });
        stopTimer = window.setTimeout(() => stopBodyWait?.(), 15000);
        onCleanup(() => stopBodyWait?.());
    };

    if (!observersAttached) {
        if (doc.body) {
            startBoundedBodyWait();
        } else {
            const onReady = () => {
                if (!active || observersAttached) return;
                observersAttached = attachObservers();
                if (!observersAttached) startBoundedBodyWait();
            };
            doc.addEventListener('DOMContentLoaded', onReady, { once: true });
            onCleanup(() => doc.removeEventListener('DOMContentLoaded', onReady));
        }
    }

    const destroy = () => {
        if (!active) return;
        active = false;
        for (let i = cleanups.length - 1; i >= 0; i--) {
            try {
                cleanups[i]();
            } catch {}
        }
        cleanups.length = 0;
        root.removeAttribute('data-virgo-ext-dock');
        const sendForm = doc.getElementById('send_form');
        sendForm?.classList.remove('virgo-input-focused', 'virgo-has-text');
        doc.querySelectorAll('.virgo-ext-tray-item, .virgo-ext-tray-empty').forEach((el) =>
            el.classList.remove('virgo-ext-tray-item', 'virgo-ext-tray-empty')
        );
    };

    return {
        destroy,
        refresh: () => {
            if (!active) return;
            if (!observersAttached) {
                observersAttached = attachObservers();
                if (observersAttached) stopBodyWait?.();
                else return;
            }
            syncDockAttr();
            scanSendForm();
            syncTextareaState();
            scheduleComposerMeasure();
        }
    };
}
