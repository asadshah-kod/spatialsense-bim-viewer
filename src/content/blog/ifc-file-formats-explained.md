---
title: "BIM file formats explained: IFC, Fragments, RVT, NWD and DWG"
description: Which file do you actually have, and which one can you share? A practical comparison of IFC, Fragments (.frag), Revit RVT, Navisworks NWD and AutoCAD DWG, and how to open each.
date: 2026-11-27
author: SpatialSense team
tags: file formats, ifc, rvt, nwd, dwg, how-to
image: /posters/basic-house.jpg
sample: basic-house
cta: walkthrough
---

A building model can arrive in many files. Some are **open exchange formats** anyone can read; others are **native files** that only make sense inside the software that wrote them. Knowing which is which saves a lot of back-and-forth.

## Quick comparison

| Format | Extension | Made by | What it holds | Opens in this viewer |
|---|---|---|---|---|
| IFC | `.ifc` | buildingSMART (open, ISO 16739) | Geometry, spatial structure and properties of a BIM model | Yes |
| Fragments | `.frag` | That Open Company (open source, MIT) | BIM geometry and data packed for fast streaming | Used inside the viewer, not opened directly |
| Revit | `.rvt` | Autodesk | A native Revit project | No: export to IFC |
| Navisworks | `.nwd`, `.nwc` | Autodesk | A federated review model, or a cache of one source model | No: export the source models to IFC |
| AutoCAD | `.dwg` | Autodesk | 2D drawings and 3D CAD geometry | No: not a BIM model |

## IFC (.ifc)

The **open exchange format** for BIM, maintained by buildingSMART International and published as ISO 16739. An IFC file is STEP text that describes every element (walls, slabs, doors, pipes), where it sits in the building, its geometry and its properties. Almost every BIM tool can export it.

**Use it** to share a model with anyone, whatever software they have. Our guide to [what an IFC file is](/blog/what-is-an-ifc-file) covers the schemas (IFC2X3, IFC4, IFC4.3) in detail. Drop one on the [viewer](/view) to open it.

## Fragments (.frag)

**That Open Fragments** is an open-source format for showing BIM models fast in a browser. Geometry is stored so it can be streamed, culled and simplified at a distance, and the IFC data stays attached to each element.

This viewer converts every IFC you open into Fragments in your browser before it draws it. The gallery samples were converted ahead of time, which is why they open in under a second. A `.frag` is a viewing format, not an exchange format: keep the IFC as the file you share.

## Revit (.rvt)

The **native project file** of Autodesk Revit. It contains everything Revit needs to keep editing the model, in a closed format that only Revit reads in full.

To share it with someone who doesn't use Revit, export it: **File → Export → IFC**. Pick IFC2X3 or IFC4 in the export settings, and check which categories and property sets are included.

## Navisworks (.nwd, .nwc)

**Autodesk Navisworks** is used to combine models from many tools for coordination and clash detection. An `.nwc` is a cache Navisworks writes for one source model; an `.nwd` is a published, self-contained federated model.

Neither is meant for exchange. To share the models, export each discipline model to IFC from the tool that authored it.

## AutoCAD (.dwg)

The **drawing format** of AutoCAD, used for plans, sections, details and 3D CAD. A DWG holds lines, blocks and solids, not BIM elements with a spatial structure and properties, so it is not a substitute for an IFC model. Export BIM data from your authoring tool as IFC instead.

## Which one should you send?

- **To anyone outside your own software:** IFC.
- **To keep editing in Revit:** the RVT, alongside an IFC for everyone else.
- **For a coordination session:** each discipline's IFC; let the reviewer federate them.
- **For drawings:** DWG or PDF, next to the model, not instead of it.

## Open your IFC

Open the [SpatialSense BIM Viewer](/view), drop your `.ifc` file and it opens in your browser without being uploaded. Or [explore the gallery](/explore) first: the Basic House sample started as a 53 MB IFC.
