const mainCanvas = document.getElementById('main-canvas');
const overlayCanvas = document.getElementById('overlay-canvas');
const ctx = mainCanvas.getContext('2d', { willReadFrequently: true });
const oCtx = overlayCanvas.getContext('2d');

const cropActions = document.getElementById('crop-actions');
const colorPicker = document.getElementById('color-picker');
const sizePicker = document.getElementById('size-picker');
const toastEl = document.getElementById('toast');

let currentTool = 'crop';
let isDrawing = false;
let startX = 0, startY = 0;
let cropRect = null;
let historyStack = [];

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

async function initEditor() {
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
    cropActions.style.display = 'none';
    cropRect = null;
  });
});

function clearOverlay() {
  oCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
}

mainCanvas.addEventListener('mousedown', (e) => {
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
  }
});

mainCanvas.addEventListener('mousemove', (e) => {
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
    clearOverlay();
    const x = Math.min(startX, pos.x);
    const y = Math.min(startY, pos.y);
    const w = Math.abs(pos.x - startX);
    const h = Math.abs(pos.y - startY);
    cropRect = { x, y, w, h };

    oCtx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    oCtx.fillRect(0, 0, overlayCanvas.width, overlayCanvas.height);
    oCtx.clearRect(x, y, w, h);
    oCtx.strokeStyle = '#a6e3a1';
    oCtx.lineWidth = 3;
    oCtx.strokeRect(x, y, w, h);
  }
});

window.addEventListener('mouseup', (e) => {
  if (!isDrawing) return;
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
      cropActions.style.display = 'flex';
    } else {
      clearOverlay();
      cropActions.style.display = 'none';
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
  cropActions.style.display = 'none';
  cropRect = null;
  showToast('裁切完成！');
});

document.getElementById('btn-cancel-crop').addEventListener('click', () => {
  clearOverlay();
  cropActions.style.display = 'none';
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
  cropActions.style.display = 'none';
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
