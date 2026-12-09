// This is a rewrite to fix the auto-scroll crop issue
// Will replace editor.js once verified

const mainCanvas = document.getElementById('main-canvas');
const overlayCanvas = document.getElementById('overlay-canvas');
const ctx = mainCanvas.getContext('2d', { willReadFrequently: true });
const oCtx = overlayCanvas.getContext('2d');

const cropActions = document.getElementById('crop-actions');
const colorPicker = document.getElementById('color-picker');
const sizePicker = document.getElementById('size-picker');
const toastEl = document.getElementById('toast');
const canvasWrapper = document.querySelector('.canvas-wrapper');
const workspace = document.querySelector('.workspace');

let currentTool = 'crop';
let isDrawing = false;
let startX = 0, startY = 0;
let cropRect = null;
let historyStack = [];
let cropHandles = null;
let activeHandle = null;
let autoScrollInterval = null;
let lastMouseClientX = 0;
let lastMouseClientY = 0;

function showToast(text) {
  toastEl.textContent = text;
  toastEl.style.opacity = '1';
  setTimeout(() => { toastEl.style.opacity = '0'; }, 2000);
}

function saveHistory() {
  if (historyStack.length >= 15) historyStack.shift();
  historyStack.push(mainCanvas.toDataURL('image/png'));
}

function syncOverlaySize() {
  overlayCanvas.width = mainCanvas.width;
  overlayCanvas.height = mainCanvas.height;
}

// Handle window resize to reposition crop handles
window.addEventListener('resize', () => {
  if (cropRect && currentTool === 'crop' && cropActions.style.display !== 'none') {
    positionCropHandles();
  }
});

// Handle scroll to reposition crop handles
workspace.addEventListener('scroll', () => {
  if (cropRect && currentTool === 'crop' && cropActions.style.display !== 'none') {
    positionCropHandles();
  }
});

async function initEditor() {
  const urlParams = new URLSearchParams(window.location.search);
  const mode = urlParams.get('mode');

  if (mode === 'single' || mode === 'receive') {
    // Wait for data from background script via message passing
    return;
  }

  // Legacy fallback: try chrome.storage.local (for backward compatibility)
  const { snapPayload } = await chrome.storage.local.get('snapPayload');
  if (!snapPayload) return;

  if (snapPayload.type === 'single') {
    const img = await loadImage(snapPayload.dataUrl);
    mainCanvas.width = img.width;
    mainCanvas.height = img.height;
    ctx.drawImage(img, 0, 0);
  } else if (snapPayload.type === 'segments') {
    const { captures, totalHeight, viewportWidth, dpr } = snapPayload;
    mainCanvas.width = Math.round(viewportWidth * dpr);
    mainCanvas.height = Math.min(Math.round(totalHeight * dpr), 32000);

    for (const seg of captures) {
      const img = await loadImage(seg.dataUrl);
      ctx.drawImage(img, 0, Math.round(seg.y * dpr));
    }
  }

  syncOverlaySize();
  saveHistory();
  chrome.storage.local.remove('snapPayload');
}

// Message listener for receiving screenshot data from background script
let segmentMetadata = null;
let receivedSegments = [];

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.cmd === 'PING') {
    // Respond immediately to indicate editor is ready
    sendResponse({ ready: true });
    return;
  } else if (msg.cmd === 'LOAD_SINGLE_IMAGE') {
    loadImage(msg.dataUrl).then(img => {
      mainCanvas.width = img.width;
      mainCanvas.height = img.height;
      ctx.drawImage(img, 0, 0);
      syncOverlaySize();
      saveHistory();
      sendResponse({ success: true });
    }).catch(err => {
      console.error('Failed to load image:', err);
      sendResponse({ error: err.message });
    });
    return true;
  } else if (msg.cmd === 'INIT_SEGMENTS') {
    segmentMetadata = msg.metadata;
    receivedSegments = [];
    sendResponse({ success: true });
  } else if (msg.cmd === 'ADD_SEGMENT') {
    receivedSegments[msg.index] = msg.segment;
    sendResponse({ success: true });
  } else if (msg.cmd === 'SEGMENTS_COMPLETE') {
    const { totalHeight, viewportWidth, dpr } = segmentMetadata;
    mainCanvas.width = Math.round(viewportWidth * dpr);
    mainCanvas.height = Math.min(Math.round(totalHeight * dpr), 32000);

    Promise.all(receivedSegments.map(seg => loadImage(seg.dataUrl)))
      .then(images => {
        images.forEach((img, i) => {
          ctx.drawImage(img, 0, Math.round(receivedSegments[i].y * dpr));
        });
        syncOverlaySize();
        saveHistory();

        // Clear received data
        segmentMetadata = null;
        receivedSegments = [];

        sendResponse({ success: true });
      })
      .catch(err => {
        console.error('Failed to stitch segments:', err);
        sendResponse({ error: err.message });
      });
    return true;
  }
});

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function getCanvasCoords(e) {
  const rect = mainCanvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) * (mainCanvas.width / rect.width),
    y: (e.clientY - rect.top) * (mainCanvas.height / rect.height)
  };
}

