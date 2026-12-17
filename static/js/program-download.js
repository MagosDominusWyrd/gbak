(function () {
  'use strict';

  const root = document.getElementById('program-download');
  if (!root) return;
  const shared = window.GBAKDownload;
  if (!shared) return;

  const dialog = root.querySelector('#download-dialog');
  const form = root.querySelector('#download-form');
  const keyField = root.querySelector('#download-license-key');
  const submit = root.querySelector('#download-submit');
  const close = root.querySelector('#download-close');
  const platformLabel = root.querySelector('#download-platform');
  const status = root.querySelector('#download-status');
  let platform = null;
  let busy = false;

  function message(text, isError) {
    status.textContent = text;
    status.classList.toggle('download-error', Boolean(isError));
  }

  function updateControls() {
    submit.disabled = busy || !keyField.value.trim();
    keyField.readOnly = busy;
    close.disabled = busy;
  }

  function reset() {
    keyField.value = '';
    platform = null;
    message('', false);
    updateControls();
  }

  function open(platformName) {
    if (!shared.hasPlatform(platformName) || busy || dialog.open) return;
    reset();
    platform = platformName;
    platformLabel.textContent = shared.platformLabel(platform);
    dialog.showModal();
    keyField.focus();
  }

  root.querySelectorAll('[data-download-platform]').forEach(button => {
    button.addEventListener('click', () => open(button.dataset.downloadPlatform));
    button.disabled = false;
  });
  close.addEventListener('click', () => { if (!busy) dialog.close(); });
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  dialog.addEventListener('close', reset);
  keyField.addEventListener('input', () => { message('', false); updateControls(); });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !platform) return;
    const key = keyField.value.trim().toUpperCase();
    if (!shared.isValidKey(key)) {
      message(shared.errorMessage(new Error('INVALID_KEY'), true), true);
      return;
    }
    const selectedPlatform = platform;
    busy = true;
    updateControls();
    message('Проверяем лицензионный ключ…', false);
    try {
      const mode = await shared.download(key, selectedPlatform);
      keyField.value = '';
      message(mode === 'simulation'
        ? 'Лицензионный ключ подтвержден. Начато скачивание тестового файла.'
        : 'Лицензионный ключ подтвержден. Запрошено скачивание программы.', false);
    } catch (error) {
      message(shared.errorMessage(error, true), true);
    } finally {
      busy = false;
      updateControls();
    }
  });
  updateControls();
}());
