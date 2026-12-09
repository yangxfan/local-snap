chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === 'START_CAPTURE') {
    handleCapture(msg.mode, msg.tabId)
        .then(() => sendResponse({ success: true }))
        .catch((err) => sendResponse({ error: err.message }));
    return true;
  }
});

async function handleCapture(mode, tabId) {
  if (mode === 'visible') {
    const dataUrl = await chrome.tabs.captureVisibleTab(null, { format: 'png' });
    await openEditorWithImage(dataUrl);
    return;
  }

  // 注入 content.js 获取页面尺寸并执行分段滚动截图
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content.js']
  });

  const initInfo = await chrome.tabs.sendMessage(tabId, { cmd: 'INIT_SCROLL' });
  const { totalHeight, viewportHeight, viewportWidth, dpr } = initInfo;

  const captures = [];
  let currentY = 0;

  while (currentY < totalHeight) {
    const scrollResult = await chrome.tabs.sendMessage(tabId, {
      cmd: 'SCROLL_TO',
      y: currentY,
      hideFixed: currentY > 0 // 首屏保留顶部导航栏，后续滚动隐藏悬浮元素
    });

    // 等待页面重绘与懒加载渲染稳定（避免触发 Chrome captureVisibleTab 频率限制）
    await new Promise((r) => setTimeout(r, 320));

    const dataUrl = await chrome.tabs.captureVisibleTab(null, { format: 'png' });
    captures.push({
      dataUrl,
      y: scrollResult.actualY,
      viewportHeight,
      viewportWidth
    });

    currentY += viewportHeight;
  }

  // 恢复页面原始滚动条与悬浮元素
  await chrome.tabs.sendMessage(tabId, { cmd: 'RESTORE_PAGE' });

  // 在 Offscreen/或直接传给编辑器拼接（传分段数据给 editor.html 拼接可避免 Service Worker 限制）
  await chrome.storage.local.set({
    snapPayload: {
      type: 'segments',
      captures,
      totalHeight,
      viewportWidth,
      dpr
    }
  });

  await chrome.tabs.create({ url: chrome.runtime.getURL('editor.html') });
}

async function openEditorWithImage(dataUrl) {
  await chrome.storage.local.set({
    snapPayload: {
      type: 'single',
      dataUrl
    }
  });
  await chrome.tabs.create({ url: chrome.runtime.getURL('editor.html') });
}
