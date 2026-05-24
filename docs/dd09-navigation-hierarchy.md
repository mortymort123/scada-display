### Deep Dive 9: Display Navigation Hierarchy

With 50 displays, a flat list becomes unusable. Real SCADA systems have navigable spatial hierarchies: Site → Building → Floor → System. The design supports two complementary navigation patterns.

**Pattern 1: Tree hierarchy (parent_id)**

Displays form a tree using `parent_id`. This powers a sidebar navigation tree and breadcrumbs:

```
├── Main Campus                    (root display — site overview)
│   ├── Building A                 (parent: Main Campus)
│   │   ├── Floor 1 HVAC          (parent: Building A)
│   │   │   ├── AHU-1 Detail      (parent: Floor 1 HVAC)
│   │   │   └── AHU-2 Detail
│   │   ├── Floor 2 HVAC
│   │   └── Electrical Room
│   └── Building B
│       ├── Chiller Plant
│       └── Boiler Room
```

**Pattern 2: Inter-display navigation links (nav_links)**

The `nav_links` JSONB field on a display defines clickable hotspots on the diagram itself. On the Floor 1 HVAC display, there might be a clickable area over the "AHU-1" equipment symbol that navigates to the AHU-1 Detail display. These are different from data tags — they're navigation elements, not data points.

```tsx
// Navigation link rendered on the diagram
function NavLink({ link, onClick }) {
  return (
    <div
      className="absolute cursor-pointer group"
      style={{ left: `${link.x}%`, top: `${link.y}%`, transform: 'translate(-50%, -50%)' }}
      onClick={() => onClick(link.target_slug)}
    >
      <div className="px-2 py-1 rounded bg-blue-500/10 border border-blue-500/30
                      text-blue-600 dark:text-blue-400 text-xs font-medium
                      group-hover:bg-blue-500/20 transition-colors">
        {link.label} →
      </div>
    </div>
  );
}

// In the diagram canvas
{display.navLinks?.map(link => (
  <NavLink
    key={link.target_slug}
    link={link}
    onClick={(slug) => router.push(`/displays/${slug}`)}
  />
))}
```

**Sidebar navigation component:**

```tsx
function DisplayNavTree() {
  const { displays } = useDisplays();
  const tree = buildTree(displays); // Group by parent_id into tree

  return (
    <nav className="w-56 border-r h-full overflow-y-auto p-2">
      {/* Breadcrumb for current position */}
      <Breadcrumbs display={currentDisplay} tree={tree} />

      {/* Group by display_group if no parent hierarchy */}
      {Object.entries(groupBy(tree.roots, 'display_group')).map(([group, displays]) => (
        <div key={group}>
          {group && <h3 className="text-xs font-medium text-gray-500 mt-3 mb-1 px-2">{group}</h3>}
          {displays
            .sort((a, b) => a.sort_order - b.sort_order)
            .map(display => (
              <NavItem key={display.id} display={display} depth={0} />
            ))}
        </div>
      ))}
    </nav>
  );
}

function NavItem({ display, depth }) {
  const [expanded, setExpanded] = useState(false);
  const children = useChildren(display.id);
  const isActive = useIsActiveDisplay(display.id);

  return (
    <div>
      <Link
        href={`/displays/${display.slug}`}
        className={cn(
          'flex items-center px-2 py-1.5 rounded text-sm',
          isActive ? 'bg-blue-50 text-blue-700' : 'text-gray-700 hover:bg-gray-100',
        )}
        style={{ paddingLeft: `${8 + depth * 16}px` }}
      >
        {children.length > 0 && (
          <ChevronIcon
            className={cn('w-3 h-3 mr-1', expanded && 'rotate-90')}
            onClick={(e) => { e.preventDefault(); setExpanded(!expanded); }}
          />
        )}
        {display.name}
      </Link>
      {expanded && children.map(child => (
        <NavItem key={child.id} display={child} depth={depth + 1} />
      ))}
    </div>
  );
}
```

This turns isolated diagrams into a navigable system. An operator on the AHU detail page sees breadcrumbs (`Main Campus > Building A > Floor 1 HVAC > AHU-1`) and can click up to any level. On the floor plan display, they click the AHU-1 equipment area to drill down. The spatial context is always preserved.

**Edge case: nav link points to an inaccessible display**

A designer can place a nav link targeting any display — including one the viewing user has no access to. The API resolves this at load time: when serving a display's `nav_links`, it filters out any link whose `target_slug` resolves to a display the requesting user cannot access. Inaccessible nav links are simply omitted from the response, consistent with how the sidebar only lists accessible displays. No orphaned arrows or permission errors are shown to the viewer.

What "cannot access" means is role-dependent:
- **Viewers** — a display is inaccessible if it is unpublished or restricted by `display_access`.
- **Designers** — unpublished displays they own are accessible; other designers' unpublished displays and `display_access`-restricted displays are not.
- **Admins** — all displays are accessible regardless of publish state or ACL, so no nav links are ever filtered for admins.
