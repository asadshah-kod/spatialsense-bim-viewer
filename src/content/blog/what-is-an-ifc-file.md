---
title: What is an IFC file? A plain-English guide to the open BIM format
description: IFC is the open file format for building and infrastructure models. Here is what is inside an .ifc file, how IFC2X3, IFC4 and IFC4.3 differ, and how to open one in your browser.
date: 2026-11-27
author: SpatialSense team
tags: ifc, bim, basics, openbim
image: /posters/tall-building.jpg
sample: tall-building
cta: walkthrough
---

An **IFC file** is a building or infrastructure model saved in the **Industry Foundation Classes** format: the open, vendor-neutral standard for exchanging BIM data. Revit, Archicad, Tekla, Allplan, Vectorworks and most other BIM tools can export it, which is why it is the format teams use to hand models to each other.

IFC is maintained by **buildingSMART International** and published as an ISO standard (ISO 16739). Nobody needs a particular vendor's software to read it.

## What is inside an .ifc file

An `.ifc` file is plain text in the STEP format (ISO 10303-21). It starts with a header that names the schema, for example `FILE_SCHEMA(('IFC4'))`, followed by numbered lines like `#1204=IFCWALL(...)`. Each line is an entity, and entities point at each other to build up the model:

- **Elements:** walls, slabs, beams, columns, doors, windows, pipes, ducts, each with its own IFC class (`IfcWall`, `IfcSlab`, `IfcDoor` and so on) and a permanent 22-character ID.
- **Spatial structure:** project, site, building, storeys and spaces, so every element knows where it belongs.
- **Geometry:** shapes described the way a designer builds them (extruded profiles, openings cut out of walls, swept solids, or plain triangle meshes), not as ready-made triangles.
- **Properties:** property sets such as fire rating, load-bearing or material, attached to each element.

That is what makes IFC more than a 3D shape: it is a database of the building that happens to have geometry.

## IFC2X3, IFC4 and IFC4.3

| Schema | Header says | What it is |
|---|---|---|
| IFC2X3 | `IFC2X3` | The long-standing workhorse. Still the most common export for buildings |
| IFC4 | `IFC4` | Released in 2013. Better geometry, more element types, better property handling |
| IFC4.3 | `IFC4X3_ADD2` | Adds infrastructure: alignments, roads, railways, bridges, earthworks. ISO 16739-1:2024 |

Most tools still export IFC2X3 by default, and buildings are well served by it. Choose IFC4 when your tools support it, and IFC4.3 for roads, rail and bridges. The [bridge sample](/explore/infra-bridge-ifc4x3) in our gallery is an IFC4.3 file.

## How to open an IFC file

You don't need Revit or a desktop viewer. Open the [SpatialSense BIM Viewer](/view) and drop your `.ifc` file onto the page. It is converted to 3D right in your browser (with the open-source web-ifc engine and That Open Fragments) and never uploaded. Files up to 300 MB open this way.

Once it is open you can orbit, focus on any surface, fly through, and measure distances in metres between corners, edges and faces. The scene report shows the schema, how many elements and storeys the model has, and how long it took to convert.

Want to try one first? [Explore the gallery](/explore) of openly licensed models from buildingSMART and BIM Whale.

Not sure whether you have an IFC at all? Read our guide to [BIM file formats](/blog/ifc-file-formats-explained).

## Common problems

- **"This doesn't look like a valid IFC file."** The file must start with `ISO-10303-21;`. A renamed `.rvt` or a zipped `.ifczip` won't open until it is exported or unzipped.
- **Missing elements.** Some exports leave out categories or use geometry types a converter can't read. Check the export settings in your authoring tool.
- **Very large files.** Big federated models take time and memory to convert in a browser on every open.

## From one model to a shared record

A single IFC is a good way to look at a design. On a real project, teams need more: the model next to the site as it is, issues raised against it, and progress tracked over time. That is what [SpatialSense](https://www.spatialsense.app/?utm_source=bim_viewer&utm_medium=blog&utm_campaign=free_viewer) is built for. See [how construction teams use BIM on site](/blog/bim-for-construction).
