### Deep Dive 11: Multi-Layer Diagrams

A single display can have multiple display layers stacked on top of each other. This is essential for complex facilities where different systems (HVAC, electrical, plumbing, fire protection) share the same physical space.

**How it works:**

```
┌───────────────────────────────────────────────────────────┐
│  Display: "Building A — Floor 1"                          │
│                                                           │
│  Layers (toggle panel):                                   │
│  ┌─────────────────────────────────────────────────────┐  │
│  │  [✓] Base floor plan          (layer 0, always on)  │  │
│  │  [✓] HVAC ductwork            (layer 1, blue tint)  │  │
│  │  [ ] Electrical conduits       (layer 2, red tint)   │  │
│  │  [ ] Plumbing                  (layer 3, green tint) │  │
│  │  [✓] Fire protection           (layer 4, orange)     │  │
│  │                                                      │  │
│  │  Opacity: ████████░░ 80%                             │  │
│  └─────────────────────────────────────────────────────┘  │
│                                                           │
│  ┌─────────────────────────────────────────────────────┐  │
│  │  ┌─────────────────────────────────────────────┐    │  │
│  │  │  Layer 4: Fire protection (orange, 80%)     │    │  │
│  │  │  ┌─────────────────────────────────────┐    │    │  │
│  │  │  │  Layer 1: HVAC (blue, 80%)          │    │    │  │
│  │  │  │  ┌─────────────────────────────┐    │    │    │  │
│  │  │  │  │  Layer 0: Base floor plan   │    │    │    │  │
│  │  │  │  │  (always visible, 100%)     │    │    │    │  │
│  │  │  │  └─────────────────────────────┘    │    │    │  │
│  │  │  └─────────────────────────────────────┘    │    │  │
│  │  └─────────────────────────────────────────────┘    │  │
│  └─────────────────────────────────────────────────────┘  │
│                                                           │
│  Tags from hidden layers are also hidden.                 │
│  Tags with layer_id = null are always visible.            │
└───────────────────────────────────────────────────────────┘
```

**Layer toggle panel (viewer UI):**

```tsx
function LayerTogglePanel({ layers, visibleLayers, onToggle, onOpacityChange }) {
  return (
    <div className="absolute top-4 left-4 z-40 bg-white/90 dark:bg-gray-900/90
                    backdrop-blur-sm rounded-lg border shadow-lg p-3 w-64">
      <h3 className="text-sm font-medium mb-2">Layers</h3>
      {layers
        .sort((a, b) => b.layerOrder - a.layerOrder) // Top layer first in UI
        .map(layer => (
          <div key={layer.id} className="flex items-center gap-2 py-1">
            <input
              type="checkbox"
              checked={visibleLayers.has(layer.id)}
              onChange={() => onToggle(layer.id)}
              disabled={layer.isBase} // Base layer can't be toggled off
              className="rounded"
            />
            {layer.colorTint && (
              <div
                className="w-3 h-3 rounded-full"
                style={{ backgroundColor: layer.colorTint }}
              />
            )}
            <span className="text-sm flex-1">{layer.name}</span>
            {!layer.isBase && (
              <input
                type="range"
                min="0" max="100"
                value={(layer.opacity ?? 1) * 100}
                onChange={(e) => onOpacityChange(layer.id, e.target.value / 100)}
                className="w-16 h-1"
              />
            )}
          </div>
        ))}
    </div>
  );
}
```

**Key design decisions for layers:**

**Tags are bound to layers.** Each tag has an optional `layer_id`. When a layer is toggled off, all its tags disappear too. Tags with `layer_id = null` are layer-independent and always visible (useful for room labels, navigation links, or critical alarms that should show regardless of which overlays are active).

**Layer visibility is per-viewer, not saved.** Each operator can toggle layers on/off based on what they're inspecting. The `visible_default` field on the layer determines what's on when you first open the display. Layer state is held in React state — when the operator refreshes, it resets to defaults. If you need persistent per-user layer preferences, store them in `localStorage` (simple) or a user preferences table (robust).

**Color tint for overlay differentiation.** When multiple overlays are active, they can be hard to distinguish. The optional `color_tint` field applies a CSS filter to the layer, giving HVAC a blue tint, electrical a red tint, etc. This works best with SVG layers that have monochrome line drawings.

**Base layer is mandatory.** Exactly one layer per display is marked `is_base = true`. It renders at the bottom (layer_order 0), can't be toggled off, and defines the coordinate system for all tag positions. Overlay layers are positioned identically — they're the same physical space, just different systems drawn on top.

**SVG layers are ideal for overlays.** An SVG with a transparent background composites cleanly over the base layer. A PNG overlay needs an alpha channel. JPEG doesn't support transparency and shouldn't be used for overlays.

---