const tools = ['crop', 'pen', 'rect', 'mosaic'];
tools.forEach(t => {
  document.getElementById(`tool-${t}`).addEventListener('click', () => {
    currentTool = t;
    tools.forEach(id => document.getElementById(`tool-${id}`).classList.remove('active'));
    document.getElementById(`tool-${t}`).classList.add('active');
    clearOverlay();
    hideCropUI();
    cropRect = null;
  });
});

function hideCropUI() {
  cropActions.style.display = 'none';
  if (cropHandles) {
    cropHandles.forEach(h => h.remove());
    cropHandles = null;
  }
}

function showCropUI() {
  if (!cropRect) return;

  cropActions.style.display = 'block';
  updateCropInputs();

  // Create draggable handles
  if (cropHandles) {
    cropHandles.forEach(h => h.remove());
  }

  const rect = mainCanvas.getBoundingClientRect();
  const scaleX = rect.width / mainCanvas.width;
  const scaleY = rect.height / mainCanvas.height;

  cropHandles = [];

  const handleTypes = [
    { class: 'top', cursor: 'ns-resize' },
    { class: 'bottom', cursor: 'ns-resize' },
    { class: 'left', cursor: 'ew-resize' },
    { class: 'right', cursor: 'ew-resize' },
    { class: 'top-left corner', cursor: 'nwse-resize' },
    { class: 'top-right corner', cursor: 'nesw-resize' },
    { class: 'bottom-left corner', cursor: 'nesw-resize' },
    { class: 'bottom-right corner', cursor: 'nwse-resize' }
  ];

  handleTypes.forEach(type => {
    const handle = document.createElement('div');
    handle.className = `crop-handle ${type.class}`;
    handle.dataset.type = type.class.split(' ')[0];
    handle.style.pointerEvents = 'auto';

    handle.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      activeHandle = handle.dataset.type;
      startX = e.clientX;
      startY = e.clientY;
      startAutoScroll();
    });

    canvasWrapper.appendChild(handle);
    cropHandles.push(handle);
  });

  positionCropHandles();
}

function positionCropHandles() {
  if (!cropHandles || !cropRect) return;

  const rect = mainCanvas.getBoundingClientRect();
  const scaleX = rect.width / mainCanvas.width;
  const scaleY = rect.height / mainCanvas.height;

  const x = cropRect.x * scaleX;
  const y = cropRect.y * scaleY;
  const w = cropRect.w * scaleX;
  const h = cropRect.h * scaleY;

  cropHandles.forEach(handle => {
    const type = handle.dataset.type;
    if (type === 'top') {
      handle.style.left = `${x}px`;
      handle.style.top = `${y}px`;
      handle.style.width = `${w}px`;
    } else if (type === 'bottom') {
      handle.style.left = `${x}px`;
      handle.style.top = `${y + h}px`;
      handle.style.width = `${w}px`;
    } else if (type === 'left') {
      handle.style.left = `${x}px`;
      handle.style.top = `${y}px`;
      handle.style.height = `${h}px`;
    } else if (type === 'right') {
      handle.style.left = `${x + w}px`;
      handle.style.top = `${y}px`;
      handle.style.height = `${h}px`;
    } else if (type === 'top-left') {
      handle.style.left = `${x}px`;
      handle.style.top = `${y}px`;
    } else if (type === 'top-right') {
      handle.style.left = `${x + w}px`;
      handle.style.top = `${y}px`;
    } else if (type === 'bottom-left') {
      handle.style.left = `${x}px`;
      handle.style.top = `${y + h}px`;
    } else if (type === 'bottom-right') {
      handle.style.left = `${x + w}px`;
      handle.style.top = `${y + h}px`;
    }
  });
}

