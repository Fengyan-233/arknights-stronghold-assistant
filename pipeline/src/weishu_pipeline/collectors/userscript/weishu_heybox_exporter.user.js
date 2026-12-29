// ==UserScript==
// @name         卫戍协议攻略助手 - 小黑盒/NGA一键导出至CLI收件箱
// @namespace    https://github.com/weishuxieyi/stronghold-protocol
// @version      1.0.0
// @description  浏览小黑盒或NGA卫戍协议攻略帖时，一键导出当前页面标题、作者、发布时间、正文与原图URL为标准JSON，投递至本地 pipeline data/inbox/ 收件箱（零风控，复用本人浏览器登录态）。
// @author       Weishu Pipeline
// @match        https://www.xiaoheihe.cn/app/bbs/link/*
// @match        https://www.xiaoheihe.cn/a/*
// @match        https://bbs.nga.cn/read.php*
// @match        https://nga.178.com/read.php*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const BUTTON_ID = 'weishu-cli-inbox-exporter-btn';
  const TOAST_ID = 'weishu-cli-inbox-exporter-toast';
  const SCRIPT_VERSION = '1.0.0';

  function pad2(num) {
    return String(num).padStart(2, '0');
  }

  function formatChinaIso(date) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
      return '';
    }
    const utcMs = date.getTime() + date.getTimezoneOffset() * 60000;
    const cn = new Date(utcMs + 8 * 3600000);
    return (
      cn.getFullYear() +
      '-' +
      pad2(cn.getMonth() + 1) +
      '-' +
      pad2(cn.getDate()) +
      'T' +
      pad2(cn.getHours()) +
      ':' +
      pad2(cn.getMinutes()) +
      ':' +
      pad2(cn.getSeconds()) +
      '+08:00'
    );
  }

  function normalizePublishedAt(raw) {
    if (raw === null || raw === undefined || raw === '') {
      return formatChinaIso(new Date());
    }
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      const ms = raw > 1e12 ? raw : raw * 1000;
      return formatChinaIso(new Date(ms));
    }
    const text = String(raw).trim();
    if (/^\d{10,13}$/.test(text)) {
      const num = Number(text);
      return formatChinaIso(new Date(num > 1e12 ? num : num * 1000));
    }
    // Match YYYY-MM-DD HH:MM(:SS) or YYYY/MM/DD HH:MM
    const fullMatch = text.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (fullMatch) {
      const y = fullMatch[1];
      const mo = pad2(Number(fullMatch[2]));
      const d = pad2(Number(fullMatch[3]));
      const hh = pad2(Number(fullMatch[4] || '0'));
      const mm = pad2(Number(fullMatch[5] || '0'));
      const ss = pad2(Number(fullMatch[6] || '0'));
      return `${y}-${mo}-${d}T${hh}:${mm}:${ss}+08:00`;
    }
    const parsed = new Date(text);
    if (!Number.isNaN(parsed.getTime())) {
      return formatChinaIso(parsed);
    }
    return text;
  }

  function normalizeImageUrl(src) {
    if (!src) return '';
    const trimmed = String(src).trim();
    if (!trimmed || trimmed.startsWith('data:')) return '';
    if (trimmed.startsWith('//')) return 'https:' + trimmed;
    if (trimmed.startsWith('./')) {
      return 'https://img.nga.178.com/attachments/' + trimmed.slice(2);
    }
    try {
      return new URL(trimmed, window.location.href).href;
    } catch (_) {
      return trimmed;
    }
  }

  function dedupeStrings(arr) {
    const seen = new Set();
    const out = [];
    for (const item of arr) {
      if (item && !seen.has(item)) {
        seen.add(item);
        out.push(item);
      }
    }
    return out;
  }

  function extractImagesFromContainer(container) {
    if (!container) return [];
    const imgs = Array.from(container.querySelectorAll('img'));
    const urls = [];
    for (const img of imgs) {
      const candidate =
        img.getAttribute('data-srcorg') ||
        img.getAttribute('data-original') ||
        img.getAttribute('data-src') ||
        img.currentSrc ||
        img.getAttribute('src') ||
        '';
      const normalized = normalizeImageUrl(candidate);
      // Skip tiny UI icons / avatars when possible
      if (
        normalized &&
        !/\/avatar|emoji|smiley|icon|badge/i.test(normalized)
      ) {
        urls.push(normalized);
      }
    }
    return dedupeStrings(urls);
  }

  function extractHeyboxPayload() {
    const url = window.location.href;
    const pathParts = window.location.pathname.split('/').filter(Boolean);
    const urlId = pathParts[pathParts.length - 1] || String(Date.now());

    // Try embedded SPA state first if present
    const state = window.__INITIAL_STATE__ || window.initial_state || null;
    const linkNode =
      (state && (state.linkDetail || state.link_detail || state.link || (state.result && state.result.link))) ||
      null;

    const titleEl =
      document.querySelector('h1') ||
      document.querySelector('[class*="title"], [class*="Title"]');
    const authorEl =
      document.querySelector('[class*="author-name"], [class*="username"], [class*="user-name"]');
    const timeEl =
      document.querySelector('time') ||
      document.querySelector('[class*="publish"], [class*="time"], [class*="date"]');
    const bodyEl =
      document.querySelector('article') ||
      document.querySelector('[class*="article-content"], [class*="post-content"], [class*="link-content"], main') ||
      document.body;

    const linkId = String((linkNode && (linkNode.linkid || linkNode.link_id)) || urlId);
    const title = String(
      (linkNode && linkNode.title) ||
        (titleEl && titleEl.innerText) ||
        document.title.replace(/\s*[-–|]\s*小黑盒.*$/i, '')
    ).trim();

    const author = String(
      (linkNode && linkNode.user && linkNode.user.username) ||
        (authorEl && authorEl.innerText) ||
        'unknown'
    ).trim();

    const rawTime =
      (linkNode && (linkNode.create_at || linkNode.create_time || linkNode.modify_at)) ||
      (timeEl && (timeEl.getAttribute('datetime') || timeEl.innerText)) ||
      '';

    const textBody = String((bodyEl && bodyEl.innerText) || '').trim();
    const stateImgs =
      linkNode && Array.isArray(linkNode.imgs)
        ? linkNode.imgs.map((x) => normalizeImageUrl(typeof x === 'string' ? x : x && x.url))
        : [];
    const domImgs = extractImagesFromContainer(bodyEl);
    const imageUrls = dedupeStrings([...stateImgs, ...domImgs]);

    return {
      schema_version: '1.0',
      platform: 'heybox',
      source_id: `heybox_${linkId}`,
      url: url,
      title: title || `Heybox Post ${linkId}`,
      author: author || 'unknown',
      published_at: normalizePublishedAt(rawTime),
      text_body: textBody,
      image_urls: imageUrls,
      pinned_comments: [],
      metrics: {},
      extra: {
        link_id: linkId,
        exported_at: formatChinaIso(new Date()),
        exported_by: 'weishu_heybox_exporter.user.js',
        script_version: SCRIPT_VERSION,
      },
    };
  }

  function extractNgaPayload() {
    const url = window.location.href;
    const params = new URLSearchParams(window.location.search);
    const tid = params.get('tid') || String(Date.now());

    const titleEl =
      document.getElementById('postsubject0') ||
      document.querySelector('.postsubject, h3');
    const authorEl =
      document.getElementById('postauthor0') ||
      document.querySelector('.author');
    const timeEl =
      document.getElementById('postdate0') ||
      document.querySelector('.postdate');
    const contentEl =
      document.getElementById('postcontent0') ||
      document.querySelector('.postcontent');

    const title = String(
      (titleEl && titleEl.innerText) ||
        document.title.replace(/\s*[-–|]\s*NGA.*$/i, '')
    ).trim();
    const author = String((authorEl && authorEl.innerText) || 'unknown').trim();
    const rawTime = String((timeEl && timeEl.innerText) || '').trim();
    const textBody = String((contentEl && contentEl.innerText) || '').trim();
    const imageUrls = extractImagesFromContainer(contentEl);

    return {
      schema_version: '1.0',
      platform: 'nga',
      source_id: `nga_${tid}`,
      url: url,
      title: title || `NGA Thread ${tid}`,
      author: author || 'unknown',
      published_at: normalizePublishedAt(rawTime),
      text_body: textBody,
      image_urls: imageUrls,
      pinned_comments: [],
      metrics: {},
      extra: {
        tid: tid,
        exported_at: formatChinaIso(new Date()),
        exported_by: 'weishu_heybox_exporter.user.js',
        script_version: SCRIPT_VERSION,
      },
    };
  }

  function extractCurrentPage() {
    const host = window.location.hostname.toLowerCase();
    if (host.includes('nga.cn') || host.includes('nga.178.com')) {
      return extractNgaPayload();
    }
    return extractHeyboxPayload();
  }

  function downloadJson(payload) {
    const safeId = String(payload.source_id || 'guide').replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `weishu_${safeId}.json`;
    const jsonText = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);

    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();

    setTimeout(() => {
      document.body.removeChild(anchor);
      URL.revokeObjectURL(objectUrl);
    }, 1000);
    return filename;
  }

  function showToast(message) {
    let toast = document.getElementById(TOAST_ID);
    if (!toast) {
      toast = document.createElement('div');
      toast.id = TOAST_ID;
      Object.assign(toast.style, {
        position: 'fixed',
        right: '20px',
        bottom: '68px',
        zIndex: '100000',
        padding: '8px 14px',
        borderRadius: '8px',
        background: 'rgba(15, 23, 42, 0.94)',
        color: '#f8fafc',
        border: '1px solid rgba(245, 158, 11, 0.6)',
        fontSize: '12px',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        boxShadow: '0 6px 20px rgba(0, 0, 0, 0.35)',
        transition: 'opacity 0.2s ease',
        pointerEvents: 'none',
      });
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.style.opacity = '1';
    clearTimeout(toast._hideTimer);
    toast._hideTimer = setTimeout(() => {
      toast.style.opacity = '0';
    }, 3200);
  }

  function mountFloatingButton() {
    if (document.getElementById(BUTTON_ID)) return;

    const btn = document.createElement('button');
    btn.id = BUTTON_ID;
    btn.type = 'button';
    btn.textContent = '导出至卫戍CLI收件箱';
    btn.title = '导出当前攻略 JSON，放入本地 data/inbox/ 后运行 weishu-pipeline crawl --source heybox';

    Object.assign(btn.style, {
      position: 'fixed',
      right: '20px',
      bottom: '20px',
      zIndex: '99999',
      padding: '8px 14px',
      borderRadius: '999px',
      border: '1px solid rgba(245, 158, 11, 0.75)',
      background: 'rgba(15, 23, 42, 0.92)',
      color: '#fef3c7',
      fontSize: '12px',
      fontWeight: '600',
      fontFamily: 'system-ui, -apple-system, sans-serif',
      cursor: 'pointer',
      boxShadow: '0 4px 16px rgba(0, 0, 0, 0.32)',
      backdropFilter: 'blur(6px)',
      transition: 'transform 0.15s ease, background 0.15s ease',
    });

    btn.addEventListener('mouseenter', () => {
      btn.style.background = 'rgba(30, 41, 59, 0.98)';
      btn.style.transform = 'translateY(-1px)';
    });
    btn.addEventListener('mouseleave', () => {
      btn.style.background = 'rgba(15, 23, 42, 0.92)';
      btn.style.transform = 'translateY(0)';
    });

    btn.addEventListener('click', () => {
      try {
        const payload = extractCurrentPage();
        const filename = downloadJson(payload);
        showToast(
          `已导出 ${filename}（图片 ${payload.image_urls.length} 张），请移入 data/inbox/`
        );
      } catch (err) {
        console.error('[weishu-exporter] export failed:', err);
        showToast('导出失败，请查看控制台日志');
      }
    });

    document.body.appendChild(btn);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountFloatingButton);
  } else {
    mountFloatingButton();
  }
})();
