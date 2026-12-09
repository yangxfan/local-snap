(() => {
  if (window.__localSnapInjected) return;
  window.__localSnapInjected = true;

  let originalScrollX = 0;
  let originalScrollY = 0;
  let originalOverflow = '';
  let hiddenFixedElements = [];

  function findFixedElements() {
    const list = [];
    const all = document.querySelectorAll('*');
    for (const el of all) {
      const style = window.getComputedStyle(el);
      if (style.position === 'fixed' || style.position === 'sticky') {
        if (style.display !== 'none' && style.visibility !== 'hidden' && el.offsetHeight > 0) {
          list.push({
            el,
            oldVisibility: el.style.visibility
          });
        }
      }
    }
    return list;
  }

  function setFixedVisibility(hide) {
    if (hide) {
      if (hiddenFixedElements.length === 0) {
        hiddenFixedElements = findFixedElements();
      }
      hiddenFixedElements.forEach(item => {
        item.el.style.setProperty('visibility', 'hidden', 'important');
      });
    } else {
      hiddenFixedElements.forEach(item => {
        item.el.style.visibility = item.oldVisibility;
      });
    }
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.cmd === 'INIT_SCROLL') {
      originalScrollX = window.scrollX;
      originalScrollY = window.scrollY;
      originalOverflow = document.documentElement.style.overflow;

      // 临时隐藏滚动条避免出现在截图边缘
      document.documentElement.style.overflow = 'hidden';

      // 获取真实的视口尺寸（不包括滚动条）
      const viewportWidth = document.documentElement.clientWidth;
      const viewportHeight = document.documentElement.clientHeight;

      const totalHeight = Math.max(
          document.body.scrollHeight,
          document.documentElement.scrollHeight,
          document.body.offsetHeight,
          document.documentElement.offsetHeight
      );

      sendResponse({
        totalHeight,
        viewportHeight,
        viewportWidth,
        dpr: window.devicePixelRatio || 1
      });
    } else if (msg.cmd === 'SCROLL_TO') {
      setFixedVisibility(msg.hideFixed);
      window.scrollTo(0, msg.y);
      sendResponse({ actualY: window.scrollY });
    } else if (msg.cmd === 'RESTORE_PAGE') {
      setFixedVisibility(false);
      hiddenFixedElements = [];
      document.documentElement.style.overflow = originalOverflow;
      window.scrollTo(originalScrollX, originalScrollY);
      sendResponse({ ok: true });
    }
    return true;
  });
})();