function updateCropInputs() {
  if (!cropRect) return;
  document.getElementById('crop-x').value = Math.round(cropRect.x);
  document.getElementById('crop-y').value = Math.round(cropRect.y);
  document.getElementById('crop-w').value = Math.round(cropRect.w);
  document.getElementById('crop-h').value = Math.round(cropRect.h);

  document.getElementById('crop-x').max = mainCanvas.width - 1;
  document.getElementById('crop-y').max = mainCanvas.height - 1;
  document.getElementById('crop-w').max = mainCanvas.width;
  document.getElementById('crop-h').max = mainCanvas.height;
}

function scrollToCropArea() {
  if (!cropRect) return;

  const rect = mainCanvas.getBoundingClientRect();
  const scaleY = rect.height / mainCanvas.height;

  // Calculate the position of the crop area in viewport coordinates
  const cropTopInViewport = cropRect.y * scaleY;
  const cropBottomInViewport = (cropRect.y + cropRect.h) * scaleY;

  // Get current scroll position
  const currentScroll = workspace.scrollTop;
  const viewportHeight = workspace.clientHeight;

  // Calculate the canvas offset within workspace
  const canvasOffsetTop = mainCanvas.offsetTop;

  // If crop area is not fully visible, scroll to center it
  const cropTopAbsolute = canvasOffsetTop + cropTopInViewport;
  const cropBottomAbsolute = canvasOffsetTop + cropBottomInViewport;

  if (cropTopAbsolute < currentScroll || cropBottomAbsolute > currentScroll + viewportHeight) {
    // Center the crop area vertically
    const targetScroll = cropTopAbsolute - (viewportHeight - (cropBottomInViewport - cropTopInViewport)) / 2;
    workspace.scrollTo({
      top: Math.max(0, targetScroll),
      behavior: 'smooth'
    });
  }
}

// Listen to manual input changes
['crop-x', 'crop-y', 'crop-w', 'crop-h'].forEach(id => {
  document.getElementById(id).addEventListener('input', () => {
    if (!cropRect) return;

    let x = Math.max(0, parseInt(document.getElementById('crop-x').value) || 0);
    let y = Math.max(0, parseInt(document.getElementById('crop-y').value) || 0);
    let w = Math.max(1, parseInt(document.getElementById('crop-w').value) || 1);
    let h = Math.max(1, parseInt(document.getElementById('crop-h').value) || 1);

    // Clamp values
    x = Math.min(x, mainCanvas.width - 1);
    y = Math.min(y, mainCanvas.height - 1);
    w = Math.min(w, mainCanvas.width - x);
    h = Math.min(h, mainCanvas.height - y);

    cropRect = { x, y, w, h };

    drawCropOverlay();
    positionCropHandles();

    // Auto-scroll to show the crop area when user changes Y position
    if (id === 'crop-y' || id === 'crop-h') {
      scrollToCropArea();
    }
  });
});

function clearOverlay() {
  oCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
}

function drawCropOverlay() {
  if (!cropRect) return;
  clearOverlay();

  oCtx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  oCtx.fillRect(0, 0, overlayCanvas.width, overlayCanvas.height);
  oCtx.clearRect(cropRect.x, cropRect.y, cropRect.w, cropRect.h);
  oCtx.strokeStyle = '#a6e3a1';
  oCtx.lineWidth = 3;
  oCtx.strokeRect(cropRect.x, cropRect.y, cropRect.w, cropRect.h);
}

mainCanvas.addEventListener('mousedown', (e) => {
  if (activeHandle) return; // Handle is being dragged

  isDrawing = true;
  const pos = getCanvasCoords(e);
  startX = pos.x;
  startY = pos.y;

  if (currentTool === 'pen') {
    saveHistory();
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.strokeStyle = colorPicker.value;
    ctx.lineWidth = parseInt(sizePicker.value, 10) * 1.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  } else if (currentTool === 'rect' || currentTool === 'mosaic') {
    saveHistory();
  } else if (currentTool === 'crop') {
    // Start new crop selection
    hideCropUI();
    cropRect = null;
  }
});

