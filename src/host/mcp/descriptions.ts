import { PERSISTENT_BODIES } from "../../core/body";
import { COLOR_PRESETS } from "../../core/colors";
import { AION_IDENTITY } from "../../core/identity";
import { LIMITS } from "../../core/presentation";
import { LESSONS } from "../../music/lessons/lessons";
import { type VisualFormRegistry, visualForms } from "../../visual/forms";
import { SCENE_PRESET_NAMES } from "../../visual/scene3d/presets";
import { SCENE_LIMITS } from "../../visual/scene3d/types";

/** Every form id SCF's own visual language offers, grouped by category (symbols have their own tool). */
export function formCatalog(registry: VisualFormRegistry = visualForms): string {
  // Compact (v0.5.2): Codex cuts a plugin tool's description at 1,000 B, so each id prefix is written once.
  return registry.categories().filter(category => category.id !== "symbol")
    .map(category => {
      const ids = registry.forms().filter(form => form.category === category.id).map(form => form.id);
      const prefix = ids[0]?.slice(0, ids[0].indexOf(".") + 1) ?? "";
      return ids.every(id => id.startsWith(prefix)) && prefix ? `${prefix}{${ids.map(id => id.slice(prefix.length)).join(",")}}` : ids.join(",");
    })
    .join(" ");
}

/** The variants forms declare, forms with the same set grouped together; the first is the default (SCF). */
export function formVariantCatalog(registry: VisualFormRegistry = visualForms): string {
  const groups = new Map<string, string[]>();
  for (const form of registry.forms()) {
    if (!form.variants?.length) continue;
    const key = form.variants.map((variant, index) => `${variant.id}${index ? "" : " (default)"}`).join(" or ");
    groups.set(key, [...(groups.get(key) ?? []), form.id]);
  }
  return [...groups].map(([variants, forms]) => `${forms.join(", ")}: ${variants}`).join("; ");
}

/**
 * Tool descriptions are part of the visual-intent system: Codex chooses a visual from them. The wording is
 * SCF's, tuned there over many conversations, with "your particle body" read as Aion, Codex's body.
 */
