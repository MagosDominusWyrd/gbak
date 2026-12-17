(function () {
  'use strict';
  const config = window.GBAKModellerConfig;
  if (!config || !['sandbox', 'production'].includes(config.mode) ||
      config.environment !== config.mode) return;
  const API_URL = config.apiURL;
  const PREFIX = config.storagePrefix;
  const OFFER_VERSION = config.offerVersion;
  const EULA_VERSION = config.eulaVersion;
  const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const TOKEN = /^[0-9a-f]{64}$/;
  const INVOICE = /^[1-9]\d{0,8}$/;
  const LICENSE = /^GBAK-[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/;
  const $ = id => document.getElementById(id);
  const root = $('checkout-v2');
  if (!root) return;
  const dialog = $('checkout-dialog'), form = $('program-checkout-form');
  const agreement = $('checkout-agreement'), button = $('checkout-button');
  const status = $('checkout-status'), storageMessage = $('checkout-storage-message');
  const openButton = $('checkout-open'), closeButton = $('checkout-close');
  const section = $('checkout-orders'), list = $('checkout-order-list');
  const delivery = $('checkout-delivery'), deliveryStatus = $('checkout-delivery-status');
  let selected = null, submitting = false, reading = false;
  let storageAvailable = false;
  const refreshingOrders = new Set(), failedRefreshes = new Set();

  function validRecord(record) {
    return record && typeof record.request_id === 'string' && ID.test(record.request_id) &&
      typeof record.delivery_token === 'string' && TOKEN.test(record.delivery_token) &&
      (record.invoice_id === null || (typeof record.invoice_id === 'string' && INVOICE.test(record.invoice_id))) &&
      Number.isFinite(record.created_at) &&
      (record.last_status === undefined || ['pending','expired','paid'].includes(record.last_status));
  }
  function readOrders() {
    const records = [];
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (!name || !name.startsWith(PREFIX)) continue;
      try {
        const record = JSON.parse(localStorage.getItem(name));
        if (validRecord(record) && name === PREFIX + record.request_id) records.push(record);
      } catch (_) { /* Ignore damaged records, never overwrite them. */ }
    }
    return records.sort((a,b) => b.created_at - a.created_at);
  }
  function saveOrder(record) {
    const name = PREFIX + record.request_id;
    const serialized = JSON.stringify({ request_id:record.request_id, delivery_token:record.delivery_token,
      invoice_id:record.invoice_id, created_at:record.created_at, last_status:record.last_status });
    try {
      localStorage.setItem(name, serialized);
      if (localStorage.getItem(name) !== serialized) throw new Error('STORAGE');
    } catch (_) { throw new Error('STORAGE'); }
  }
  // Refresh only an existing browser record. Do not persist license keys or
  // overwrite a paid state with an earlier pending response from another tab.
  function rememberOrderStatus(record, result) {
    const name = PREFIX + record.request_id;
    const existing = JSON.parse(localStorage.getItem(name));
    if (!validRecord(existing) || existing.request_id !== record.request_id ||
        existing.delivery_token !== record.delivery_token ||
        (existing.invoice_id && existing.invoice_id !== result.invoice_id)) throw new Error('STORAGE');
    if (existing.last_status === 'paid' && result.status !== 'paid') return existing;
    const updated = {...existing, invoice_id:result.invoice_id,last_status:result.status};
    if (existing.invoice_id !== updated.invoice_id || existing.last_status !== updated.last_status) saveOrder(updated);
    return updated;
  }
  function newOrder() {
    if (!window.crypto || !window.crypto.randomUUID || !window.crypto.getRandomValues) throw new Error('CRYPTO');
    const record = {request_id:crypto.randomUUID(),
      delivery_token:Array.from(crypto.getRandomValues(new Uint8Array(32)), x=>x.toString(16).padStart(2,'0')).join(''),
      invoice_id:null, created_at:Date.now()};
    saveOrder(record); // Must succeed before any order creation or payment redirect.
    return record;
  }
  function showStorageError() {
    storageMessage.textContent = 'Не удалось сохранить или прочитать заказ в браузере. Разрешите хранение данных сайта и повторите попытку.';
  }
  function initializeStorage() {
    try {
      const probe = PREFIX + 'probe';
      localStorage.setItem(probe,'1');
      if (localStorage.getItem(probe) !== '1') throw new Error('STORAGE');
      localStorage.removeItem(probe);
      storageAvailable = true;
      openButton.disabled = false;
      renderOrders();
    } catch (_) { storageAvailable = false; openButton.disabled = true; showStorageError(); }
  }
  function el(tag, text, cls) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  }
  function action(text, handler) {
    const node = el('button', text, 'checkout-primary-button');
    node.type = 'button'; node.addEventListener('click', handler);
    return node;
  }
  function renderOrders() {
    let records;
    try { records = readOrders(); } catch (_) { showStorageError(); return; }
    list.replaceChildren(); section.hidden = !records.length;
    for (const record of records) {
      const row = el('div', null, 'checkout-order-row');
      row.append(el('strong', record.invoice_id ? 'Заказ № ' + record.invoice_id : 'Незавершенное оформление заказа'));
      row.append(el('p', new Date(record.created_at).toLocaleString('ru-RU'), 'checkout-note'));
      if(record.last_status) row.append(el('p', 'Последнее состояние: '+({pending:'ожидает оплаты',expired:'срок ожидания истек',paid:'оплачен'}[record.last_status]), 'checkout-note'));
      const isRefreshing = refreshingOrders.has(record.request_id) && record.last_status !== 'paid';
      const refreshFailed = failedRefreshes.has(record.request_id) && record.last_status !== 'paid';
      if (isRefreshing) row.append(el('p', 'Проверяем состояние заказа…', 'checkout-note'));
      else if (refreshFailed) row.append(el('p', 'Не удалось обновить состояние. Проверьте заказ перед продолжением оплаты.', 'checkout-note'));
      const actions = el('div', null, 'checkout-order-actions');
      const check = action(record.last_status === 'paid' ? 'Получить лицензию' : 'Проверить заказ / получить ключ', () => checkOrder(record, false));
      const resume = action('Продолжить оформление / оплату', () => openDialog(record));
      check.disabled = reading || submitting || isRefreshing; resume.disabled = reading || submitting;
      actions.append(check); if(record.last_status!=='paid' && !isRefreshing && !refreshFailed) actions.append(resume); row.append(actions); list.append(row);
    }
  }
  function updateForm() {
    button.disabled = submitting || !agreement.checked;
    closeButton.disabled = submitting; agreement.disabled = submitting;
    openButton.disabled = !storageAvailable || submitting || reading;
  }
  function openDialog(record) {
    if (submitting || reading || (record && refreshingOrders.has(record.request_id))) return;
    selected = record || null;
    agreement.checked = false; status.textContent = ''; updateForm();
    dialog.showModal(); agreement.focus();
  }
  async function api(actionName, record, termsAccepted) {
    const payload = {action:actionName,request_id:record.request_id,delivery_token:record.delivery_token};
    if (actionName === 'create_order_v2') {
      if (termsAccepted !== true) throw new Error('ORDER_TERMS_REQUIRED');
      Object.assign(payload,{terms_accepted:true,offer_version:OFFER_VERSION,eula_version:EULA_VERSION});
    }
    const controller = new AbortController();
    const timer = setTimeout(()=>controller.abort(),25000);
    try {
      const response = await fetch(API_URL, {method:'POST', headers:{'Content-Type':'text/plain;charset=UTF-8'},
        credentials:'omit', redirect:'follow', cache:'no-store', signal:controller.signal,
        body:JSON.stringify(payload)});
      if (!response.ok) throw new Error('HTTP');
      const result = await response.json();
      if (!result || typeof result !== 'object') throw new Error('RESPONSE');
      if (result.success !== true) {
        const error = new Error(typeof result.error === 'string' ? result.error : 'REQUEST_FAILED');
        error.retry = Number(result.retry_after_seconds); throw error;
      }
      if (result.request_id !== record.request_id || result.environment !== config.environment ||
          result.currency !== 'RUB' || result.amount !== config.amount || typeof result.invoice_id !== 'string' ||
          !INVOICE.test(result.invoice_id) || (record.invoice_id && record.invoice_id !== result.invoice_id) ||
          !['pending','expired','paid'].includes(result.status)) throw new Error('RESPONSE');
      return result;
    } finally { clearTimeout(timer); }
  }
  function errorMessage(error) {
    if (error.message === 'STORAGE') return 'Не удалось сохранить данные заказа. Переход к оплате невозможен.';
    if (error.message === 'CRYPTO') return 'Откройте сайт в современном браузере по HTTPS или на localhost.';
    if (error.message === 'RATE_LIMIT_EXCEEDED') return 'Превышен лимит создания заказов. Повторите попытку через ' + (Number.isFinite(error.retry) ? Math.max(1,Math.ceil(error.retry/60)) : 10) + ' мин.';
    if (error.message === 'SANDBOX_ORDER_LIMIT') return 'Исчерпан диапазон тестовых заказов. Обратитесь к администратору тестового контура.';
    if (error.message === 'SALES_DISABLED') return 'Приобретение лицензии временно недоступно.';
    if (error.message === 'ORDER_LIMIT') return 'Оформление новых заказов временно недоступно. Напишите по адресу: i.kartyushev@gbak.space.';
    if (error.message === 'PAYMENT_CONFIGURATION_ERROR') return 'Оплата временно недоступна. Напишите по адресу: i.kartyushev@gbak.space.';
    if (error.message === 'ORDER_NOT_FOUND') return 'Заказ не найден или недоступен. Если оформление было прервано, продолжите его из списка заказов.';
    if (error.message === 'ORDER_TERMS_REQUIRED') return 'Для оформления заказа необходимо принять условия публичной оферты и лицензионного соглашения.';
    if (error.message === 'ORDER_TERMS_VERSION_MISMATCH') return 'Редакции документов изменились или не совпадают с действующими. Обновите страницу, ознакомьтесь с условиями и повторите попытку.';
    if (error.message === 'ORDER_TERMS_RESTART') return 'Продолжить оплату этого заказа невозможно. Закройте окно и проверьте состояние заказа в списке. Если оплата не производилась, оформите новый заказ. Если оплата уже производилась, не оплачивайте повторно и напишите по адресу: i.kartyushev@gbak.space.';
    if (error.message === 'ORDER_CONFIGURATION_ERROR') return 'Оформление заказа временно недоступно. Напишите по адресу: i.kartyushev@gbak.space.';
    if (error.message === 'LICENSE_INACTIVE') return 'Лицензия недействительна.';
    return 'Не удалось получить сведения от сервера. Повторите попытку с тем же заказом.';
  }
  function checkedPaymentURL(result) {
    if (typeof result.payment_url !== 'string') throw new Error('RESPONSE');
    const url = new URL(result.payment_url);
    const isSandbox = config.mode === 'sandbox';
    const allowedParams = [
      'MerchantLogin',
      'OutSum',
      'InvId',
      'Description',
      'SignatureValue'
    ];
    if (isSandbox) allowedParams.push('IsTest');

    if (url.origin !== 'https://auth.robokassa.ru' ||
        url.pathname !== '/Merchant/Index.aspx' ||
        url.username || url.password || url.hash ||
        (isSandbox
          ? url.searchParams.get('IsTest') !== '1'
          : url.searchParams.has('IsTest')) ||
        url.searchParams.get('InvId') !== result.invoice_id ||
        url.searchParams.get('OutSum') !== config.amount.toFixed(2) ||
        [...url.searchParams.keys()].some(k => !allowedParams.includes(k))) {
      throw new Error('RESPONSE');
    }
    return url.href;
  }
  // The invoice is only a locator. The license page checks the browser's
  // order secret and confirms payment with the server before showing a key.
  function goToLicense(record) {
    if (!record.invoice_id || !INVOICE.test(record.invoice_id)) throw new Error('RESPONSE');
    const url = new URL(root.dataset.licensePage, window.location.href);
    if (url.origin !== window.location.origin) throw new Error('RESPONSE');
    url.searchParams.set('InvId', record.invoice_id);
    window.location.assign(url.href);
  }
  async function checkOrder(record, poll) {
    if (reading || submitting || (!poll && refreshingOrders.has(record.request_id) && record.last_status !== 'paid')) return;
    reading = true; delivery.hidden = false;
    deliveryStatus.textContent = 'Проверяем состояние заказа…'; renderOrders(); updateForm();
    try {
      if (record.last_status === 'paid' && record.invoice_id) {goToLicense(record); return;}
      for (let attempt=0; attempt < (poll ? 8 : 1); attempt++) {
        const result = await api('get_order_v2',record);
        try {record=rememberOrderStatus(record,result); failedRefreshes.delete(record.request_id);} catch (_) {showStorageError(); failedRefreshes.add(record.request_id);}
        if (result.status === 'paid') {
          if (typeof result.license_key !== 'string' || !LICENSE.test(result.license_key)) throw new Error('RESPONSE');
          if (!record.invoice_id) throw new Error('STORAGE');
          goToLicense(record); return;
        }
        deliveryStatus.textContent = 'Заказ № '+result.invoice_id+ (result.status==='expired' ? ': срок ожидания истек. Подтверждение оплаты не получено.' : ': подтверждение оплаты пока не получено.');
        if (!poll || attempt===7) return;
        await new Promise(resolve=>setTimeout(resolve,3000));
      }
    } catch (error) {if (record.invoice_id) failedRefreshes.add(record.request_id); deliveryStatus.textContent=errorMessage(error);}
    finally {reading=false; renderOrders(); updateForm();}
  }
  // One pass over known unresolved orders on entry or return. Never create
  // orders, reveal license keys or poll periodically in this background check.
  async function refreshOrders() {
    if (!storageAvailable || reading || submitting || refreshingOrders.size || dialog.open || document.visibilityState === 'hidden') return;
    let records;
    try { records = readOrders().filter(record => record.invoice_id && record.last_status !== 'paid'); }
    catch (_) {showStorageError(); return;}
    if (!records.length) {renderOrders(); return;}
    // Background checks reserve only the affected rows, not the whole checkout.
    for (const record of records) refreshingOrders.add(record.request_id);
    renderOrders();
    try {
      for (const record of records) {
        try {
          const result = await api('get_order_v2',record);
          if (result.status === 'paid' && (typeof result.license_key !== 'string' || !LICENSE.test(result.license_key))) throw new Error('RESPONSE');
          rememberOrderStatus(record,result);
          failedRefreshes.delete(record.request_id);
        } catch (_) {failedRefreshes.add(record.request_id);}
        finally {refreshingOrders.delete(record.request_id); renderOrders();}
      }
    } finally {
      for (const record of records) refreshingOrders.delete(record.request_id);
      renderOrders();
    }
  }
  openButton.addEventListener('click',()=>openDialog(null));
  closeButton.addEventListener('click',()=>{if(!submitting)dialog.close();});
  dialog.addEventListener('cancel',e=>{if(submitting)e.preventDefault();});
  agreement.addEventListener('change',updateForm);
  form.addEventListener('submit',async e=>{
    e.preventDefault(); if(submitting||reading||!agreement.checked||
      (selected && refreshingOrders.has(selected.request_id)))return;
    const termsAccepted = agreement.checked === true;
    if (!termsAccepted) return;
    submitting=true; updateForm(); status.textContent='Получение заказа…'; renderOrders();
    let paidRecord = null;
    let newlyCreated = false;
    try {
      if (!selected) { selected=newOrder(); newlyCreated=true; }
      else saveOrder(selected); // Verify persistence before returning to payment.
      const result=await api('create_order_v2',selected,termsAccepted);
      selected={...selected,invoice_id:result.invoice_id,last_status:result.status}; saveOrder(selected);
      if(result.status==='paid'){paidRecord=selected; dialog.close();}
      else {const url=checkedPaymentURL(result); window.location.assign(url);}
    } catch(error){
      if (error.message === 'SALES_DISABLED' && newlyCreated && selected && !selected.invoice_id) {
        try {
          const name = PREFIX + selected.request_id;
          const existing = JSON.parse(localStorage.getItem(name));
          if (validRecord(existing) && existing.request_id === selected.request_id &&
              existing.delivery_token === selected.delivery_token && existing.invoice_id === null &&
              existing.last_status === undefined) {
            localStorage.removeItem(name);
            selected = null;
          }
        } catch (_) { showStorageError(); }
      }
      status.textContent=errorMessage(error);
    }
    finally{submitting=false;updateForm();renderOrders();}
    if(paidRecord)checkOrder(paidRecord,false);
  });
  window.addEventListener('storage',e=>{if(!e.key||e.key.startsWith(PREFIX))renderOrders();});
  function onReturn() {
    try {
      const id=new URL(location.href).searchParams.get('InvId');
      if(id&&INVOICE.test(id)) {const record=readOrders().find(x=>x.invoice_id===id);if(record){checkOrder(record,true);return true;}}
    } catch (_) {showStorageError();}
    return false;
  }
  window.addEventListener('pageshow',e=>{if(e.persisted){if(dialog.open)dialog.close();submitting=false;updateForm();renderOrders();if(!onReturn())refreshOrders();}});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refreshOrders();});
  initializeStorage(); if(!onReturn())refreshOrders();
})();
