# LocalSnap - Local Screenshot & Annotation Tool

> 🎯 A 100% local Chrome extension for full-page screenshots, smart cropping, annotations, and mosaic privacy protection.

![Version](https://img.shields.io/badge/version-1.0.1-blue)
![License](https://img.shields.io/badge/license-MIT-green)

[中文文档](README.md) | English

## ✨ Key Features

- 📸 **Full-Page Scrolling Screenshots** - Automatically hides floating elements and perfectly stitches multi-screen content
- 🖼️ **Visible Area Screenshot** - Quick capture of current viewport
- ✂️ **Smart Cropping** - GoFullPage-style draggable crop handles with edge auto-scroll
- 🎨 **Annotation Tools** - Pen, rectangle, and mosaic privacy tools
- 📋 **Copy to Clipboard** - Paste directly into other applications
- 💾 **Export PNG/PDF** - Flexible output formats
- 🔒 **100% Local Processing** - All data processed locally, zero network requests

## 📁 Project Structure

```
local-snap/
├── manifest.json          # Extension configuration (version, permissions, icons)
├── background.js          # Service worker (screenshot capture, message passing)
├── content.js             # Content script (injected into pages, controls scrolling)
├── popup.html             # Popup interface (menu after clicking extension icon)
├── popup.js               # Popup logic (handles user screenshot button clicks)
├── editor.html            # Editor interface (screenshot editing, cropping, annotation)
├── editor.js              # Editor logic (canvas operations, tools, crop algorithm)
├── storage-helper.js      # IndexedDB helper (large screenshot data storage)
├── CLAUDE.md              # Development documentation (architecture, notes)
└── icons/                 # Extension icons (16/32/48/128px)
    ├── icon16.png
    ├── icon32.png
    ├── icon48.png
    └── icon128.png
```

## 🚀 Installation & Usage

### Developer Mode Installation

1. Clone or download the project locally
2. Open Chrome browser and visit `chrome://extensions/`
3. Enable "Developer mode" in the top right corner
4. Click "Load unpacked"
5. Select the project root directory `local-snap/`
6. Done! Click the toolbar icon to use

### How to Use

1. **Full-Page Screenshot**: Automatically scrolls and stitches the page into a complete screenshot
2. **Visible Area Screenshot**: Quick capture of current screen
3. **Editor Features**:
   - ✂️ Free Crop: Drag edge handles or input precise values
   - ✏️ Pen: Freehand drawing annotations
   - ⬜ Rectangle: Highlight important areas
   - 🏁 Mosaic: Privacy information pixelation
   - ↩️ Undo: Multi-step undo support
4. **Export Options**:
   - 📋 Copy to clipboard
   - 💾 Save as PNG
   - 📄 Export as PDF

## 🎨 Technical Highlights

### 1. Smart Scrolling Screenshots
- Auto-detects total page height
- Segmented scrolling with viewport capture
- Automatically hides `position: fixed/sticky` floating elements
- Respects Chrome's `captureVisibleTab` rate limit (2 calls/second)

### 2. Large Screenshot Optimization
- Message-passing architecture bypasses `chrome.storage.local` quota (~10MB)
- Supports unlimited page length (only limited by Canvas 32000px height cap)

### 3. Advanced Cropping
- 8 draggable handles (top, bottom, left, right + 4 corners)
- Edge auto-scroll: automatically scrolls when dragging near screen edges
- Precise numerical input: directly input pixel coordinates
- Real-time preview: semi-transparent mask over crop area

### 4. Smart Page Loading
- Ping-based readiness detection: replaces fixed delay, reduces 650-950ms white screen time
- 50ms polling interval for fastest response
- 5-second timeout protection

## 🛠️ Core File Descriptions

### manifest.json
Extension configuration file defining:
- Extension name, version, description
- Required permissions (`activeTab`, `scripting`, `storage`)
- Icon paths
- Background script and popup configuration

### background.js
Service Worker background script responsible for:
- Receiving screenshot requests from popup
- Injecting content.js into target pages
- Executing scrolling screenshot logic (full-page mode)
- Capturing visible area (single-screen mode)
- Creating editor page and passing screenshot data

### content.js
Script injected into web pages, responsible for:
- Getting actual page height and viewport dimensions
- Executing scroll operations
- Hiding/restoring `position: fixed/sticky` elements
- Temporarily hiding scrollbars

### popup.html/js
Popup after clicking extension icon:
- Two buttons: Full-page screenshot / Visible area screenshot
- Gets current tab ID
- Sends screenshot request to background

### editor.html/js
Powerful screenshot editor:
- **Dual-canvas architecture**: Main canvas + overlay layer
- **Tool system**: Crop, pen, rectangle, mosaic
- **Crop system**:
  - 8 draggable handles
  - Edge auto-scroll algorithm
  - Real-time coordinate input
  - Scroll compensation calculation
- **History system**: 15-step undo support
- **Export features**: Copy, PNG, PDF (pure frontend generation)

### storage-helper.js
IndexedDB helper module (backup solution):
- Provides large data storage capability
- Currently using message-passing architecture, this module serves as backup

### CLAUDE.md
Development documentation containing:
- Project architecture explanation
- Technical decision records
- Known limitations and considerations
- Development standards and best practices

## 🔧 Development Guide

### Testing After Code Changes
1. After modifying any file
2. Visit `chrome://extensions/`
3. Click the refresh button 🔄 on LocalSnap
4. Retest functionality

### Debugging Tips
- **Popup debugging**: Right-click extension icon → Inspect popup
- **Background debugging**: Extensions page → Service Worker → Inspect view
- **Editor debugging**: Press F12 on editor page to open DevTools
- **Content Script debugging**: F12 on target page → Console to view logs

## 📊 Performance Metrics

- Single screen screenshot: < 100ms
- 5-screen long screenshot: ~3 seconds
- 10-screen long screenshot: ~6 seconds
- Memory usage: < 50MB (depends on screenshot size)
- File size: Editor page ~15KB (gzipped)

## 🐛 Known Limitations

1. **Canvas height limit**: Maximum 32000px, ultra-long pages will be truncated
2. **Chrome API rate limit**: `captureVisibleTab` limited to 2 calls/second
3. **Dynamic content**: Lazy-loaded images require 600ms render time (configurable)
4. **Fixed element detection**: Based on CSS `position` property, may miss some floating elements

## 📝 Changelog

### v1.0.1 (2026-12-16)
- ✨ Added smart edge auto-scroll feature
- 🎨 Brand new UI design (flat style)
- 🚀 Optimized page load speed (ping-based detection)
- 🐛 Fixed large screenshot storage quota issue
- 🎯 Improved crop handle interaction experience

### v1.0.0 (Initial Release)
- 🎉 Basic screenshot functionality
- ✂️ Crop tool
- 🎨 Annotation tools
- 💾 Export features

## 📄 License

MIT License - Free to use, modify, and distribute

## 🤝 Contributing

Issues and Pull Requests are welcome!

## 🔗 Links

- [GitHub Repository](https://github.com/yangxfan/local-snap)
- [Privacy Policy](PRIVACY.md)

---

**Made with ❤️ by yangxfan for productivity**
