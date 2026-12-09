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
    // Chrome 限制：MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND = 2 次/秒，所以需要至少 500ms 间隔
    await new Promise((r) => setTimeout(r, 600));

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

  // 使用 URL 参数传递元数据，避免 chrome.storage.local 配额限制
  const metadata = {
    type: 'segments',
    totalHeight,
    viewportWidth,
    dpr,
    segmentCount: captures.length
  };

  // 将截图数据存储到编辑器页面的 IndexedDB（由编辑器自己管理）
  // 通过 URL 参数告知编辑器需要接收数据
  const editorUrl = chrome.runtime.getURL('editor.html') + '?mode=receive';
  const editorTab = await chrome.tabs.create({ url: editorUrl });

  // 等待编辑器页面加载完成
  await waitForEditorReady(editorTab.id);

  // 分批发送截图数据到编辑器
  await chrome.tabs.sendMessage(editorTab.id, {
    cmd: 'INIT_SEGMENTS',
    metadata
  });

  for (let i = 0; i < captures.length; i++) {
    await chrome.tabs.sendMessage(editorTab.id, {
      cmd: 'ADD_SEGMENT',
      index: i,
      segment: captures[i]
    });
  }

  await chrome.tabs.sendMessage(editorTab.id, {
    cmd: 'SEGMENTS_COMPLETE'
  });
}

async function openEditorWithImage(dataUrl) {
  // 单张图片通过 URL 参数传递模式标识，数据通过消息传递
  const editorUrl = chrome.runtime.getURL('editor.html') + '?mode=single';
  const editorTab = await chrome.tabs.create({ url: editorUrl });

  // 等待编辑器加载完成
  await waitForEditorReady(editorTab.id);

  await chrome.tabs.sendMessage(editorTab.id, {
    cmd: 'LOAD_SINGLE_IMAGE',
    dataUrl
  });
}

// 等待编辑器页面加载就绪
async function waitForEditorReady(tabId, maxWait = 5000) {
  const startTime = Date.now();

  while (Date.now() - startTime < maxWait) {
    try {
      // 尝试发送 ping 消息
      const response = await chrome.tabs.sendMessage(tabId, { cmd: 'PING' });
      if (response && response.ready) {
        return; // 编辑器已就绪
      }
    } catch (err) {
      // 页面还未加载完成，继续等待
    }

    // 等待 50ms 后重试
    await new Promise(r => setTimeout(r, 50));
  }

  // 超时后仍然继续（作为 fallback）
  console.warn('Editor ready timeout, proceeding anyway');
}
