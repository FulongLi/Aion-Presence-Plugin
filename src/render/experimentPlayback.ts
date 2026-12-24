import { createExperiment, type Experiment } from "../physics/experiments";
import type { MorphTarget } from "../visual/types";

/**
 * An experiment, played (v0.31): while a phenomenon is the formed visual, its experiment (physics/experiments.ts) runs
 * and the renderer places its particles where the experiment's grains are. Its clock starts once the body has formed it.
 */
export class ExperimentPlayback {
  private experiment: Experiment | null = null;
  private key = "";

  reset(_target: MorphTarget | null) { this.experiment = null; this.key = ""; }
  /** The body is at rest: the experiment is put away. */
  rest(): null { this.experiment = null; this.key = ""; return null; }
  /** How far the experiment has got; null: none is running. */
  report(): Record<string, number | string> | null {
    return this.experiment ? { name: this.experiment.name, ...this.experiment.report() } : null;
  }

  sample(target: MorphTarget | null, dt: number, count: number, formed: boolean): { positions: Float32Array; count: number } | null {
    const visual = target?.visual;
    if (visual?.kind !== "phenomenon") { this.experiment = null; this.key = ""; return null; }
    const key = `${visual.name}/${visual.setting}/${count}`;
    if (!this.experiment || this.key !== key) { this.experiment = createExperiment(visual.name, visual.setting, count); this.key = key; }
    if (formed) this.experiment.step(dt);
    return { positions: this.experiment.positions, count };
  }
}
