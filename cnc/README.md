# CNC Studio

Browser replacement for the VCarve steps the team uses every day: import a DXF (or draw shapes), add toolpaths, export a `.nc` program for the Volter CNC (NLNC control).

Live at `https://app.dedesbaldai.lt/cnc/` (behind the hub password, `gate.js`).

## Steps
1. **Job** – sheet size, Z zero (table or material top), XY origin, safe Z, park position.
2. **Shapes** – import DXF (LINE, ARC, CIRCLE, LWPOLYLINE/POLYLINE with bulges, ELLIPSE, SPLINE; open segments are joined), or draw rectangles/circles. Select by layer.
3. **Toolpaths** – Profile (outside/inside/on, tabs, smallest parts first), Pocket (islands), Drill (drill bit pecks; end mill bores a helix), Edge round (ball-nose round-over or chamfer with flat roughing and optional cut-out), V-chamfer.
4. **Export** – one file with tool changes, a file per tool, or a file per toolpath.

## Safety rules built in
- No straight plunges into material: every pass enters with a zig-zag ramp (min 5 mm); profiles enter and leave on a tangential arc lead-in on the waste side; tabs are crossed with ramps.
- Warnings: parts closer than the tool diameter, cuts deeper than the flute length, paths outside the sheet or more than 1 mm into the table, ball-nose stick-out for edge rounding.

## Machine format
Default post matches a VCarve file for the Volter: `N10` line numbers, no spaces, 3 decimals, `F` with one decimal, X Y Z on every move, `T{T}M6 / S{S}M3 / M8` at the start, park `G0X3000Y0Z{SAFE}` then `M9M5`. Z0 = table. The tool-change block (`M5 / T{T}M6 / S{S}M3`) is not yet confirmed against a VCarve multi-tool file. Everything is editable under Export → Machine format.

## Files
- `index.html` – the app (UI, views, tool library, export).
- `engine.js` – geometry and CAM: DXF parser, offsets, toolpaths, post-processor, height-map simulation. Internal Z: 0 = material top, depths negative.
- `clipper.min.js` – Clipper 6.4.2 (polygon offsets), minified.

Tool library, post settings and the current job are kept in the browser (`localStorage`); jobs can be saved/opened as `.cncjob` files.
