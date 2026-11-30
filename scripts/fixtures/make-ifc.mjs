// Test IFCs generated in code: a 10 × 6 m box, storey after storey (a slab and four walls each).
//
//   node scripts/fixtures/make-ifc.mjs <out.ifc> [storeys]
//
// box-10x6m.ifc (2 storeys, 10 elements, ~6 KB) was written by this; damaged-truncated.ifc is its
// first 3,000 bytes, a body that ends mid-entity. The e2e writes a many-storey copy to a temp dir
// for a conversion slow enough to cancel.
import fs from 'node:fs';

export function boxIfc(storeys = 2) {
  let n = 0;
  const lines = [];
  const e = (s) => {
    lines.push(`#${++n}=${s};`);
    return `#${n}`;
  };
  const B64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
  const guid = () => {
    let s = '';
    for (let i = 0, v = n * 2654435761; i < 22; i++, v = Math.floor(v / 64) + i * 7919) s += B64[v % 64];
    return `'${s}'`;
  };
  const origin = e('IFCCARTESIANPOINT((0.,0.,0.))');
  const z = e('IFCDIRECTION((0.,0.,1.))');
  const x = e('IFCDIRECTION((1.,0.,0.))');
  const ax0 = e(`IFCAXIS2PLACEMENT3D(${origin},${z},${x})`);
  const ctx = e(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${ax0},$)`);
  const body = e(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${ctx},$,.MODEL_VIEW.,$)`);
  const units = e(`IFCUNITASSIGNMENT((${e('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)')}))`);
  const proj = e(`IFCPROJECT(${guid()},$,'Box',$,$,$,$,(${ctx}),${units})`);
  const sitePl = e(`IFCLOCALPLACEMENT($,${ax0})`);
  const site = e(`IFCSITE(${guid()},$,'Site',$,$,${sitePl},$,$,.ELEMENT.,$,$,$,$,$)`);
  const bPl = e(`IFCLOCALPLACEMENT(${sitePl},${ax0})`);
  const bldg = e(`IFCBUILDING(${guid()},$,'Building',$,$,${bPl},$,$,.ELEMENT.,$,$,$)`);
  e(`IFCRELAGGREGATES(${guid()},$,$,$,${proj},(${site}))`);
  e(`IFCRELAGGREGATES(${guid()},$,$,$,${site},(${bldg}))`);
  const shape = (w, d, h, px, py, pz) => {
    const pl = e(`IFCAXIS2PLACEMENT3D(${e(`IFCCARTESIANPOINT((${px.toFixed(1)},${py.toFixed(1)},${pz.toFixed(1)}))`)},$,$)`);
    const a2 = e(`IFCAXIS2PLACEMENT2D(${e(`IFCCARTESIANPOINT((${(w / 2).toFixed(2)},${(d / 2).toFixed(2)}))`)},$)`);
    const prof = e(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${a2},${w.toFixed(2)},${d.toFixed(2)})`);
    const solid = e(`IFCEXTRUDEDAREASOLID(${prof},${pl},${z},${h.toFixed(2)})`);
    return e(`IFCPRODUCTDEFINITIONSHAPE($,$,(${e(`IFCSHAPEREPRESENTATION(${body},'Body','SweptSolid',(${solid}))`)}))`);
  };
  const levels = [];
  for (let s = 0; s < storeys; s++) {
    const el = s * 3;
    const spl = e(`IFCLOCALPLACEMENT(${bPl},${e(`IFCAXIS2PLACEMENT3D(${e(`IFCCARTESIANPOINT((0.,0.,${el}.))`)},$,$)`)})`);
    const st = e(`IFCBUILDINGSTOREY(${guid()},$,'Level ${s}',$,$,${spl},$,$,.ELEMENT.,${el}.)`);
    levels.push(st);
    const items = [e(`IFCSLAB(${guid()},$,'Slab ${s}',$,$,${spl},${shape(10, 6, 0.2, 0, 0, 0)},$,.FLOOR.)`)];
    for (const [w, d, px, py] of [[10, 0.2, 0, 0], [10, 0.2, 0, 5.8], [0.2, 6, 0, 0], [0.2, 6, 9.8, 0]]) {
      items.push(e(`IFCWALL(${guid()},$,'Wall',$,$,${spl},${shape(w, d, 2.8, px, py, 0.2)},$,.STANDARD.)`));
    }
    e(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${guid()},$,$,$,(${items.join(',')}),${st})`);
  }
  e(`IFCRELAGGREGATES(${guid()},$,$,$,${bldg},(${levels.join(',')}))`);
  const head = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');
FILE_NAME('box-10x6m.ifc','2026-11-30T00:00:00',(''),(''),'SpatialSense test fixture','','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
`;
  return `${head}${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  fs.writeFileSync(process.argv[2], boxIfc(Number(process.argv[3] ?? 2)));
}
