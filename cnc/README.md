# CNC Studio

Browser replacement for the VCarve steps the team uses every day: import a DXF (or draw shapes), add toolpaths, export a `.nc` program for the Volter CNC (NLNC control).

Live at `https://app.dedesbaldai.lt/cnc/` (behind the hub password, `gate.js`).

## Steps
1. **Job** – sheet size, Z zero (table or material top), XY origin, safe Z, park position.
2. **Shapes** – import DXF (LINE, ARC, CIRCLE, LWPOLYLINE/POLYLINE with bulges, ELLIPSE, SPLINE; open segments are joined; arcs stay true arcs), or draw. Select by layer.
   **Interface** (laid out like the SolidCraft CAD, dark by default, light with the ◐ button): title bar with File menu, save, undo/redo and the job tab; a ribbon with tabs **Job · Draw · Toolpaths · Export · View**, each a row of grouped commands (Modify ⌄ holds Scale, Join, Explode, Delete); the **workspace** switcher on the left (Design 2D, 3D View, Simulate); **Search commands** (`/` or Ctrl+K); a floating **job tree** over the drawing (sheet, shapes, toolpaths with show/hide eyes, dimensions; find, expand/collapse, hide); a **view gizmo** (home = fit, X/Y = top view, Z = 3D); the property panel on the right; command line and snap chips at the bottom. Ctrl+S saves the job, Ctrl+O opens one.
   Drawing works and looks like Draft (`cad/draft.html`): same palette and type, tool rail on the left, Tool / Dimensions panel on the right, command line and snap chips at the bottom, same keys:
   - **Draw:** L line/polyline (A = tangent arc segment, C = close), R rectangle, C circle, A arc (centre → start → end).
   - **Edit:** M move, K copy, Q rotate, S scale, I mirror (K keeps the original), O offset, T trim (to the nearest crossings, across corners), F fillet, N chamfer, D measure, J join, X explode, grips on corners/vertices, numeric properties panel, round/chamfer all corners.
   - **Value boxes at the cursor (as in Draft):** after the first point the boxes follow the mouse — rectangle Width / Height, circle Ø or R, line and move/copy L / ∠. Type a value, Tab to the next box, Enter places (a rectangle asks for both sizes). A typed value locks that size while the mouse sets the rest; Backspace unlocks, Esc clears. Values can use other dimensions: `d2`, `2*d1+5`.
   - **Typed values become dimensions** (switch in the Tool panel): rectangle width/height between the side middles, circle Ø (or R) above it, line lengths on the outside of the outline. They stay on the shape and drive it.
   - **Other typing:** `600,400` (rectangle: width,height), `#0,0`, `100<45`, `d50` (circle diameter). Shift/F8 straight, Tab next snap when no box is waiting, Enter/Space finish or repeat, Esc cancel.
   - **Dimensions (D):** two points, then place the line (above/below = horizontal, to the side = vertical, between = aligned; H/V/A force). Type the size you want and the shape follows — the side with the 2nd point stretches, or the smaller of two shapes moves; circles change radius. Dimensions stay attached to the shape points, can be dragged, double-clicked to edit, deleted, hidden. The Dimensions panel lists them as d1, d2… (click to edit, ✕ to delete, Clear all). They are not cut.
   - **3D parts (STL / OBJ):** drop the file or use *Import DXF or 3D…*. CNC Studio looks at the part from above and finds the outline (cut through), through holes (drilled when a drill of that size is in the Tool library, otherwise cut along the inside), cut-outs, and every flat floor below the top as a pocket with its depth — stepped pockets become one pocket per level, each starting where the one above stopped. It stands the thinnest side upright (or pick X/Y/Z up), can turn the part over or a quarter turn, reads mm, inch or m, and warns about what a 3-axis router can't do from the top (sloped or curved faces, faces on the underside, undercuts). Then it adds the shapes on `3D …` layers and the toolpaths in cutting order: pockets, holes, cut-outs, outline. Made for parts designed in [SolidCraft](https://solidcraft.io/app) (free, open-source 3D CAD in the browser: File › Export STL), but any CAD's STL works. Code: `mesh.js` (reading and analysis, no DOM) and `mesh-ui.js` (the dialog).
   - **Snapping:** endpoint, midpoint, centre, quadrant, intersection, on-edge — each a chip at the bottom — and grid (F9). Open shapes show red ends.
   - **Selection:** click, Shift/Ctrl+click, box (→ inside, ← touching), Ctrl+A, drag a selected shape to move, arrows nudge, Ctrl+C/X/V/D, Ctrl+Z/Y.
   **3D stack** (top bar or Shapes): coffee tables, stools, benches built from stacked sheets. Design a solid — shape from above: box (plan corner R), oval, or your own outline ("Draw a shape…" switches to the drawing tools, then "Use for 3D stack"); shape from the side: straight, tapered or curved (bulge or waist); round-over or chamfer on the top/bottom edge. Layers are full or contour only (rings of a set width), with full layers at the top/bottom and any single layer switchable in the Layers tab. It slices it into layers of the sheet thickness, optionally cuts every layer in half (alternating left/right and front/back, or one direction with shifted joints — the window shows how many sheets each choice needs), places Ø8 dowel holes on the centre line of the contour, spaced symmetrically and kept off the cuts, in two staggered sets (each dowel joins two layers, every joint pinned; through holes, top layer blind from below and cut face down), nests the layers on sheets (bounding-box max-rects, 90° turns, small parts inside ring holes), and sends a sheet to the job with toolpaths (dowel holes, ring insides, outsides) or saves every sheet as a `.cncjob`. Code: `stack.js` (slicing, dowels, nesting) and `stack-ui.js` (window).
3. **Toolpaths** – Profile (outside/inside/on, tabs, smallest parts first), Pocket (islands), Drill (drill bit pecks; end mill bores a helix), Edge round (ball-nose round-over or chamfer with flat roughing and optional cut-out), V-chamfer.
4. **Export** – one file with tool changes, a file per tool, or a file per toolpath.

## Safety rules built in
- No straight plunges into material: every pass enters with a zig-zag ramp (min 5 mm); profiles enter and leave on a tangential arc lead-in on the waste side; tabs are crossed with ramps.
- Warnings: parts closer than the tool diameter, cuts deeper than the flute length, paths outside the sheet or more than 1 mm into the table, ball-nose stick-out for edge rounding.

## Machine format
Default post matches a VCarve file for the Volter: `N10` line numbers, no spaces, 3 decimals, `F` with one decimal, X Y Z on every move, `T{T}M6 / S{S}M3 / M8` at the start, park `G0X3000Y0Z{SAFE}` then `M9M5`. Z0 = table. The tool-change block (`M5 / T{T}M6 / S{S}M3`) is not yet confirmed against a VCarve multi-tool file. Everything is editable under Export → Machine format.

## Files
- `index.html` – the app (UI, views, tool library, export).
- `stack.js` / `stack-ui.js` – 3D stack: slicing, dowel placement, nesting, and its window.
- `geo.js` – drawing geometry: polylines with bulges, snapping points and intersections, fillet/chamfer, trim, offset, join/explode, transforms.
- `engine.js` – geometry and CAM: DXF parser, offsets, toolpaths, post-processor, height-map simulation. Internal Z: 0 = material top, depths negative.
- `clipper.min.js` – Clipper 6.4.2 (polygon offsets), minified.

Tool library, post settings and the current job are kept in the browser (`localStorage`); jobs can be saved/opened as `.cncjob` files.
