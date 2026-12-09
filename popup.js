const btnFull = document.getElementById('btn-full');
const btnVisible = document.getElementById('btn-visible');
const statusEl = document.getElementById('status');

async function startCapture(mode) {
  btnFull.disabled = true;
  btnVisible.disabled = true;
  statusEl.textContent = mode === 'full' ? '正在滚动并拼接页面，请勿操作...' : '正在截取当前画面...';

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || tab.url.startsWith('chrome://') || tab.url.startsWith('edge://')) {
    statusEl.textContent = '❌ 浏览器系统页面不支持截图';
    btnFull.disabled = false;
    btnVisible.disabled = false;
    return;
  }

  chrome.runtime.sendMessage({ action: 'START_CAPTURE', mode, tabId: tab.id }, (res) => {
    if (res && res.error) {
      statusEl.textContent = '❌ ' + res.error;
      btnFull.disabled = false;
      btnVisible.disabled = false;
    } else {
      window.close();
    }
  });
}

btnFull.addEventListener('click', () => startCapture('full'));
btnVisible.addEventListener('click', () => startCapture('visible'));
