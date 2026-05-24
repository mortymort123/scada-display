### Deep Dive 10: SVG and Multi-Format Diagram Support

The display supports three diagram formats, each with different capabilities:

**SVG (preferred):**
- Scales perfectly at any zoom level — no pixelation
- Can be rendered inline in the DOM (not as `<img>`) which enables future interactive SVG elements
- Individual SVG elements with `id` attributes can be targeted for hover effects, click handlers, and programmatic styling (e.g., color a pipe red when flow stops)
- Transparent backgrounds work natively — ideal for overlay layers
- Editable in Inkscape, Adobe Illustrator, or exported from AutoCAD/Visio/draw.io

**PNG/JPEG (fallback):**
- Works for teams that export raster images from CAD tools
- JPEG for photos or complex renders; PNG for diagrams with text (lossless)
- PNG with alpha channel supports transparency for overlay layers
- No interactivity beyond overlaid data tags

**How SVG diagrams are handled:**

```tsx
function DiagramBackground({ display, layers, zoom, pan }) {
  return (
    <div style={{
      transform: `scale(${zoom}) translate(${pan.x}px, ${pan.y}px)`,
      transformOrigin: '0 0',
      position: 'relative',
    }}>
      {layers
        .filter(layer => layer.visible)
        .sort((a, b) => a.layerOrder - b.layerOrder)
        .map(layer => (
          <DiagramLayer key={layer.id} layer={layer} />
        ))}
    </div>
  );
}

function DiagramLayer({ layer }) {
  if (layer.diagramFormat === 'svg') {
    // Inline SVG: rendered as DOM, supports future element interactivity
    return (
      <div
        className="absolute inset-0"
        style={{
          opacity: layer.opacity,
          // Optional color tint via CSS filter
          filter: layer.colorTint ? `drop-shadow(0 0 0 ${layer.colorTint})` : undefined,
        }}
        dangerouslySetInnerHTML={{ __html: sanitizeSvg(layer.svgContent) }}
      />
    );
  }

  // Raster image: standard <img> tag
  return (
    <img
      src={layer.diagramUrl}
      className="absolute inset-0 w-full h-full object-contain"
      style={{ opacity: layer.opacity }}
      draggable={false}
      onError={(e) => { e.currentTarget.src = '/placeholder-diagram.png'; }}
    />
  );
}
```

**SVG sanitization is critical** — uploaded SVGs can contain embedded JavaScript, event handlers, and external references. Before storing an SVG, the server strips:
- All `<script>` tags
- All `on*` event attributes (`onclick`, `onload`, `onmouseover`, etc.)
- All `<foreignObject>` elements
- External references (`xlink:href` pointing to external URLs)
- Embedded `<style>` blocks that could affect the rest of the page

Use a library like `DOMPurify` (server-side via `jsdom`) for sanitization.

**SVG element interactivity (future enhancement):**

When a diagram is SVG and rendered inline, individual elements with `id` attributes become targetable. A designer could map an SVG element ID to a tag — clicking the `<g id="pump-chw-01">` group in the SVG opens the detail panel for that pump, without needing a separate tag overlay. This is a Phase 13 feature but the architecture supports it from day one by rendering SVGs inline rather than as `<img>`.