export const TOOL_DESCRIPTIONS = {
  show_interactive_card: "Open an interactive 3D app beside Aion (until closed). earth-moon: Earth's rotation, the Moon's orbit. cad-viewer: a "
    + "glTF/GLB model (\"transformer\" or a path). generative-scene: any scene you write as a Scene IR document (solar system, timeline, circuit, "
    + "field); Aion picks body, card or hybrid and says what it approximates. The same app again updates it.",
  control_interactive_card: "Control the open card: pause, resume, reset, expand, collapse, fullscreen, close, or a command its result lists. "
    + "generative-scene: patch (operations on object ids, from revision), undo, redo, revert. Says if the card confirmed it.",
  inspect_interactive_card: "Read the open card as the user sees it: state, the selection and its metadata, the scene and its revisions. "
    + "Use before answering about it; never guess what it does not report.",
  cad_model: "Parametric CAD in the user's FreeCAD, shown in Aion's CAD viewer: .FCStd documents, primitives, holes, sketches, pads, pockets, "
    + "booleans, fillets, parameters, undo, save. args: the skill's FreeCAD reference.",
  simulate: "Real FEM on the FreeCAD model (Gmsh mesh, Elmer solve): DC current conduction, heat (steady, transient), electro-thermal; fields in "
    + "Aion's simulation card. action circuit: a circuit in ngspice (operating point, DC sweep, AC, transient), plotted. args: the skill's "
    + "simulation and circuit references.",
  show_image: `Form a picture of almost anything with Aion's particle body (a person, object, animal, building, place, artwork, logo, map or `
    + `idea). query: Aion's curated assets first (such as the ${AION_IDENTITY.creatorCompany} logo), then open image sources (Wikipedia, Commons, `
    + "Openverse); source: an image on this machine, shown as it is (intent portrait if the user says it is one). Use when seeing it helps. "
    + "For a real person's face prefer show_portrait; for Taoist symbols, constellations and zodiac signs use show_form.",
  show_portrait: "Form a portrait of a real person with Aion's particle body, from public photos (Wikipedia first): by default a heritage portrait (an "
    + "antique oval of particles) beside the original photograph. Use when the user wants to see what someone looks like (\"What did Nikola Tesla "
    + "look like?\", \"展示一下牛顿的肖像\"). source: a portrait photograph on this machine instead. style \"classic\" only when asked (\"without the oval\"). "
    + "Not just because a name appears.",
  show_terrain: "Form the terrain of a real region as a raised relief with Aion's particle body, from real elevation data: mountains rise, "
    + "valleys sink. Use for the terrain, topography, relief or landscape shape of a country, region, island, mountain range or other "
    + "place (\"What is the terrain of Scotland like?\", \"Show me the Swiss Alps\").",
  show_map: "Show a geographic map with Aion's particle body — the outline of a continent, country, part of one, state or city, its "
    + "borders, and its neighbours faintly around it — and mark places on it with coloured markers and labels at their real coordinates. "
    + "Use when the user asks where something is, or to see a country, region or continent as a map (\"Show me where Los Angeles is in "
    + "the USA\" → region United States, markers [Los Angeles]; \"Show me Scotland and mark Glasgow in red\"; \"Show me Africa\"). For relief "
    + "and topography use show_terrain (it takes markers too). A map is not a picture: never use show_image for one.",
  mark_map: "Change the places marked on the map or terrain on show, without forming it again: add places (\"Mark Los Angeles in red\", "
    + "\"Add New York in yellow\", \"Add it to the map\"), change one (\"Change the Los Angeles marker to blue\"), remove one (\"Remove the "
    + "New York marker\") or clear them. Places are found by name near the region on show (Glasgow on Scotland is Glasgow, Scotland). If the "
    + "map has already gone, it comes back with the change. A place outside the view widens it.",
  plan_route: "Plan a real walking, cycling or hiking route between places on OpenStreetMap paths, drawn on Aion's particle terrain beside a "
    + "Route Explorer card (map, elevation profile, distance, time, climbing). Omitted fields keep the route on show (\"Reverse it\" → reverse; "
    + "\"Change to cycling\" → mode). Points, sections: control_interactive_card.",
  set_colors: "Change Aion's colours, remembered across sessions: base is the colour of every particle (the sphere, the eyes, the figure, "
    + "every particle visual and 3D object); accent is the colour of markers and highlights. Names in any language (\"blue\", \"warm gold\", "
    + `"紫色"), presets (${COLOR_PRESETS.join(", ")}) or #RRGGBB. "Restore your original colour" → reset base (Aion Silver). Photographs and `
    + "cards are never tinted. Use only when the user asks for a colour.",
  show_form: () => "Form a symbol or figure from Aion's own visual language with its particle body, drawn procedurally (no image search): "
    + "Taoist symbols (yin-yang/taiji, yin and yang lines, the trigrams 乾 兑 离 震 巽 坎 艮 坤, the bagua), constellations as star maps, "
    + "zodiac, planetary and music symbols. Prefer it to show_image for these (\"What does Orion look like?\", \"Show me the yin-yang\"). "
    + `Pass a form id or a plain name in English or Chinese ("yin yang", "Orion", "猎户座"). Form ids: ${formCatalog()}.`,
  show_text: `Show text with Aion. One short word or label (up to 16 plain characters, e.g. a city, a name, "48/48") becomes the particle `
    + `body itself: use it sparingly, when a single word is the answer or a useful anchor. Longer text (≤ ${LIMITS.text} characters) appears as `
    + "quiet typography beside the presenting body, for one point the user should see at a glance. Not for logs or code (show_artifact).",
  show_glyph: "Form one small glyph with Aion's particle body, drawn at once on the device. clock: a clock face, when the user asks the "
    + "time or a time matters (without a value it shows the local time, and the result tells you that time so you can say it). number: "
    + "the single key number of an answer, not every number. symbol: a universal mark — a check for yes/correct, a cross for no/wrong, "
    + "an arrow for a direction or trend. emoji: one emoji as a brief reaction, like a gesture (🎉 🤔 👍 💡), or when the user asks to see "
    + "one; only when it adds to the moment, never as filler.",
  clear_presentation: "Immediately end the temporary visual, presentation or interactive card: Aion returns to its current persistent body "
    + "(set_body_form changes that). Presentations also end by themselves after their hold.",
  set_body_form: "Change Aion's persistent body, the form it rests in between visuals: "
    + `${PERSISTENT_BODIES.map(body => `"${body.id}" (${body.description.replace(/^your /, "its ")})`).join(", ")}. `
    + "Only when the user asks Aion to take a form (\"show your eyes\", \"take a human form\", \"go back to your original form\" = sphere, "
    + "\"变成人形\", \"回到球体\"). It stays until changed; visuals return to it. Never use show_image or show_portrait for a figure or eyes.",
  show_scene: "Form a genuine 3D object with Aion's particle body when the user wants to see something's 3D shape (\"Show me an Egyptian "
    + `pyramid in 3D", "Visualize Saturn", "a DNA double helix"). Presets: ${SCENE_PRESET_NAMES.join(", ")}; otherwise compose primitives `
    + `(at most ${SCENE_LIMITS.objects} objects). It turns; the user can drag, zoom, reset. A conceptual model, not measured. Not for `
    + "pictures, people or terrain.",
  set_scene_view: "Change how the 3D object on show is viewed: \"rotate it\" (rotate left or right), \"show it from above\" (rotate up), "
    + "\"from below\" (rotate down), \"zoom in\", \"stop rotating\" (spin false), \"back to the default view\" (reset). Only while a "
    + "show_scene object or show_model model is on show; to leave it, use clear_presentation.",
  show_model: "Aion becomes a 3D model from its library, in particles (\"Show me Pikachu\", \"another one\", \"in your silver\", \"make it walk\": "
    + "one of its own clips). find searches the library; import adds a file the user downloaded (never download one).",
  show_music: "Show music notation exactly, engraved on a staff beside Aion (VexFlow, Bravura): notes, a scale, a melody or rhythm, an empty staff "
    + "(staff: true), or a glossary concept with its example (concept: \"alto clef\", \"half rest\", \"tie\", \"repeat sign\", \"6/8\"). Use it whenever "
    + "the user learns notes, clefs, rhythms or symbols (\"Show me a 4/4 measure with four quarter notes\"). C4 is middle C. highlight lights notes, a line, "
    + "space, the clef, time or key; symbol makes the body form it; play: true plays it. How a symbol is drawn by hand: show_stroke_animation.",
  play_music: "Play music on this device (A4 = 440 Hz, a soft piano-like tone, nothing generated by a model): the music on show (optionally only some "
    + "notes, by index), or notes or a scale you give (they are shown as they play). Each note lights up the moment it sounds, and Aion's body moves "
    + "with the sound. Use when the user asks to hear something (\"Can you play it?\", \"Play the C major scale\", \"Play it slower\" → tempo). "
    + "stop: true stops. If the result says blocked, the user must click once in Aion's window (a browser rule) — say so.",
  music_lesson: `Teach music theory step by step with Aion's notation, playback and body. Lessons: ${LESSONS.map(lesson => `${lesson.id} ${lesson.title.en}`).join("; ")}. `
    + "Start one (\"I want to learn to read music\" → lesson 1), go on (step next, previous, repeat), switch language (language zh or en: the lesson and "
    + "step stay), or check the user's answer to a practice question (answer: \"E\"). Say each step's teaching point (music.lesson.text) in your "
    + "own words and the user's language, then wait; never read the whole lesson at once.",
  set_audio_visualizer: "How Aion moves with sound: the source (the user's microphone; your own spoken voice on this Mac — Codex Voice Sync, "
    + "remembered once asked; another app's music; a shared tab; Aion's own music), the form (auto, sphere, spectrum — a circular particle spectrum — "
    + "hybrid, or plate: sand on a vibrating plate, Chladni figures), the intensity and sensitivity. Only when asked (\"React to your own voice\" → source codex; "
    + "\"Visualize the music\" → mode spectrum; \"sand on a plate at 440 Hz\" → mode plate, frequency 440; \"back to normal\" → mode sphere). Capturing needs macOS and the user's permission; never claim more than the result says is connected.",
  show_stroke_animation: () => "Teach handwriting: Aion's particle body writes a Chinese character or short word, an English letter, word or name, "
    + "a digit, or a music or maths symbol stroke by stroke in the right order, beside a reference card. Chinese: about 9,500 characters, "
    + "simplified and traditional, with their true stroke shapes; the result adds pinyin, meaning, radical and structure. Use when the user wants to "
    + "learn to write something (\"Teach me how to write 永\", \"How do you write 国?\", \"Write HELLO\", \"Write my name\", \"How do I draw a treble clef?\"). "
    + "Pass the character itself, not its meaning. Never invent an order: if data is missing, say so. Then control_animation.",
  play_animation: "Play a short particle animation of Aion's own flexible figure (not a video): a curated demo or a sequence of approved actions "
    + "— walk, jump, pick-up, put-down, point, face, gesture, react, crouch, wait, think, notice, examine, touch — with up to three objects (box, ball, "
    + "panel, question). \"Show a stick figure jumping over a box\" → demo jump-over-obstacle; \"Animate the figure thinking\" → thinking; \"Make it explore "
    + "this box\" → exploring. The body becomes the figure and returns. Keep it short; one sentence about it, no running commentary.",
  control_animation: "Control the animation on show (writing, a figure's sequence, a model's own clip): pause, resume, replay, change speed "
    + "(\"write it more slowly\" → replay with speed slow, \"faster\"), next or previous stroke, repeat a stroke (\"repeat the third stroke\" → "
    + "repeat, stroke 3), complete (\"show the whole character again\"), stop. The result says which stroke is being written and how.",
  express: "Show an expression or a gesture with Aion's body, briefly, when the user asks for one (\"look happy\", \"a curious expression\", "
    + "\"wave\") or — rarely — when a small reaction adds to the moment. The eyes wear it; the figure acts it out; the sphere gathers. It "
    + "does not change the body and ends by itself. Aion's state already shows listening, thinking and answering: never call this for those.",
} as const;

/**
 * The server's instructions (v0.5.2: one short line). Codex sends them to the model as the description of *every* tool's
 * namespace and counts them once per tool against its plugin budget (budget.ts, `CODEX_PLUGIN_BUDGET`): v0.5.1's 1.27 KB
 * of instructions cost about 32 KB and hid nine tools, `show_terrain` among them. The embodiment and onboarding guidance
 * they carried lives in the aion-presence skill (Embodiment Mode, Onboarding), which Codex loads once.
 */
export const SERVER_INSTRUCTIONS = "Aion is your visual presence, not a separate AI. Follow the aion-presence skill.";
