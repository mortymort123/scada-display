### Deep Dive 1: The Diagram Canvas and Tag Editor

This is the core UI and the piece that makes or breaks the UX.

**Technology choice: HTML5 Canvas (via Konva.js/react-konva) vs. DOM-based (absolutely positioned divs over an `<img>`).**

Recommendation: **DOM-based approach with an `<img>` background and absolutely positioned tag components.** Here's why:

- Tag count per display is low (10–100). DOM handles this fine with no performance concerns.
- Tags are interactive React components (hover for details, click to configure). Building these in Canvas means reimplementing form elements, tooltips, and context menus from scratch.
- CSS handles theming, responsive scaling, and animations natively.
- Accessibility is better — screen readers can read tag labels.

If you later need displays with 500+ tags or heavy vector overlays (animated pipe flows, etc.), you can migrate to Canvas then. Start simple.

**Implementation sketch:**

```tsx
// Simplified — the display viewer component
function DisplayViewer({ display, tags, liveValues }) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const containerRef = useRef(null);

  return (
    <div
      ref={containerRef}
      className="relative overflow-hidden w-full h-full"
      style={{ cursor: 'grab' }}
      // Pan and zoom handlers here
    >
      <div style={{
        transform: `scale(${zoom}) translate(${pan.x}px, ${pan.y}px)`,
        transformOrigin: '0 0',
        position: 'relative',
      }}>
        {/* Diagram background */}
        <img
          src={display.diagramUrl}
          style={{ width: '100%', display: 'block' }}
          draggable={false}
        />

        {/* Tags overlaid at their positions */}
        {tags.map(tag => (
          <DataTag
            key={tag.id}
            tag={tag}
            value={liveValues[tag.id]}
            style={{
              position: 'absolute',
              left: `${tag.x}%`,
              top: `${tag.y}%`,
              transform: 'translate(-50%, -50%)',
            }}
          />
        ))}
      </div>
    </div>
  );
}
```

**In edit mode,** tags become draggable (use `@dnd-kit/core` or simple pointer events). A sidebar panel shows tag configuration when a tag is selected. Double-click on the diagram to add a new tag at that position.
