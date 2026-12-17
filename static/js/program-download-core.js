(function () {
  'use strict';

  const config = window.GBAKModellerConfig;
  if (!config || !['sandbox', 'production'].includes(config.mode) ||
      config.environment !== config.mode) return;
  const API_URL = config.apiURL;
  const LICENSE = /^GBAK-[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/;
  const PLATFORMS = config.platforms;
  async function requestDownload(key, selectedPlatform) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const response = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        credentials: 'omit', redirect: 'follow', cache: 'no-store',
        signal: controller.signal,
        body: JSON.stringify({ action: 'download', license_key: key, platform: selectedPlatform })
      });
      if (!response.ok) throw new Error('HTTP');
      const result = await response.json();
      if (!result || typeof result !== 'object') throw new Error('RESPONSE');
      if (result.success !== true) {
        const error = new Error(typeof result.error === 'string' ? result.error : 'REQUEST_FAILED');
        error.retry = Number(result.retry_after_seconds);
        throw error;
      }
      if (result.environment !== config.environment || result.platform !== selectedPlatform) throw new Error('RESPONSE');
      return result;
    } finally {
      clearTimeout(timer);
    }
  }

  function downloadFile(result, selectedPlatform) {
    const target = PLATFORMS[selectedPlatform];
    const link = document.createElement('a');
    let objectURL = null;
    if (config.mode === 'sandbox' &&
        result.mode === 'simulation' &&
        result.filename === target.filename) {
      const content = 'GBAK BPMN Modeller\n' + target.label + '\nТестовый дистрибутив Sandbox.\nЭто текстовый файл для проверки скачивания, а не установщик.\n';
      objectURL = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
      link.href = objectURL;
      link.download = target.filename;
    } else if (result.mode === 'release' && typeof result.download_url === 'string') {
      const url = new URL(result.download_url);
      if (url.origin !== 'https://github.com' || url.username || url.password || url.search || url.hash ||
          !/^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/releases\/(?:latest\/)?download\/.+/.test(url.pathname)) {
        throw new Error('RESPONSE');
      }
      link.href = url.href;
      link.rel = 'noopener noreferrer';
      link.referrerPolicy = 'no-referrer';
      link.target = '_blank';
    } else {
      throw new Error('RESPONSE');
    }
    link.hidden = true;
    document.body.append(link);
    try { link.click(); } finally {
      link.remove();
      if (objectURL) setTimeout(() => URL.revokeObjectURL(objectURL), 60000);
    }
  }

  function errorMessage(error, allowKeyCorrection = false) {
    if (['INVALID_KEY', 'LICENSE_INACTIVE'].includes(error.message)) {
      return allowKeyCorrection
        ? 'Не удалось подтвердить действительность лицензионного ключа. Проверьте правильность его ввода. Если проблема сохраняется, напишите по указанному ниже адресу электронной почты.'
        : 'Не удалось подтвердить действительность лицензионного ключа. Напишите по указанному ниже адресу электронной почты.';
    }
    if (error.message === 'RATE_LIMIT_EXCEEDED') {
      const seconds = Number.isFinite(error.retry) && error.retry > 0 ? Math.ceil(error.retry) : 60;
      return 'Слишком много запросов. Повторите попытку через ' + seconds + ' сек.';
    }
    return 'Не удалось выполнить скачивание. Повторите попытку позднее. Если проблема сохраняется, напишите по указанному ниже адресу электронной почты.';
  }

  function isValidKey(key) {
    return typeof key === 'string' && LICENSE.test(key);
  }

  function hasPlatform(platform) {
    return Object.hasOwn(PLATFORMS, platform);
  }

  function platformLabel(platform) {
    return hasPlatform(platform) ? PLATFORMS[platform].label : '';
  }

  async function download(key, platform) {
    if (!isValidKey(key)) throw new Error('INVALID_KEY');
    if (!hasPlatform(platform)) throw new Error('RESPONSE');
    const result = await requestDownload(key, platform);
    downloadFile(result, platform);
    return result.mode;
  }

  window.GBAKDownload = Object.freeze({ isValidKey, hasPlatform, platformLabel, download, errorMessage });
}());
