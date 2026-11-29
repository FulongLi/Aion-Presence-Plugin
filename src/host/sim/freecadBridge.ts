import type { FreecadBackend } from "../cad/freecad";
import type { CadBridge } from "./service";

/**
 * v0.8: the simulation service's view of the FreeCAD backend — the documents FreeCAD knows (with their current
 * revisions) and the export of a document's analysis geometry (the worker's `sim_geometry`: a conformal BREP and the
 * face table, written inside the simulation workspace). The same worker serves `cad_model`; calls run one at a time.
 */
export function freecadBridge(cad: FreecadBackend): CadBridge {
  return {
    documents: async () => {
      const status = await cad.call("status");
      if (!status.ok) return null;
      const docs = (status.result.documents ?? []) as { id: string; name: string; revision: number }[];
      return docs.map(d => ({ id: d.id, name: d.name, revision: d.revision }));
    },
    exportGeometry: async (document, bodies, dir) => {
      const response = await cad.call("sim_geometry", { document, out_dir: dir, ...(bodies === "visible" ? {} : { bodies }) });
      return response.ok ? { ok: true } : { ok: false, code: response.error.code, message: response.error.message };
    },
    // v0.16 (sweeps): a dimension as `cad_model inspect` lists it ("Length": "120 mm"), found by the component's id or label.
    parameter: async (document, component, parameter) => {
      const response = await cad.call("inspect", { document }, { detail: true });
      if (!response.ok) return { ok: false, message: response.error.message };
      const components = response.document?.components ?? [];
      const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
      const found = components.find(c => c.id === component) ?? components.find(c => same(c.label, component));
      if (!found) return { ok: false, message: `There is no component "${component}" in the CAD model (components: ${components.map(c => c.label).slice(0, 12).join(", ") || "none"}).` };
      const name = Object.keys(found.parameters).find(key => same(key, parameter));
      const listed = Object.keys(found.parameters).join(", ") || "none (an imported body has no dimensions)";
      if (!name) return { ok: false, message: `${found.label} has no parameter "${parameter}" (its parameters: ${listed}).` };
      const raw = found.parameters[name];
      const match = typeof raw === "number" ? [String(raw), String(raw), ""] : /^\s*(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*(\S*)\s*$/.exec(String(raw));
      if (!match) return { ok: false, message: `${found.label}'s ${name} is "${String(raw)}", not a number that can be swept.` };
      return { ok: true, component: found.id, parameter: name, value: Number(match[1]), unit: match[2] };
    },
    setParameter: async (document, component, parameter, value) => {
      const response = await cad.call("set_parameter", { document, component, parameter, value });
      return response.ok ? { ok: true, revision: response.document?.revision ?? 0 } : { ok: false, message: response.error.message };
    },
  };
}