mainCanvas.addEventListener('mousemove', (e) => {
  if (activeHandle) return; // Handle dragging handled separately
  if (!isDrawing) return;
  const pos = getCanvasCoords(e);

  if (currentTool === 'pen') {
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
  } else if (currentTool === 'rect') {
    clearOverlay();
    oCtx.strokeStyle = colorPicker.value;
    oCtx.lineWidth = parseInt(sizePicker.value, 10) * 1.5;
    oCtx.strokeRect(startX, startY, pos.x - startX, pos.y - startY);
  } else if (currentTool === 'mosaic') {
    clearOverlay();
    oCtx.strokeStyle = '#89b4fa';
    oCtx.lineWidth = 2;
    oCtx.setLineDash([6, 4]);
    oCtx.strokeRect(startX, startY, pos.x - startX, pos.y - startY);
    oCtx.setLineDash([]);
  } else if (currentTool === 'crop') {
    const x = Math.min(startX, pos.x);
    const y = Math.min(startY, pos.y);
    const w = Math.abs(pos.x - startX);
    const h = Math.abs(pos.y - startY);
    cropRect = { x, y, w, h };
    drawCropOverlay();

    // Start auto-scroll for initial crop selection too
    if (!autoScrollInterval) {
      startAutoScroll();
    }
  }
});

// Auto-scroll system: separate from manual dragging
function startAutoScroll() {
  if (autoScrollInterval) return; // Already running

  autoScrollInterval = setInterval(() => {
    // Check if we should still be scrolling (handle drag or initial crop drawing)
    const shouldScroll = (activeHandle && cropRect) || (isDrawing && currentTool === 'crop' && cropRect);

    if (!shouldScroll) {
      stopAutoScroll();
      return;
    }

    const edgeThreshold = 80;
    const maxScrollSpeed = 20;
    const viewportRect = workspace.getBoundingClientRect();

    // Get toolbar height to account for sticky toolbar
    const toolbar = document.querySelector('.toolbar');
    const toolbarHeight = toolbar ? toolbar.offsetHeight : 0;

    // Calculate distance from workspace edges, accounting for toolbar
    // When mouse is above toolbar, treat it as if it's at the top edge
    const effectiveMouseY = Math.max(lastMouseClientY, viewportRect.top + toolbarHeight);
    const distanceFromTop = effectiveMouseY - (viewportRect.top + toolbarHeight);
    const distanceFromBottom = viewportRect.bottom - lastMouseClientY;

    let scrollY = 0;

    // Check if near top edge AND workspace can scroll up
    if (distanceFromTop < edgeThreshold && distanceFromTop >= 0 && workspace.scrollTop > 0) {
      scrollY = -maxScrollSpeed * (1 - distanceFromTop / edgeThreshold);
    } else if (distanceFromBottom < edgeThreshold && distanceFromBottom > 0) {
      // Check if near bottom edge AND workspace can scroll down
      const maxScroll = workspace.scrollHeight - workspace.clientHeight;
      if (workspace.scrollTop < maxScroll) {
        scrollY = maxScrollSpeed * (1 - distanceFromBottom / edgeThreshold);
      }
    }

    if (scrollY === 0) return;

    // Store scroll position before scrolling
    const scrollBefore = workspace.scrollTop;
    workspace.scrollBy(0, scrollY);
    const actualScrollDelta = workspace.scrollTop - scrollBefore;

    // Update crop rect to compensate for ACTUAL scroll amount (not intended amount)
    const rect = mainCanvas.getBoundingClientRect();
    const scaleY = mainCanvas.height / rect.height;
    const adjustY = actualScrollDelta * scaleY;

    let { x, y, w, h } = cropRect;

    // Handle different scroll directions for different handles/modes
    if (isDrawing && currentTool === 'crop') {
      // During initial selection
      if (actualScrollDelta > 0) {
        // Scrolling down: extend height
        h += adjustY;
      } else if (actualScrollDelta < 0) {
        // Scrolling up: move top up and extend height
        y += adjustY; // adjustY is negative, so this moves y up
        h -= adjustY; // subtract negative = add height
      }
    } else if (activeHandle) {
      // When dragging handles
      if (activeHandle.includes('bottom')) {
        // Bottom handles: adjust height
        h += adjustY;
      } else if (activeHandle.includes('top')) {
        // Top handles: move y position and adjust height
        y += adjustY;
        h -= adjustY;
      }
    }

    // Clamp
    x = Math.max(0, Math.min(x, mainCanvas.width - 10));
    y = Math.max(0, Math.min(y, mainCanvas.height - 10));
    w = Math.max(10, Math.min(w, mainCanvas.width - x));
    h = Math.max(10, Math.min(h, mainCanvas.height - y));

    cropRect = { x, y, w, h };
    drawCropOverlay();
    if (cropHandles) {
      positionCropHandles();
    }
    updateCropInputs();
  }, 16); // 60fps
}

