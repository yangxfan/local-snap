# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

LocalSnap is a Chrome/Edge Manifest V3 browser extension for capturing screenshots entirely locally (no server uploads). It supports:
- Full-page scrolling screenshots with automatic fixed element hiding
- Visible viewport screenshots
- Built-in editor with crop, pen, rectangle, mosaic tools
- Export to PNG/PDF and copy to clipboard

## Architecture

### Core Components

**background.js** (Service Worker)
- Orchestrates the entire capture flow
- Handles two capture modes: `visible` (single viewport) and `full` (scrolling long screenshot)
- For full-page captures: injects content.js, coordinates scrolling, captures segments, stores in chrome.storage.local
- Opens editor.html in a new tab with the captured image data

**content.js** (Injected into target page)
- Provides page measurement and scroll control via message passing
- Commands: `INIT_SCROLL` (get page dimensions), `SCROLL_TO` (scroll and optionally hide fixed elements), `RESTORE_PAGE` (cleanup)
- Finds and temporarily hides `position: fixed` and `position: sticky` elements during scrolling to prevent duplication in stitched screenshots
- Preserves original scroll position and overflow styles for restoration

**popup.html + popup.js** (Extension popup)
- Simple UI with two buttons: full-page or visible capture
- Sends `START_CAPTURE` message to background.js with selected mode
- Validates that current tab is not a browser system page (chrome://, edge://)

**editor.html + editor.js** (Screenshot editor)
- Retrieves `snapPayload` from chrome.storage.local on load
- For single images: draws directly to canvas
- For segmented captures: stitches multiple viewport captures vertically, respecting DPR and scroll offsets
- Canvas limit: height capped at 32000px due to browser constraints
- Dual-canvas architecture: `main-canvas` (persistent edits) + `overlay-canvas` (preview layer for crop/rect/mosaic before commit)

### Image Processing Flow

1. **Capture**: background.js uses `chrome.tabs.captureVisibleTab()` - either once (visible mode) or multiple times while scrolling (full mode)
2. **Storage**: Captured data URLs stored in chrome.storage.local as `snapPayload` with metadata
3. **Stitching**: editor.js reconstructs full image from segments using each segment's `y` offset and canvas `drawImage()`
4. **Editing**: All tools modify the main canvas directly except during preview (overlay canvas)
5. **History**: Each edit operation saves canvas state to `historyStack` (max 15 snapshots) for undo

### Tool Implementation Details

- **Crop**: Draws dark overlay with transparent crop region on overlay canvas; on confirm, extracts ImageData and resizes main canvas
- **Pen**: Free-form drawing using `ctx.lineTo()` with configurable color/width, committed immediately during mousemove
- **Rectangle**: Preview on overlay during drag, committed to main canvas on mouseup
- **Mosaic**: Applies pixelation by averaging pixel blocks in selected region using `getImageData()` / `putImageData()`

### Export Mechanisms

**Copy to Clipboard**: Uses `canvas.toBlob()` + `navigator.clipboard.write()` with ClipboardItem containing PNG blob

**PNG Download**: Creates data URL from canvas and triggers download via temporary anchor element

**PDF Export**: Custom pure-JavaScript PDF generator (no external libraries)
- Encodes canvas as JPEG using `toDataURL('image/jpeg', 0.92)`
- Manually constructs PDF structure: objects for Catalog, Pages, Page, XObject (image), Contents (placement stream)
- Builds xref table and trailer
- Max width constraint: 1200px with proportional height scaling
- Uses DCTDecode filter (JPEG compression) for efficient file size

## Development Notes

### Testing Capture Modes

- **Full-page capture**: Test on pages with fixed headers/navbars to verify they're hidden during scroll segments
- **Scroll timing**: 320ms delay between segments balances lazy-load rendering vs. Chrome's captureVisibleTab rate limit
- **Canvas size limits**: Be aware of the 32000px height cap - extremely long pages will be truncated

### Canvas Coordinate Mapping

`getCanvasCoords()` converts mouse events to canvas coordinates accounting for:
- Canvas element's bounding rect position
- CSS display size vs actual canvas resolution (width/height attributes)

### Fixed Element Detection

content.js scans ALL elements (`document.querySelectorAll('*')`) for `position: fixed` or `sticky`. This is comprehensive but potentially slow on huge DOMs. Performance optimization would need a different approach (e.g., tree walker with early exits).

### Storage Payload Structure

```javascript
// Single capture
{ type: 'single', dataUrl: '...' }

// Segmented capture
{ 
  type: 'segments',
  captures: [{ dataUrl, y, viewportHeight, viewportWidth }, ...],
  totalHeight,
  viewportWidth,
  dpr
}
```

## Common Modifications

**Adding new drawing tools**: Follow the pattern of rect/mosaic - add button, handle tool switching, implement mousedown/mousemove/mouseup logic, call `saveHistory()` before modifying canvas

**Changing scroll capture logic**: Modify `handleCapture()` in background.js and message handlers in content.js. Adjust the 320ms delay if needed for different rendering characteristics.

**Export format changes**: PDF generation is in `btn-pdf` click handler - modify the manual PDF construction or switch to a library like jsPDF (would require adding dependencies).

**Extending history**: Change `historyStack.length >= 15` limit in `saveHistory()`. Note that each history entry is a full PNG data URL, so memory usage grows with canvas size.
