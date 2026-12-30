/*
 * Virgo UI — 手动检查更新与一键更新模块（点击「检查更新」时按需懒加载）
 * - 纯手动触发，零启动网络请求
 * - 联动酒馆原生 /api/extensions/discover、/api/extensions/version、/api/extensions/update
 * - 远端 manifest.json 版本号查询支持 raw.githubusercontent.com -> cdn.jsdelivr.net -> fastly.jsdelivr.net 三级国内兜底
 */

function compareVersions(a, b) {
    const pa = String(a || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(b || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
        const diff = (pa[i] || 0) - (pb[i] || 0);
        if (diff !== 0) return diff > 0 ? 1 : -1;
    }
    return 0;
}

function parseGitHubSlug(remoteUrl, fallbackSlug) {
    const m = String(remoteUrl || '').trim().match(/github\.com[:/]([^/\s]+\/[^/\s.]+?)(?:\.git)?\/?$/i);
    return m ? m[1] : fallbackSlug;
}

export function createUpdaterController({
    version,
    repoSlug,
    baseUrl,
    getExtensionFolderName,
    getContext,
    elements: { button, icon, label, status } = {}
} = {}) {
    let updateState = 'idle';
    let cachedTarget = null;
    let resetTimer = 0;
    let abortController = null;
    let destroyed = false;

    const clearResetTimer = () => {
        if (resetTimer) {
            window.clearTimeout(resetTimer);
            resetTimer = 0;
        }
    };

    const abortRequest = () => {
        abortController?.abort();
        abortController = null;
    };

    const setStatus = (text, tone = 'muted') => {
        if (destroyed || !status) return;
        if (!text) {
            status.textContent = '';
            status.hidden = true;
            status.removeAttribute('data-tone');
            return;
        }
        status.textContent = text;
        status.dataset.tone = tone;
        status.hidden = false;
    };

    const setButtonState = (nextState, labelText, iconClass, disabled = false) => {
        updateState = nextState;
        if (destroyed || !button) return;
        button.dataset.state = nextState;
        button.disabled = disabled;
        if (label) label.textContent = labelText;
        if (icon) icon.className = iconClass;
    };

    const startNewRequest = () => {
        clearResetTimer();
        abortRequest();
        abortController = new AbortController();
        return abortController.signal;
    };

    const getApiHeaders = async (isJson = true) => {
        const ctx = getContext?.();
        if (typeof ctx?.getRequestHeaders === 'function') {
            const headers = { ...ctx.getRequestHeaders() };
            if (isJson && !headers['Content-Type'] && !headers['content-type']) {
                headers['Content-Type'] = 'application/json';
            }
            return headers;
        }
        const headers = isJson ? { 'Content-Type': 'application/json' } : {};
        try {
            const res = await fetch('/csrf-token', { cache: 'no-store' });
            if (res.ok) {
                const data = await res.json();
                if (data?.token) headers['X-CSRF-Token'] = data.token;
            }
        } catch {}
        return headers;
    };

    const resolveExtensionTarget = async (signal) => {
        const folderName = getExtensionFolderName?.() || '';
        if (!folderName) return { folderName: '', global: false, isSystem: false, discovered: false };
        try {
            const headers = await getApiHeaders(false);
            if (signal?.aborted) return { folderName, global: false, isSystem: false, discovered: false };
            const res = await fetch('/api/extensions/discover', { headers, cache: 'no-store', signal });
            if (res.ok) {
                const list = await res.json();
                if (Array.isArray(list)) {
                    const match = list.find(e => e?.name === `third-party/${folderName}` || e?.name === folderName);
                    if (match) {
                        return {
                            folderName,
                            global: match.type === 'global',
                            isSystem: match.type === 'system',
                            discovered: true
                        };
                    }
                }
            }
        } catch (err) {
            if (err?.name === 'AbortError') throw err;
        }
        return { folderName, global: false, isSystem: false, discovered: false };
    };

    const fetchRemoteManifestVersion = async (slug, branch, signal, allowCdnFallback = true) => {
        const safeBranch = encodeURIComponent(branch || 'main');
        const urls = [`https://raw.githubusercontent.com/${slug}/${safeBranch}/manifest.json`];
        if (allowCdnFallback) {
            urls.push(
                `https://cdn.jsdelivr.net/gh/${slug}@${safeBranch}/manifest.json`,
                `https://fastly.jsdelivr.net/gh/${slug}@${safeBranch}/manifest.json`
            );
        }
        for (const url of urls) {
            const ctrl = new AbortController();
            const timer = window.setTimeout(() => ctrl.abort(), 3000);
            const onParentAbort = () => ctrl.abort();
            signal?.addEventListener('abort', onParentAbort, { once: true });
            try {
                const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
                if (res.ok) {
                    const data = await res.json();
                    if (typeof data?.version === 'string' && data.version.trim()) {
                        return data.version.trim();
                    }
                }
            } catch {} finally {
                window.clearTimeout(timer);
                signal?.removeEventListener('abort', onParentAbort);
            }
            if (signal?.aborted || destroyed) break;
        }
        return '';
    };

    const fetchLocalManifestVersion = async () => {
        try {
            const url = new URL('manifest.json', baseUrl);
            url.searchParams.set('t', String(Date.now()));
            const res = await fetch(url.href, { cache: 'no-store' });
            if (res.ok) {
                const data = await res.json();
                if (typeof data?.version === 'string' && data.version.trim()) {
                    return data.version.trim();
                }
            }
        } catch {}
        return '';
    };

    const handleCheckUpdate = async () => {
        const signal = startNewRequest();
        setButtonState('checking', '检查中…', 'fa-solid fa-arrows-rotate fa-spin', true);
        setStatus('');

        try {
            const target = await resolveExtensionTarget(signal);
            if (destroyed || signal.aborted) return;
            if (!target.folderName || target.isSystem) {
                setButtonState('idle', '检查更新', 'fa-solid fa-arrows-rotate', false);
                setStatus('当前为本地/系统目录加载，请通过酒馆扩展链接安装后使用一键更新。', 'warning');
                return;
            }

            const headers = await getApiHeaders(true);
            if (destroyed || signal.aborted) return;
            let res = await fetch('/api/extensions/version', {
                method: 'POST',
                headers,
                body: JSON.stringify({ extensionName: target.folderName, global: target.global }),
                signal
            });

            if (res.status === 404 && !target.discovered && !target.global) {
                target.global = true;
                res = await fetch('/api/extensions/version', {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ extensionName: target.folderName, global: true }),
                    signal
                });
            }
            if (destroyed || signal.aborted) return;

            if (!res.ok) {
                if (res.status === 403) {
                    setStatus('没有权限检查全局扩展，请使用管理员账号操作。', 'danger');
                } else if (res.status === 404) {
                    setStatus('未定位到扩展目录，请确认是否通过酒馆扩展正常安装。', 'warning');
                } else {
                    setStatus('检查更新失败，请确认网络或代理可访问 GitHub 后重试。', 'danger');
                }
                setButtonState('idle', '重试检查', 'fa-solid fa-arrows-rotate', false);
                return;
            }

            const data = await res.json();
            if (destroyed || signal.aborted) return;
            cachedTarget = target;

            // 酒馆后端对非 Git 目录会返回 200 且 currentCommitHash 为空（立即反馈，远端版本号非阻塞补充）
            if (!data?.currentCommitHash) {
                setButtonState('idle', '检查更新', 'fa-solid fa-arrows-rotate', false);
                setStatus('当前非 Git 链接安装，无法一键拉取更新（请通过扩展链接安装）。', 'warning');
                fetchRemoteManifestVersion(repoSlug, 'main', signal, true).then(remoteVer => {
                    if (destroyed || signal.aborted || updateState !== 'idle') return;
                    if (remoteVer && compareVersions(remoteVer, version) > 0) {
                        setStatus(`发现新版 v${remoteVer}（当前非 Git 链接安装，请删除后通过扩展链接重装）。`, 'warning');
                    }
                });
                return;
            }

            if (data.isUpToDate) {
                setButtonState('up-to-date', '已是最新', 'fa-solid fa-check', false);
                setStatus(`当前已是最新版本（v${version}）。`, 'success');
                resetTimer = window.setTimeout(() => {
                    resetTimer = 0;
                    if (!destroyed && updateState === 'up-to-date') {
                        setButtonState('idle', '检查更新', 'fa-solid fa-arrows-rotate', false);
                        setStatus('');
                    }
                }, 4200);
                return;
            }

            setButtonState('available', '立即更新', 'fa-solid fa-cloud-arrow-down', false);
            setStatus('检测到新版本，点击右侧按钮即可一键更新。', 'accent');

            // 非阻塞补充远端版本号（不阻塞立即更新按钮，失败则静默保持「立即更新」）
            const slug = parseGitHubSlug(data.remoteUrl, repoSlug);
            fetchRemoteManifestVersion(slug, data.currentBranchName || 'main', signal, true).then(remoteVer => {
                if (destroyed || signal.aborted || updateState !== 'available') return;
                if (remoteVer && compareVersions(remoteVer, version) > 0) {
                    setButtonState('available', `更新至 v${remoteVer}`, 'fa-solid fa-cloud-arrow-down', false);
                    setStatus(`发现新版 v${remoteVer}（当前 v${version}），点击右侧按钮一键更新。`, 'accent');
                }
            });
        } catch (err) {
            if (destroyed || err?.name === 'AbortError' || signal.aborted) return;
            setButtonState('idle', '重试检查', 'fa-solid fa-arrows-rotate', false);
            setStatus('检查更新失败，请确认网络或代理状态后重试。', 'danger');
        }
    };

    const handlePerformUpdate = async () => {
        const signal = startNewRequest();
        setButtonState('updating', '更新中…', 'fa-solid fa-arrows-rotate fa-spin', true);
        setStatus('正在拉取最新版本，请稍候…', 'muted');

        try {
            const target = cachedTarget || await resolveExtensionTarget(signal);
            if (destroyed || signal.aborted) return;
            const headers = await getApiHeaders(true);
            if (destroyed || signal.aborted) return;
            const res = await fetch('/api/extensions/update', {
                method: 'POST',
                headers,
                body: JSON.stringify({ extensionName: target.folderName, global: target.global }),
                signal
            });
            if (destroyed || signal.aborted) return;

            if (!res.ok) {
                if (res.status === 403) {
                    setStatus('没有管理员权限，无法更新全局安装的扩展。', 'danger');
                } else {
                    setStatus('更新失败，请检查网络或前往「管理扩展」重试。', 'danger');
                }
                setButtonState('available', '重试更新', 'fa-solid fa-cloud-arrow-down', false);
                return;
            }

            const data = await res.json();
            if (destroyed || signal.aborted) return;
            if (data?.isUpToDate) {
                setButtonState('up-to-date', '已是最新', 'fa-solid fa-check', false);
                setStatus(`当前已是最新版本（v${version}）。`, 'success');
                return;
            }

            const pulledVer = await fetchLocalManifestVersion();
            if (destroyed || signal.aborted) return;
            const verNote = pulledVer && pulledVer !== version
                ? `v${pulledVer}`
                : (data?.shortCommitHash ? `#${data.shortCommitHash}` : '最新版本');
            setButtonState('updated', '刷新生效', 'fa-solid fa-rotate-right', false);
            setStatus(`已更新至 ${verNote}，点击「刷新生效」立即应用。`, 'success');
        } catch (err) {
            if (destroyed || err?.name === 'AbortError' || signal.aborted) return;
            setButtonState('available', '重试更新', 'fa-solid fa-cloud-arrow-down', false);
            setStatus('更新过程出现异常，请检查网络后重试。', 'danger');
        }
    };

    const handleClick = () => {
        if (destroyed || updateState === 'checking' || updateState === 'updating') return;
        if (updateState === 'available') {
            void handlePerformUpdate();
        } else if (updateState === 'updated') {
            window.location.reload();
        } else {
            void handleCheckUpdate();
        }
    };

    const destroy = () => {
        if (destroyed) return;
        destroyed = true;
        clearResetTimer();
        abortRequest();
        cachedTarget = null;
    };

    return {
        handleClick,
        destroy
    };
}
