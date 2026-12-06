document.addEventListener('DOMContentLoaded', () => {
  const maxDepthEl = document.getElementById('maxDepth');
  const hybridModeEl = document.getElementById('hybridMode');
  const apiKeyEl = document.getElementById('apiKey');
  const statusEl = document.getElementById('status');

  chrome.storage.local.get(
    { maxDepth: 9, hybridMode: false, apiKey: '' },
    (items) => {
      maxDepthEl.value = String(items.maxDepth);
      hybridModeEl.checked = Boolean(items.hybridMode);
      apiKeyEl.value = items.apiKey || '';
    }
  );

  document.getElementById('saveBtn').addEventListener('click', () => {
    chrome.storage.local.set(
      {
        maxDepth: Number(maxDepthEl.value),
        hybridMode: hybridModeEl.checked,
        apiKey: apiKeyEl.value.trim()
      },
      () => {
        statusEl.textContent = '✓ บันทึกเรียบร้อยแล้ว';
        setTimeout(() => (statusEl.textContent = ''), 2000);
      }
    );
  });

  document.getElementById('resetLockBtn').addEventListener('click', () => {
    chrome.storage.local.set({ boardRect: null }, () => {
      statusEl.textContent = '✓ ล้างค่ากรอบกระดานแล้ว';
      setTimeout(() => (statusEl.textContent = ''), 2000);
    });
  });
});