function stopAutoScroll() {
  if (autoScrollInterval) {
    clearInterval(autoScrollInterval);
    autoScrollInterval = null;
  }
}

// Track mouse position globally
window.addEventListener('mousemove', (e) => {
  lastMouseClientX = e.clientX;
  lastMouseClientY = e.clientY;

  if (!activeHandle) return;

  const deltaX = e.clientX - startX;
  const deltaY = e.clientY - startY;
  startX = e.clientX;
  startY = e.clientY;

  if (!cropRect) return;

  const rect = mainCanvas.getBoundingClientRect();
  const scaleX = mainCanvas.width / rect.width;
  const scaleY = mainCanvas.height / rect.height;

  const dx = deltaX * scaleX;
  const dy = deltaY * scaleY;

  let { x, y, w, h } = cropRect;

  switch (activeHandle) {
    case 'top':
      y += dy;
      h -= dy;
      break;
    case 'bottom':
      h += dy;
      break;
    case 'left':
      x += dx;
      w -= dx;
      break;
    case 'right':
      w += dx;
      break;
    case 'top-left':
      x += dx;
      y += dy;
      w -= dx;
      h -= dy;
      break;
    case 'top-right':
      y += dy;
      w += dx;
      h -= dy;
      break;
    case 'bottom-left':
      x += dx;
      w -= dx;
      h += dy;
      break;
    case 'bottom-right':
      w += dx;
      h += dy;
      break;
  }

  // Clamp values
  x = Math.max(0, Math.min(x, mainCanvas.width - 10));
  y = Math.max(0, Math.min(y, mainCanvas.height - 10));
  w = Math.max(10, Math.min(w, mainCanvas.width - x));
  h = Math.max(10, Math.min(h, mainCanvas.height - y));

  cropRect = { x, y, w, h };
  drawCropOverlay();
  positionCropHandles();
  updateCropInputs();
});

window.addEventListener('mouseup', (e) => {
  if (!isDrawing && !activeHandle) return;

  // Clear auto-scroll interval
  stopAutoScroll();

  if (activeHandle) {
    activeHandle = null;
    return;
  }

  isDrawing = false;
  const pos = getCanvasCoords(e);

  if (currentTool === 'rect') {
    clearOverlay();
    ctx.strokeStyle = colorPicker.value;
    ctx.lineWidth = parseInt(sizePicker.value, 10) * 1.5;
    ctx.strokeRect(startX, startY, pos.x - startX, pos.y - startY);
  } else if (currentTool === 'mosaic') {
    clearOverlay();
    const x = Math.round(Math.min(startX, pos.x));
    const y = Math.round(Math.min(startY, pos.y));
    const w = Math.round(Math.abs(pos.x - startX));
    const h = Math.round(Math.abs(pos.y - startY));
    if (w > 4 && h > 4) applyMosaic(x, y, w, h, parseInt(sizePicker.value, 10) * 2);
  } else if (currentTool === 'crop') {
    if (cropRect && cropRect.w > 10 && cropRect.h > 10) {
      showCropUI();
    } else {
      clearOverlay();
      hideCropUI();
    }
  }
});

