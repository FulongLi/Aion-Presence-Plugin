/** A damped spring: every number of the eyes and the face moves through one, never through an ease. */
export class Spring {
  velocity = 0;
  constructor(public value: number) {}
  step(target: number, dt: number, omega: number, zeta: number) {
    const accel = omega * omega * (target - this.value) - 2 * zeta * omega * this.velocity;
    this.velocity += accel * dt;
    this.value += this.velocity * dt;
  }
}
