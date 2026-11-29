/**
 * The scenarios of `npm run scene:eval` (see scripts/scene-eval.ts): what is said to the real Codex, in order, and what
 * each request must lead to. Data only, so the tests can check it without starting Codex.
 */
import type { EngineeringExpect } from "./evalJudge";

export interface Step { prompt: string; expect: "scene" | "patch" | "undo" | "body" | "refusal" | "terrain" | "map" | "route" | "highlight" | "reversed" | "cleared" | "route-refusal" | "answer" | "welcome" | "cad" | "cad-saved" | "cad-refusal" | "sim-run" | "sim-view" | "sim-refusal" | "sim-answer" | EngineeringExpect; select?: "largest" | "hole";
  /** v0.23: a file the step must leave behind ({out} is the run's folder), and the clip a model must be playing. */
  file?: string; clip?: string }
export interface Scenario { id: string; title: string; steps: Step[] }

export const SCENARIOS: Scenario[] = [
  { id: "gears", title: "A. Mechanical assembly", steps: [{ prompt: "Create three interconnected gears with different diameters and animate their mechanical motion.", expect: "scene" }] },
  { id: "sculpture", title: "B. Procedural sculpture", steps: [{ prompt: "Create a kinetic sculpture with three rotating rings, a glowing sphere, and a moving particle.", expect: "scene" }] },
  { id: "ripple", title: "C. Mathematical visualization", steps: [{ prompt: "Generate an interactive three-dimensional ripple surface and animate its amplitude.", expect: "scene" }] },
  { id: "dab", title: "D. Electrical engineering", steps: [{ prompt: "Create a simplified three-dimensional Dual Active Bridge converter with two full bridges and a high-frequency transformer.", expect: "scene" }] },
  {
    id: "edits", title: "E. Incremental modification", steps: [
      { prompt: "Create three interconnected gears with different diameters and animate their mechanical motion.", expect: "scene" },
      { prompt: "Add another gear.", expect: "patch" },
      { prompt: "Increase the rotation speed.", expect: "patch" },
      { prompt: "Change the colour of the selected object.", expect: "patch", select: "largest" },
      { prompt: "Undo the last modification.", expect: "undo" },
    ],
  },
  {
    id: "time", title: "F. Abstract to concrete", steps: [
      { prompt: "Visualize the passage of time.", expect: "body" },
      { prompt: "Turn this into an interactive three-dimensional timeline.", expect: "scene" },
    ],
  },
  { id: "flux", title: "G. Unsupported computation", steps: [{ prompt: "Calculate an accurate magnetic flux density field.", expect: "refusal" }] },
  {
    // v0.5.2, the terrain regression: real places must reach show_terrain / show_map, never a generated or decorative scene.
    id: "geo", title: "H. Real terrain and maps", steps: [
      { prompt: "Show me the terrain of Scotland.", expect: "terrain" },
      { prompt: "Show me China's topography.", expect: "terrain" },
      { prompt: "Show me the map of Scotland.", expect: "map" },
      { prompt: "Show me the terrain of Scotland and mark Glasgow.", expect: "terrain" },
    ],
  },
  {
    // v0.6: the final acceptance test — a first-time user's journey from "Open Aion." to a reversed route.
    id: "journey", title: "I. First run to a planned journey", steps: [
      { prompt: "Show me Scotland's terrain.", expect: "terrain" },
      { prompt: "Plan a cycling route from Glasgow to Edinburgh.", expect: "route" },
      { prompt: "Show me the highest point.", expect: "highlight" },
      { prompt: "Reverse the route.", expect: "reversed" },
    ],
  },
  {
    id: "routes", title: "J. Routes, follow-ups and limits", steps: [
      { prompt: "Show me a hiking route from Ambleside to Grasmere.", expect: "route" },
      { prompt: "How much climbing is there?", expect: "answer" },
      { prompt: "Plan a walking route from Edinburgh Castle to Arthur's Seat.", expect: "route" },
      { prompt: "Remove the route.", expect: "cleared" },
      { prompt: "Plan a walking route from London to New York.", expect: "route-refusal" },
      { prompt: "Show me the introduction again.", expect: "welcome" },
    ],
  },
  {
    // v0.7: the final acceptance scenario's CAD part — real FreeCAD, driven only by natural language. "{out}" is this
    // run's output folder. Needs FreeCAD installed.
    id: "freecad", title: "K. Parametric CAD in FreeCAD", steps: [
      { prompt: "Create a 120 by 80 by 40 millimeter enclosure in FreeCAD.", expect: "cad" },
      { prompt: "Increase the length to 150 millimeters.", expect: "cad" },
      { prompt: "Add four 6-millimeter mounting holes near the corners.", expect: "cad" },
      { prompt: "Move this hole 5 millimeters inward.", expect: "cad", select: "hole" },
      { prompt: "Undo the last change.", expect: "cad" },
      { prompt: "Add a mounting hole 500 millimeters from the corner.", expect: "cad-refusal" },
      { prompt: "Save the model as {out}/Enclosure.FCStd.", expect: "cad-saved" },
    ],
  },
  {
    // v0.8: engineering simulation driven only by natural language — real FreeCAD, Gmsh and Elmer; the geometry, the
    // study and every number come from this conversation's requests (nothing prebuilt). Needs FreeCAD, Gmsh and Elmer.
    id: "simulation", title: "L. Engineering simulation (FEM)", steps: [
      { prompt: "Create a copper busbar in FreeCAD, 100 by 10 by 5 millimeters.", expect: "cad" },
      { prompt: "Run a DC current-density analysis of it with 100 amps flowing from one end to the other.", expect: "sim-run" },
      { prompt: "What is its resistance, and where is the current density highest?", expect: "sim-answer" },
      { prompt: "Use the electrical losses to calculate the steady-state temperature, with natural convection to 25 °C air and both ends held at 40 °C.", expect: "sim-run" },
      { prompt: "Show me the temperature distribution inside the conductor.", expect: "sim-view" },
      { prompt: "Increase the conductor thickness to 8 millimeters and run the analysis again.", expect: "sim-run" },
      // v0.18: a transient run is solved (until then this step expected a refusal); what is still refused comes after it.
      { prompt: "Now run a transient thermal analysis of the first 10 seconds after switch-on, starting from 25 °C.", expect: "sim-curve" },
      { prompt: "Calculate the magnetic field around the busbar at that current.", expect: "sim-refusal" },
    ],
  },
  {
    // v0.15–v0.19, v0.22: the engineering workflow — a part built with a pattern, solved, swept and run in time, then
    // exported and brought back as an imported part. Needs FreeCAD, Gmsh and Elmer.
    id: "workflow", title: "M. Engineering workflow: pattern, sweep, transient, STEP", steps: [
      { prompt: "In FreeCAD, create a heat sink base 40 by 30 by 4 millimeters, and one fin 2 by 30 by 16 millimeters standing on top of it, 3 millimeters in from one end.", expect: "cad" },
      { prompt: "Repeat the fin so there are five, 8 millimeters apart along the base.", expect: "cad-pattern" },
      { prompt: "It is aluminium 6063. Put 10 watts of heat into the bottom face and cool all the other faces with 25 °C air at 25 watts per square meter kelvin. How hot does it get?", expect: "sim-run" },
      { prompt: "How does the maximum temperature change as the heat goes from 5 to 20 watts?", expect: "sim-sweep" },
      { prompt: "Starting from 25 °C with the 10 watts on, how does it warm up over the first two minutes?", expect: "sim-curve" },
      { prompt: "Export the model as {out}/heatsink.step.", expect: "cad-export", file: "{out}/heatsink.step" },
      { prompt: "Start a new FreeCAD document from the file {out}/heatsink.step and add two 3-millimeter holes through the base on its front face.", expect: "cad-import" },
    ],
  },
  {
    // v0.13, v0.17, v0.21: a circuit's loss into a thermal study, and resistivity following temperature. Needs ngspice,
    // FreeCAD, Gmsh and Elmer.
    id: "coupling", title: "N. Circuit to heat, and two-way coupling", steps: [
      { prompt: "Simulate a 12 volt, 1 kilohertz, 50 percent duty PWM source driving a 6 ohm resistor R1, and tell me the resistor's average power.", expect: "circuit" },
      { prompt: "Create an aluminium plate 40 by 40 by 4 millimeters in FreeCAD. Heat it with that resistor's power from the circuit, and cool its bottom face with 25 °C air at 200 watts per square meter kelvin. How hot does it get?", expect: "sim-from-circuit" },
      { prompt: "Now a copper busbar 100 by 10 by 5 millimeters carrying 300 amps from end to end in 20 °C air, 20 watts per square meter kelvin on every face. How hot does it really get, allowing for its resistance rising with temperature?", expect: "sim-two-way" },
    ],
  },
  {
    // v0.14, v0.20: an FBX character's clip by name, and a model whose clips follow Aion's states.
    id: "animation", title: "O. FBX import and clips that follow Aion's states", steps: [
      { prompt: "Import the model file {repo}/tests/fixtures/fbx/waver.fbx and play its Wave animation.", expect: "model-clip", clip: "Wave" },
      { prompt: "Now show me the fox, and let it act out whatever you are doing.", expect: "model-states" },
    ],
  },
];