function applyMosaic(x, y, w, h, blockSize) {
  const imgData = ctx.getImageData(x, y, w, h);
  const data = imgData.data;

  for (let py = 0; py < h; py += blockSize) {
    for (let px = 0; px < w; px += blockSize) {
      let r = 0, g = 0, b = 0, count = 0;
      for (let dy = 0; dy < blockSize && py + dy < h; dy++) {
        for (let dx = 0; dx < blockSize && px + dx < w; dx++) {
          const idx = ((py + dy) * w + (px + dx)) * 4;
          r += data[idx];
          g += data[idx + 1];
          b += data[idx + 2];
          count++;
        }
      }
      r = Math.round(r / count);
      g = Math.round(g / count);
      b = Math.round(b / count);

      for (let dy = 0; dy < blockSize && py + dy < h; dy++) {
        for (let dx = 0; dx < blockSize && px + dx < w; dx++) {
          const idx = ((py + dy) * w + (px + dx)) * 4;
          data[idx] = r;
          data[idx + 1] = g;
          data[idx + 2] = b;
        }
      }
    }
  }
  ctx.putImageData(imgData, x, y);
}

document.getElementById('btn-apply-crop').addEventListener('click', () => {
  if (!cropRect) return;
  saveHistory();
  const { x, y, w, h } = cropRect;
  const croppedData = ctx.getImageData(x, y, w, h);
  mainCanvas.width = Math.round(w);
  mainCanvas.height = Math.round(h);
  ctx.putImageData(croppedData, 0, 0);
  syncOverlaySize();
  clearOverlay();
  hideCropUI();
  cropRect = null;
  showToast('✂️ 裁切完成！');
});

document.getElementById('btn-cancel-crop').addEventListener('click', () => {
  clearOverlay();
  hideCropUI();
  cropRect = null;
});

document.getElementById('btn-undo').addEventListener('click', async () => {
  if (historyStack.length <= 1) return;
  historyStack.pop();
  const img = await loadImage(historyStack[historyStack.length - 1]);
  mainCanvas.width = img.width;
  mainCanvas.height = img.height;
  ctx.drawImage(img, 0, 0);
  syncOverlaySize();
  clearOverlay();
  hideCropUI();
});

document.getElementById('btn-copy').addEventListener('click', () => {
  mainCanvas.toBlob(async (blob) => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      showToast('✅ 图片已复制到系统剪贴板！');
    } catch (err) {
      showToast('❌ 复制失败：' + err.message);
    }
  }, 'image/png');
});

document.getElementById('btn-png').addEventListener('click', () => {
  const link = document.createElement('a');
  link.download = `LocalSnap_${Date.now()}.png`;
  link.href = mainCanvas.toDataURL('image/png');
  link.click();
});

document.getElementById('btn-pdf').addEventListener('click', () => {
  const binaryStr = atob(mainCanvas.toDataURL('image/jpeg', 0.92).split(',')[1]);
  const imgBytes = Uint8Array.from(binaryStr, c => c.charCodeAt(0));
  const w = mainCanvas.width;
  const h = mainCanvas.height;
  const pdfW = Math.min(w, 1200);
  const pdfH = Math.round((h / w) * pdfW);

  const enc = new TextEncoder();
  const chunks = [];
  const offsets = Array.of(0);
  let byteLength = 0;

  const pushStr = (s) => { const b = enc.encode(s); chunks.push(b); byteLength += b.length; };
  const pushBytes = (b) => { chunks.push(b); byteLength += b.length; };

  pushStr('%PDF-1.4\n');
  offsets.push(byteLength);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  offsets.push(byteLength);
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
  offsets.push(byteLength);
  pushStr(`3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /XObject << /Im0 4 0 R >> >> /MediaBox [0 0 ${pdfW} ${pdfH}] /Contents 5 0 R >>\nendobj\n`);
  offsets.push(byteLength);
  pushStr(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgBytes.length} >>\nstream\n`);
  pushBytes(imgBytes);
  pushStr('\nendstream\nendobj\n');

  const stream = `q\n${pdfW} 0 0 ${pdfH} 0 0 cm\n/Im0 Do\nQ\n`;
  offsets.push(byteLength);
  pushStr(`5 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}endstream\nendobj\n`);

  const xrefStart = byteLength;
  pushStr(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (let i = 1; i < offsets.length; i++) {
    pushStr(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
  }
  pushStr(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`);

  const url = URL.createObjectURL(new Blob(chunks, { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.download = `LocalSnap_${Date.now()}.pdf`;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
});

initEditor();
