(function () {
  'use strict';

  const config = window.GBAKModellerConfig;
  if (!config || !['sandbox', 'production'].includes(config.mode) ||
      config.environment !== config.mode) return;
  const API_URL = config.apiURL;
  const PREFIX = config.storagePrefix;
  const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const TOKEN = /^[0-9a-f]{64}$/;
  const INVOICE = /^[1-9]\d{0,8}$/;
  const $ = id => document.getElementById(id);
  const root = $('payment-success');
  if (!root) return;
  const shared = window.GBAKDownload;
  if (!shared) return;

  const status = $('payment-status');
  const retry = $('payment-retry');
  const license = $('payment-license');
  const copy = $('payment-copy');
  const save = $('payment-save');
  const downloadStatus = $('payment-download-status');
  const cards = [...root.querySelectorAll('[data-payment-platform]')];
  let current = null;
  let checking = false;
  let downloading = false;

  function findOrder(invoiceId) {
    const matches = [];
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (!name || !name.startsWith(PREFIX)) continue;
      try {
        const record = JSON.parse(localStorage.getItem(name));
        if (record && typeof record.request_id === 'string' && ID.test(record.request_id) &&
            name === PREFIX + record.request_id && typeof record.delivery_token === 'string' &&
            TOKEN.test(record.delivery_token) && record.invoice_id === invoiceId &&
            Number.isFinite(record.created_at)) matches.push(record);
      } catch (_) { /* Ignore damaged records. */ }
    }
    return matches.length === 1 ? matches[0] : null;
  }

  async function getOrder(record) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const response = await fetch(API_URL, {
        method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        credentials: 'omit', redirect: 'follow', cache: 'no-store', signal: controller.signal,
        body: JSON.stringify({ action: 'get_order_v2', request_id: record.request_id,
          delivery_token: record.delivery_token })
      });
      if (!response.ok) throw new Error('HTTP');
      const result = await response.json();
      if (!result || typeof result !== 'object') throw new Error('RESPONSE');
      if (result.success !== true) {
        const error = new Error(typeof result.error === 'string' ? result.error : 'REQUEST_FAILED');
        error.retry = Number(result.retry_after_seconds);
        throw error;
      }
      if (result.environment !== config.environment || result.request_id !== record.request_id ||
          result.invoice_id !== record.invoice_id || result.amount !== config.amount || result.currency !== 'RUB' ||
          !['pending', 'expired', 'paid'].includes(result.status)) throw new Error('RESPONSE');
      if (result.status === 'paid' && !shared.isValidKey(result.license_key)) throw new Error('RESPONSE');
      return result;
    } finally { clearTimeout(timer); }
  }

  function rememberStatus(record, nextStatus) {
    // Update only the existing record; never persist the license key or recreate deleted data.
    try {
      const name = PREFIX + record.request_id;
      const existing = JSON.parse(localStorage.getItem(name));
      if (existing && existing.request_id === record.request_id &&
          existing.invoice_id === record.invoice_id && existing.delivery_token === record.delivery_token) {
        if (existing.last_status !== 'paid' || nextStatus === 'paid') {
          localStorage.setItem(name, JSON.stringify({ ...existing, last_status: nextStatus }));
        }
      }
    } catch (_) { /* A local storage write failure must not prevent delivery. */ }
  }

  function updateControls() {
    retry.disabled = checking || downloading;
    copy.disabled = !current || checking;
    save.disabled = !current || checking;
    cards.forEach(card => { card.disabled = !current || checking || downloading; });
  }

  function clearLicense() {
    current = null;
    license.hidden = true;
    $('payment-key').textContent = '';
    $('payment-invoice').textContent = '';
    $('payment-copy-status').textContent = '';
    downloadStatus.textContent = '';
    downloadStatus.classList.remove('download-error');
    updateControls();
  }

  function showLicense(result) {
    current = { invoice_id: result.invoice_id, key: result.license_key };
    $('payment-invoice').textContent = 'Номер заказа: ' + result.invoice_id;
    $('payment-key').textContent = current.key;
    status.textContent = 'Оплата подтверждена. Благодарим за приобретение лицензии!' +
      (config.mode === 'sandbox' ? ' Тестовый режим Sandbox.' : '');
    license.hidden = false;
    retry.hidden = true;
  }

  function wait(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

  async function checkOrder() {
    if (checking || downloading) return;
    checking = true;
    retry.hidden = true;
    clearLicense();
    status.textContent = 'Проверяем состояние заказа…';
    try {
      const ids = new URL(location.href).searchParams.getAll('InvId');
      if (ids.length !== 1 || !INVOICE.test(ids[0])) {
        status.textContent = 'Номер заказа не указан или указан некорректно. Вернитесь на страницу программы для проверки сохраненного заказа.';
        return;
      }
      let record;
      try { record = findOrder(ids[0]); }
      catch (_) {
        status.textContent = 'Не удалось прочитать сохраненные сведения о заказе. Откройте страницу в том же браузере, в котором была начата покупка, и разрешите хранение данных сайта.';
        retry.hidden = false;
        return;
      }
      if (!record) {
        status.textContent = 'В этом браузере нет сохраненных сведений о заказе. Откройте страницу в браузере, в котором была начата покупка, или напишите по указанному ниже адресу.';
        return;
      }
      // Initial request and up to three retries. Never treat a redirect as proof of payment.
      const delays = [0, 2000, 4000, 8000];
      for (const delay of delays) {
        if (delay) {
          status.textContent = 'Ожидаем подтверждения оплаты…';
          await wait(delay);
        }
        const result = await getOrder(record);
        rememberStatus(record, result.status);
        if (result.status === 'paid') { showLicense(result); return; }
      }
      status.textContent = 'Оплата пока не подтверждена. Если вы уже оплатили заказ, повторите проверку позднее. Повторно оплачивать заказ не требуется до уточнения его состояния.';
      retry.hidden = false;
    } catch (error) {
      if (error.message === 'ORDER_NOT_FOUND') {
        status.textContent = 'Заказ не найден или недоступен. Вернитесь на страницу программы или напишите по указанному ниже адресу.';
      } else if (error.message === 'LICENSE_INACTIVE') {
        status.textContent = 'Лицензия недействительна. Напишите по указанному ниже адресу.';
      } else {
        status.textContent = 'Не удалось проверить состояние заказа. Повторите попытку позднее.';
        retry.hidden = false;
      }
    } finally {
      checking = false;
      updateControls();
    }
  }

  retry.addEventListener('click', checkOrder);
  copy.addEventListener('click', async () => {
    if (!current) return;
    try {
      await navigator.clipboard.writeText(current.key);
      $('payment-copy-status').textContent = 'Ключ скопирован.';
    } catch (_) {
      $('payment-copy-status').textContent = 'Не удалось скопировать ключ автоматически. Выделите и скопируйте его вручную.';
    }
  });
  save.addEventListener('click', () => {
    if (!current) return;
    const lines = ['GBAK BPMN Modeller',
      config.mode === 'sandbox' ? 'Тестовая лицензия Sandbox' : 'Коммерческая лицензия',
      'Номер заказа: ' + current.invoice_id,
      'Лицензионный ключ: ' + current.key, '', 'Для активации приложения введите лицензионный ключ. Храните его в надежном месте.'];
    const href = URL.createObjectURL(new Blob([lines.join('\n') + '\n'], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = href; link.download = 'GBAK-license-' + current.invoice_id + '.txt';
    document.body.append(link);
    try { link.click(); } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(href), 60000); }
  });
  cards.forEach(card => card.addEventListener('click', async () => {
    const platform = card.dataset.paymentPlatform;
    if (!current || checking || downloading || !shared.hasPlatform(platform)) return;
    downloading = true;
    updateControls();
    downloadStatus.classList.remove('download-error');
    downloadStatus.textContent = 'Проверяем лицензионный ключ…';
    try {
      const mode = await shared.download(current.key, platform);
      downloadStatus.textContent = mode === 'simulation' ?
        'Начато скачивание тестового файла.' : 'Запрошено скачивание программы.';
    } catch (error) {
      downloadStatus.classList.add('download-error');
      downloadStatus.textContent = shared.errorMessage(error);
    } finally { downloading = false; updateControls(); }
  }));
  clearLicense();
  checkOrder();
}());
