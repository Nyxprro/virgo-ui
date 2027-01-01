/*
 * Virgo UI — 轻量内联 HSV 2D 调色盘组件（零依赖、双端一致）
 * - 替代各端外观割裂（尤其 Android WebView 老旧弹窗）的原生 <input type="color">
 * - 支持 2D 饱和度/明度色板 + 彩虹色相条 + Hex 色值直输/粘贴
 * - 拖拽期间缓存 rect + Pointer Capture + rAF，零布局抖动、零页面误滚
 */

export function normalizeHex(val) {
    let s = String(val || '').trim();
    if (!s) return '';
    if (!s.startsWith('#') && /^[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(s)) {
        s = '#' + s;
    }
    if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
    const m = s.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i);
    if (m) {
        return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`.toLowerCase();
    }
    return '';
}

export function hexToHsv(hex, fallbackHue = 215) {
    const clean = normalizeHex(hex);
    if (!clean) return { h: fallbackHue, s: 0, v: 0.5 };
    const r = parseInt(clean.slice(1, 3), 16) / 255;
    const g = parseInt(clean.slice(3, 5), 16) / 255;
    const b = parseInt(clean.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    const v = max;
    const s = max === 0 ? 0 : d / max;
    let h = fallbackHue;
    if (d !== 0) {
        if (max === r) h = 60 * (((g - b) / d) % 6);
        else if (max === g) h = 60 * ((b - r) / d + 2);
        else h = 60 * ((r - g) / d + 4);
        if (h < 0) h += 360;
    }
    return { h, s, v };
}

export function hsvToHex(h, s, v) {
    const hh = ((Number(h) % 360) + 360) % 360;
    const ss = Math.max(0, Math.min(1, Number(s) || 0));
    const vv = Math.max(0, Math.min(1, Number(v) || 0));
    const c = vv * ss;
    const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
    const m = vv - c;
    let r = 0, g = 0, b = 0;
    if (hh < 60) [r, g, b] = [c, x, 0];
    else if (hh < 120) [r, g, b] = [x, c, 0];
    else if (hh < 180) [r, g, b] = [0, c, x];
    else if (hh < 240) [r, g, b] = [0, x, c];
    else if (hh < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    const toHex = (n) => Math.max(0, Math.min(255, Math.round((n + m) * 255))).toString(16).padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function createInlineColorPicker(container, { onInput = null, onCommit = null } = {}) {
    if (!container) return null;

    container.innerHTML = `
        <div class="virgo-cp-sv" role="slider" tabindex="0" aria-label="饱和度与明度色板">
            <span class="virgo-cp-sv-thumb" aria-hidden="true"></span>
        </div>
        <div class="virgo-cp-hue-wrap" role="slider" tabindex="0" aria-label="色相条">
            <div class="virgo-cp-hue">
                <span class="virgo-cp-hue-thumb" aria-hidden="true"></span>
            </div>
        </div>
        <div class="virgo-cp-footer">
            <div class="virgo-cp-active-meta">
                <span class="virgo-cp-preview-dot" aria-hidden="true"></span>
                <span class="virgo-cp-channel-name"></span>
            </div>
            <label class="virgo-cp-hex-box" aria-label="十六进制色值">
                <span class="virgo-cp-hex-prefix" aria-hidden="true">#</span>
                <input type="text" class="virgo-cp-hex-input" maxlength="7" spellcheck="false" autocomplete="off" autocapitalize="characters" />
            </label>
        </div>
    `;

    const svEl = container.querySelector('.virgo-cp-sv');
    const svThumb = container.querySelector('.virgo-cp-sv-thumb');
    const hueWrap = container.querySelector('.virgo-cp-hue-wrap');
    const hueEl = container.querySelector('.virgo-cp-hue');
    const hueThumb = container.querySelector('.virgo-cp-hue-thumb');
    const previewDot = container.querySelector('.virgo-cp-preview-dot');
    const channelNameEl = container.querySelector('.virgo-cp-channel-name');
    const hexInput = container.querySelector('.virgo-cp-hex-input');

    let state = { h: 215, s: 0.2, v: 0.85 };
    let currentHex = hsvToHex(state.h, state.s, state.v);
    let dragging = null; // { kind: 'sv'|'hue', pointerId, rect, moved: false }
    const cleanups = [];

    const paint = (syncHexInput = true) => {
        const hueDeg = Math.round(state.h * 10) / 10;
        const huePure = `hsl(${hueDeg}, 100%, 50%)`;
        currentHex = hsvToHex(state.h, state.s, state.v);

        if (svEl) svEl.style.backgroundColor = huePure;
        if (svThumb) {
            svThumb.style.left = `${(state.s * 100).toFixed(2)}%`;
            svThumb.style.top = `${((1 - state.v) * 100).toFixed(2)}%`;
            svThumb.style.backgroundColor = currentHex;
        }
        if (hueThumb) {
            hueThumb.style.left = `${((state.h / 360) * 100).toFixed(2)}%`;
            hueThumb.style.backgroundColor = huePure;
        }
        if (previewDot) previewDot.style.backgroundColor = currentHex;
        if (syncHexInput && hexInput && document.activeElement !== hexInput) {
            hexInput.value = currentHex.slice(1).toUpperCase();
        }
    };

    const updateFromPoint = (kind, clientX, clientY, rect, emitInput = true) => {
        if (!rect || rect.width <= 0) return;
        const rx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        if (kind === 'sv') {
            const ry = rect.height > 0 ? Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)) : 0;
            state.s = rx;
            state.v = 1 - ry;
        } else {
            state.h = rx >= 1 ? 359.9 : rx * 360;
        }
        paint(true);
        if (hexInput && document.activeElement === hexInput) {
            hexInput.value = currentHex.slice(1).toUpperCase();
        }
        if (emitInput) onInput?.(currentHex);
    };

    const bindTrack = (hitEl, measureEl, kind) => {
        if (!hitEl || !measureEl) return;
        let moveRaf = 0;
        let pendingPt = null;
        let winListening = false;

        const cancelMoveRaf = () => {
            if (moveRaf) { window.cancelAnimationFrame(moveRaf); moveRaf = 0; }
            pendingPt = null;
        };
        const detachWin = () => {
            if (!winListening) return;
            winListening = false;
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onEnd);
            window.removeEventListener('pointercancel', onEnd);
            window.removeEventListener('blur', onBlur);
        };
        const finishDrag = (pt = null) => {
            if (!dragging || dragging.kind !== kind) return;
            const { pointerId, rect } = dragging;
            const lastPt = pt || pendingPt;
            cancelMoveRaf();
            dragging = null;
            detachWin();
            try {
                if (hitEl.hasPointerCapture?.(pointerId)) hitEl.releasePointerCapture(pointerId);
            } catch {}
            if (lastPt && Number.isFinite(lastPt.x) && Number.isFinite(lastPt.y)) {
                updateFromPoint(kind, lastPt.x, lastPt.y, rect, false);
            }
            onCommit?.(currentHex);
        };
        const onDown = (e) => {
            if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
            e.preventDefault();
            const rect = measureEl.getBoundingClientRect();
            dragging = { kind, pointerId: e.pointerId, rect };
            if (!winListening) {
                winListening = true;
                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onEnd);
                window.addEventListener('pointercancel', onEnd);
                window.addEventListener('blur', onBlur);
            }
            try {
                hitEl.setPointerCapture?.(e.pointerId);
            } catch {}
            updateFromPoint(kind, e.clientX, e.clientY, rect, true);
        };
        const onMove = (e) => {
            if (!dragging || dragging.kind !== kind || dragging.pointerId !== e.pointerId) return;
            e.preventDefault();
            pendingPt = { x: e.clientX, y: e.clientY };
            if (!moveRaf) {
                moveRaf = window.requestAnimationFrame(() => {
                    moveRaf = 0;
                    if (!dragging || dragging.kind !== kind || !pendingPt) return;
                    const pt = pendingPt;
                    pendingPt = null;
                    updateFromPoint(kind, pt.x, pt.y, dragging.rect, true);
                });
            }
        };
        const onEnd = (e) => {
            if (!dragging || dragging.kind !== kind || dragging.pointerId !== e.pointerId) return;
            const pt = e.type === 'pointerup' ? { x: e.clientX, y: e.clientY } : null;
            finishDrag(pt);
        };
        const onBlur = () => finishDrag(null);

        hitEl.addEventListener('pointerdown', onDown);
        cleanups.push(() => {
            hitEl.removeEventListener('pointerdown', onDown);
            cancelMoveRaf();
            if (dragging && dragging.kind === kind) {
                try {
                    if (hitEl.hasPointerCapture?.(dragging.pointerId)) hitEl.releasePointerCapture(dragging.pointerId);
                } catch {}
                dragging = null;
            }
            detachWin();
        });
    };

    bindTrack(svEl, svEl, 'sv');
    bindTrack(hueWrap, hueEl, 'hue');

    if (hexInput) {
        let hexDirty = false;
        const onHexInput = () => {
            hexDirty = true;
            const raw = hexInput.value.replace(/^#+/, '').trim();
            if (/^[0-9a-f]{6}$/i.test(raw)) {
                const hex = '#' + raw.toLowerCase();
                state = hexToHsv(hex, state.h);
                paint(false);
                onInput?.(currentHex);
            }
        };
        const commitHex = () => {
            if (!hexDirty) {
                hexInput.value = currentHex.slice(1).toUpperCase();
                return;
            }
            hexDirty = false;
            const hex = normalizeHex(hexInput.value);
            if (hex) {
                state = hexToHsv(hex, state.h);
                paint(false);
                hexInput.value = currentHex.slice(1).toUpperCase();
                onCommit?.(currentHex);
            } else {
                hexInput.value = currentHex.slice(1).toUpperCase();
            }
        };
        const onHexKeydown = (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                commitHex();
                hexInput.blur();
            } else if (e.key === 'Escape') {
                hexDirty = false;
                hexInput.value = currentHex.slice(1).toUpperCase();
                hexInput.blur();
            }
        };
        hexInput.addEventListener('input', onHexInput);
        hexInput.addEventListener('change', commitHex);
        hexInput.addEventListener('blur', commitHex);
        hexInput.addEventListener('keydown', onHexKeydown);
        cleanups.push(() => {
            hexInput.removeEventListener('input', onHexInput);
            hexInput.removeEventListener('change', commitHex);
            hexInput.removeEventListener('blur', commitHex);
            hexInput.removeEventListener('keydown', onHexKeydown);
        });
    }

    paint(true);

    return {
        setColor(hex, channelLabel = '') {
            if (channelNameEl && channelLabel) {
                channelNameEl.textContent = channelLabel;
            }
            const clean = normalizeHex(hex);
            if (clean && clean !== currentHex) {
                state = hexToHsv(clean, state.h);
            }
            paint(true);
            if (hexInput && document.activeElement !== hexInput) {
                hexInput.value = currentHex.slice(1).toUpperCase();
            }
        },
        getColor() {
            return currentHex;
        },
        destroy() {
            dragging = null;
            while (cleanups.length) {
                try {
                    cleanups.pop()();
                } catch {}
            }
            container.innerHTML = '';
        }
    };
}
