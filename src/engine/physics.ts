import {
  createDefaultParams,
  type ParamValues,
  type PhysicsConfig,
  type PhysicsExternalForce,
} from '../types/live2d.ts';
import { MultiPendulumChain } from './bezierWarp.ts';

/**
 * Commercial Live2D Physics3 Engine
 *
 * Implements coupled multi-stage pendulum chains (Live2D Cubism Physics3 spec):
 * - 2-step Bangs chain
 * - 3-step Side Hair chain (mid + trailing sky-cyan tips)
 * - 3-step Back Hair chain (mid + trailing fluffy tips)
 * - 2-step High-Bounce Ahoge chain
 * - 2-step Cybernetic Cat-Ear metallic spring
 * - 2D Liquid "Eye Jelly" X/Y wobble oscillator (for glossy iris highlights)
 * - High-frequency Outer Eyelash Wing micro-wiggle
 * - 2-step Heavy Pleated Skirt cloth pendulum
 * - 3-step Light Dangling Ribbon & Hip Pouch pendulum
 * - 3-step Aquatic Whale Tail coupled S-wave pendulum (Dafeiyu)
 * - Smooth Shoulder/Sleeve Arm follow-through
 * - 2D under-damped Bust spring (drives the renderer's local chest mesh-deform field)
 */
export class Live2DPhysicsEngine {
  private hairFrontChain = new MultiPendulumChain([
    { length: 0.8, reaction: 0.95, damping: 6.4, stiffness: 52, scale: 1.0 },
  ]);

  private hairSideChain = new MultiPendulumChain([
    { length: 0.95, reaction: 1.0, damping: 5.5, stiffness: 46, scale: 0.85 },
    { length: 1.25, reaction: 1.15, damping: 4.4, stiffness: 36, scale: 1.15 },
  ]);

  private hairBackChain = new MultiPendulumChain([
    { length: 1.15, reaction: 0.92, damping: 5.0, stiffness: 38, scale: 0.85 },
    { length: 1.45, reaction: 1.1, damping: 4.0, stiffness: 30, scale: 1.15 },
  ]);

  private ahogeChain = new MultiPendulumChain([
    { length: 0.65, reaction: 1.45, damping: 3.6, stiffness: 68, scale: 1.15 },
  ]);

  private catEarChain = new MultiPendulumChain([
    { length: 0.6, reaction: 1.25, damping: 5.4, stiffness: 88, scale: 1.0 },
  ]);

  private eyeJellyXChain = new MultiPendulumChain([
    { length: 0.55, reaction: 1.35, damping: 4.2, stiffness: 95, scale: 1.0 },
  ]);

  private eyeJellyYChain = new MultiPendulumChain([
    { length: 0.55, reaction: 1.45, damping: 4.0, stiffness: 98, scale: 1.0 },
  ]);

  private lashWiggleChain = new MultiPendulumChain([
    { length: 0.45, reaction: 1.5, damping: 5.8, stiffness: 120, scale: 1.0 },
  ]);

  private skirtChain = new MultiPendulumChain([
    { length: 1.45, reaction: 0.95, damping: 4.3, stiffness: 32, scale: 1.05 },
  ]);

  private ribbonChain = new MultiPendulumChain([
    { length: 1.1, reaction: 1.15, damping: 3.8, stiffness: 34, scale: 0.85 },
    { length: 1.4, reaction: 1.35, damping: 3.1, stiffness: 26, scale: 1.2 },
  ]);

  private whaleTailChain = new MultiPendulumChain([
    { length: 1.05, reaction: 0.9, damping: 3.4, stiffness: 28, scale: 0.85 },
    { length: 1.35, reaction: 1.15, damping: 2.8, stiffness: 22, scale: 1.05 },
    { length: 1.65, reaction: 1.35, damping: 2.3, stiffness: 17, scale: 1.2 },
  ]);

  // Bust 2D spring state (normalized offsets; +Y = sag down in canvas space)
  private bustX = 0;
  private bustVX = 0;
  private bustY = 0;
  private bustVY = 0;
  private prevBodyY = 0;
  private prevBreath = 0.5;

  private prevAngleX = 0;
  private prevAngleY = 0;
  private prevAngleZ = 0;
  private prevBodyX = 0;
  private prevBodyZ = 0;
  private prevPosX = 0;
  private prevPosY = 0;
  private prevPosZ = 0;
  private prevGazeX = 0;
  private prevGazeY = 0;
  private prevEyeOpen = 1;
  private prevInitialized = false;

  private elapsed = 0;
  private blinkTimer = 2.4;
  private blinkPhase = -1;
  private stageScratch = new Float32Array(4);
  private outParams: ParamValues = createDefaultParams();

  public reset(): void {
    this.hairFrontChain.reset();
    this.hairSideChain.reset();
    this.hairBackChain.reset();
    this.ahogeChain.reset();
    this.catEarChain.reset();
    this.eyeJellyXChain.reset();
    this.eyeJellyYChain.reset();
    this.lashWiggleChain.reset();
    this.skirtChain.reset();
    this.ribbonChain.reset();
    this.whaleTailChain.reset();
    this.bustX = 0;
    this.bustVX = 0;
    this.bustY = 0;
    this.bustVY = 0;
    this.prevInitialized = false;
    this.blinkPhase = -1;
    this.blinkTimer = 2.2;
  }

  public update(
    dtRaw: number,
    input: ParamValues,
    config: PhysicsConfig,
    allowAutoBlink: boolean,
    externalForce?: PhysicsExternalForce
  ): ParamValues {
    const dt = Math.min(Math.max(dtRaw, 0.001), 0.05);
    this.elapsed += dt;

    const out = this.outParams;
    Object.assign(out, input);

    // 1. Natural Breathing cycle
    if (config.breathEnabled) {
      const wave = 0.5 + 0.5 * Math.sin(this.elapsed * 1.82 * config.breathSpeed);
      out.ParamBreath = Math.min(1, Math.max(0, wave * Math.min(1.4, config.breathAmp)));
    }

    // 2. Cybernetic Cat-Ear LED subtle alive pulse
    if (config.ledPulse) {
      const pulse = 0.09 * Math.sin(this.elapsed * 2.55) + 0.03 * Math.sin(this.elapsed * 5.2);
      out.ParamCatEarGlow = Math.max(0, Math.min(1.5, out.ParamCatEarGlow + pulse));
    }

    // 3. Natural Asymmetric Anime Auto-Blink (occasional double-blink!)
    if (config.autoBlink && allowAutoBlink) {
      if (this.blinkPhase < 0) {
        this.blinkTimer -= dt;
        if (this.blinkTimer <= 0) {
          this.blinkPhase = 0;
          const isDoubleBlink = Math.random() < 0.16;
          const jitter = 0.65 + Math.random() * 0.7;
          this.blinkTimer = isDoubleBlink ? 0.28 : Math.max(1.2, config.blinkInterval * jitter);
        }
      } else {
        const blinkDuration = 0.19;
        this.blinkPhase += dt / blinkDuration;
        if (this.blinkPhase >= 1) {
          this.blinkPhase = -1;
        } else {
          const p = this.blinkPhase;
          const closedAmount =
            p < 0.36
              ? Math.sin((p / 0.36) * (Math.PI / 2))
              : Math.cos(((p - 0.36) / 0.64) * (Math.PI / 2));
          const mult = Math.max(0, 1 - closedAmount);
          out.ParamEyeLOpen *= mult;
          out.ParamEyeROpen *= mult;
        }
      }
    }

    // 4. Multi-Stage Coupled Pendulum Physics3 Simulation
    if (config.enabled) {
      const avgEyeOpen = (out.ParamEyeLOpen + out.ParamEyeROpen) * 0.5;
      const curPosX = Number.isFinite(out.ParamBodyPosX) ? out.ParamBodyPosX : 0;
      const curPosY = Number.isFinite(out.ParamBodyPosY) ? out.ParamBodyPosY : 0;
      const curPosZ = Number.isFinite(out.ParamBodyPosZ) ? out.ParamBodyPosZ : 0;
      if (!this.prevInitialized) {
        this.prevAngleX = out.ParamAngleX;
        this.prevAngleY = out.ParamAngleY;
        this.prevAngleZ = out.ParamAngleZ;
        this.prevBodyX = out.ParamBodyAngleX;
        this.prevBodyZ = out.ParamBodyAngleZ;
        this.prevBodyY = out.ParamBodyAngleY;
        this.prevPosX = curPosX;
        this.prevPosY = curPosY;
        this.prevPosZ = curPosZ;
        this.prevBreath = out.ParamBreath;
        this.prevGazeX = out.ParamEyeBallX;
        this.prevGazeY = out.ParamEyeBallY;
        this.prevEyeOpen = avgEyeOpen;
        this.prevInitialized = true;
      }
      const vx = (out.ParamAngleX - this.prevAngleX) / dt;
      const vy = (out.ParamAngleY - this.prevAngleY) / dt;
      const vz = (out.ParamAngleZ - this.prevAngleZ) / dt;
      const vbx = (out.ParamBodyAngleX - this.prevBodyX) / dt;
      const vbz = (out.ParamBodyAngleZ - this.prevBodyZ) / dt;
      const vpx = Math.max(-8, Math.min(8, (curPosX - this.prevPosX) / dt));
      const vpy = Math.max(-8, Math.min(8, (curPosY - this.prevPosY) / dt));
      const vpz = Math.max(-8, Math.min(8, (curPosZ - this.prevPosZ) / dt));
      const vgx = (out.ParamEyeBallX - this.prevGazeX) / dt;
      const vgy = (out.ParamEyeBallY - this.prevGazeY) / dt;
      const vEyeOpen = (avgEyeOpen - this.prevEyeOpen) / dt;

      const kMult = config.hairStiffness;
      const dMult = config.hairDamping;
      const clothMult = config.clothIntensity;
      const jellyMult = config.eyeJellyIntensity;

      // Ambient subtle studio breeze so hair & ribbons never look completely frozen
      const breeze1 = Math.sin(this.elapsed * 1.45) * 0.042 + Math.sin(this.elapsed * 2.7) * 0.014;
      const breeze2 = Math.sin(this.elapsed * 1.2 + 0.8) * 0.05;

      // Optional real-device gravity & linear shake contribution (gyro mode)
      const extGravX =
        externalForce && Number.isFinite(externalForce.gravityX)
          ? Math.max(-1.2, Math.min(1.2, externalForce.gravityX))
          : 0;
      const extGravY =
        externalForce && Number.isFinite(externalForce.gravityY)
          ? Math.max(-1.2, Math.min(1.2, externalForce.gravityY))
          : 0;
      const extImpX =
        externalForce && Number.isFinite(externalForce.impulseX)
          ? Math.max(-1.5, Math.min(1.5, externalForce.impulseX))
          : 0;
      const extImpY =
        externalForce && Number.isFinite(externalForce.impulseY)
          ? Math.max(-1.5, Math.min(1.5, externalForce.impulseY))
          : 0;

      // Static gravity in the rolled head/body frame (+AngleZ / +BodyAngleZ rotate clockwise
      // in +Y-down canvas space, so world gravity (0, +1) projects onto +X — matching stepBust).
      const headGravityTilt =
        (out.ParamAngleZ / 30) * 0.72 + (out.ParamBodyAngleZ / 15) * 0.35 + extGravX * 0.72;
      const hairImpulse = (-vx * 0.017 - vz * 0.025 - vbz * 0.032) * 16 - vpx * 7.5 - extImpX * 14;

      // Front Bangs
      this.hairFrontChain.stepInto(
        dt,
        headGravityTilt * 0.68 + breeze1 * 0.75,
        hairImpulse * 0.85,
        kMult,
        dMult,
        this.stageScratch
      );
      out.ParamHairFront = this.stageScratch[0];

      // Side Hair 2-Stage Coupled Chain (Mid -> Sky-Cyan Tips cascading lag!)
      this.hairSideChain.stepInto(
        dt,
        headGravityTilt + breeze1,
        hairImpulse * 1.15,
        kMult,
        dMult,
        this.stageScratch
      );
      out.ParamHairSide1 = this.stageScratch[0];
      out.ParamHairSide2 = this.stageScratch[1];

      // Back Hair 2-Stage Coupled Chain
      this.hairBackChain.stepInto(
        dt,
        headGravityTilt * 0.92 - (out.ParamAngleX / 30) * 0.25 + breeze2,
        hairImpulse * 0.95,
        kMult,
        dMult,
        this.stageScratch
      );
      out.ParamHairBack1 = this.stageScratch[0];
      out.ParamHairBack2 = this.stageScratch[1];

      // Bouncy Ahoge reacts delightfully to nods, head rolls, breathing & happy/starry emotions!
      const happyPerk = ((out.ParamEyeLSmile + out.ParamEyeRSmile) * 0.5) * 0.2 + out.ParamEyeStarry * 0.28;
      const ahogeImpulse =
        (-vx * 0.024 - vz * 0.038 + vy * 0.022) * 18 -
        vpx * 9.0 +
        vpy * 6.5 +
        vpz * 3.2 -
        extImpX * 16 +
        extImpY * 14;
      this.ahogeChain.stepInto(
        dt,
        headGravityTilt * 0.85 + breeze1 * 1.6 + happyPerk,
        ahogeImpulse,
        kMult,
        dMult,
        this.stageScratch
      );
      out.ParamAhoge = this.stageScratch[0];

      // Cybernetic Cat Ears / Dafeiyu Head Fins
      const earImpulse =
        ((-vy * 0.036 + Math.abs(vz) * 0.014) * 20 + vpy * 7.5 + vpz * 3.8 + extImpY * 14) * config.earBounce;
      const earTarget = (out.ParamBreath - 0.5) * 0.14 * config.earBounce + extGravY * 0.16 * config.earBounce;
      this.catEarChain.stepInto(dt, earTarget, earImpulse, kMult, dMult, this.stageScratch);
      out.ParamCatEarBounce = this.stageScratch[0];

      // Eye Jelly 2D Liquid Wobble (driven by gaze flicks, head movement, and blink bounce!)
      const jellyImpulseX = ((-vgx * 0.95 - vx * 0.016 - vz * 0.018) * 18 - vpx * 5.0 - extImpX * 12) * jellyMult;
      const jellyImpulseY =
        ((-vgy * 0.95 + vy * 0.018 + vEyeOpen * 0.55) * 18 + vpy * 4.5 + vpz * 2.2 + extImpY * 12) * jellyMult;
      this.eyeJellyXChain.stepInto(dt, 0, jellyImpulseX, 1.0, 0.85, this.stageScratch);
      out.ParamEyeJellyX = this.stageScratch[0];
      this.eyeJellyYChain.stepInto(dt, 0, jellyImpulseY, 1.0, 0.85, this.stageScratch);
      out.ParamEyeJellyY = this.stageScratch[0];

      // Outer Eyelash Tip Micro-Wiggle (reacts crisply to blinks & head snaps)
      const lashImpulse = (vEyeOpen * 0.72 - vz * 0.018) * 16 * jellyMult;
      this.lashWiggleChain.stepInto(dt, 0, lashImpulse, 1.0, 1.0, this.stageScratch);
      out.ParamLashWiggle = this.stageScratch[0];

      // Pleated Skirt Heavy Cloth Sway (driven by body turn, lean, and head follow-through)
      const bodyGravityTilt =
        (out.ParamBodyAngleZ / 12) * 0.52 + (-out.ParamBodyAngleX / 15) * 0.25 + extGravX * 0.68;
      const clothImpulse = ((-vbx * 0.042 - vbz * 0.055 - vx * 0.008) * 18 - vpx * 9.5 - extImpX * 16) * clothMult;
      this.skirtChain.stepInto(
        dt,
        (bodyGravityTilt + breeze2 * 0.65) * clothMult,
        clothImpulse,
        kMult * 0.9,
        dMult,
        this.stageScratch
      );
      out.ParamSkirtSway = this.stageScratch[0];

      // Dangling Tech Ribbons & Hip Pouch 2-Stage Chain
      this.ribbonChain.stepInto(
        dt,
        (bodyGravityTilt * 1.15 + breeze1 * 1.25) * clothMult,
        clothImpulse * 1.32,
        kMult * 0.85,
        dMult * 0.92,
        this.stageScratch
      );
      out.ParamRibbonSway = this.stageScratch[1];

      // Dafeiyu 3-Stage Aquatic Whale Tail S-Wave Pendulum (BodyAngleX/Z + gentle breath buoyancy)
      const aquaticWave =
        Math.sin(this.elapsed * 1.35) * 0.14 +
        Math.sin(this.elapsed * 0.68 + 1.1) * 0.06 +
        (out.ParamBreath - 0.5) * 0.12;
      const tailGravityTarget =
        ((out.ParamBodyAngleZ / 12) * 0.48 + (-out.ParamBodyAngleX / 15) * 0.25 + extGravX * 0.65) * clothMult +
        aquaticWave * (0.65 + 0.35 * clothMult);
      const tailImpulse = ((-vbx * 0.048 - vbz * 0.052) * 16 - vpx * 8.5 - extImpX * 14) * clothMult;
      this.whaleTailChain.stepInto(
        dt,
        tailGravityTarget,
        tailImpulse,
        kMult * 0.78,
        dMult * 0.82,
        this.stageScratch
      );
      out.ParamTailSway = Math.max(-1.2, Math.min(1.2, this.stageScratch[2]));

      this.stepBust(dt, out, config, vx, vy, vbx, vbz, vpx, vpy, vpz, extGravX, extGravY, extImpX, extImpY);
    } else {
      // Drop the spring state too, so re-enabling starts from rest instead of a frozen jolt.
      this.bustX = this.bustVX = this.bustY = this.bustVY = 0;
      out.ParamBustX = 0;
      out.ParamBustY = 0;
    }

    this.prevAngleX = out.ParamAngleX;
    this.prevAngleY = out.ParamAngleY;
    this.prevAngleZ = out.ParamAngleZ;
    this.prevBodyX = out.ParamBodyAngleX;
    this.prevBodyZ = out.ParamBodyAngleZ;
    this.prevBodyY = out.ParamBodyAngleY;
    this.prevPosX = Number.isFinite(out.ParamBodyPosX) ? out.ParamBodyPosX : 0;
    this.prevPosY = Number.isFinite(out.ParamBodyPosY) ? out.ParamBodyPosY : 0;
    this.prevPosZ = Number.isFinite(out.ParamBodyPosZ) ? out.ParamBodyPosZ : 0;
    this.prevBreath = out.ParamBreath;
    this.prevGazeX = out.ParamEyeBallX;
    this.prevGazeY = out.ParamEyeBallY;
    this.prevEyeOpen = (out.ParamEyeLOpen + out.ParamEyeROpen) * 0.5;

    return out;
  }

  /**
   * Bust physics: an under-damped 2D mass-spring hung from the rib cage.
   *
   * The chest is the moving support; the soft tissue lags behind it. Body/breath velocity is
   * fed in as a driving force (same convention as the hair chains), so steady motion yields a
   * lag offset and stopping releases a decaying ~2 Hz jiggle. Outputs are normalized offsets in
   * rest-pose canvas axes (+Y = down) consumed by the renderer's local mesh-deform field.
   */
  private stepBust(
    dt: number,
    out: ParamValues,
    config: PhysicsConfig,
    vx: number,
    vy: number,
    vbx: number,
    vbz: number,
    vpx = 0,
    vpy = 0,
    vpz = 0,
    extGravX = 0,
    extGravY = 0,
    extImpX = 0,
    extImpY = 0
  ): void {
    const intensity = Number.isFinite(config.bustIntensity) ? Math.max(0, config.bustIntensity) : 1;
    if (intensity <= 0.0001) {
      this.bustX = this.bustVX = this.bustY = this.bustVY = 0;
      out.ParamBustX = 0;
      out.ParamBustY = 0;
      return;
    }
    const soft = Number.isFinite(config.bustSoftness)
      ? Math.max(0.4, Math.min(2, config.bustSoftness))
      : 1;
    const vby = (out.ParamBodyAngleY - this.prevBodyY) / dt;
    const vBreath = (out.ParamBreath - this.prevBreath) / dt;

    const kY = 150 / (soft * soft);
    const kX = 118 / (soft * soft);
    const c = 5.2 / soft;

    // Chest rises with BodyAngleY / BodyPosY / inhale → tissue lags downward (+Y).
    let fy = vby * 2.7 + vBreath * 13 + vy * 0.3 + vpy * 18 + vpz * 11 + extImpY * 22;
    // Chest swings toward +X with BodyAngleX / BodyPosX / +roll → tissue lags toward −X.
    let fx = -vbx * 1.45 - vbz * 1.8 - vx * 0.25 - vpx * 16 - extImpX * 18;
    // Clamp tracker spikes so a single noisy frame can't fling the mesh.
    const fyMax = kY * 1.4;
    const fxMax = kX * 1.4;
    fy = fy > fyMax ? fyMax : fy < -fyMax ? -fyMax : fy;
    fx = fx > fxMax ? fxMax : fx < -fxMax ? -fxMax : fx;

    // Static gravity sag in the rolled body frame (local gravity gains a +X component).
    const targetX = (out.ParamBodyAngleZ / 12) * 0.22 + extGravX * 0.26;
    const targetY = extGravY * 0.16;

    const steps = dt > 0.025 ? 2 : 1;
    const h = dt / steps;
    const decay = Math.exp(-c * h);
    for (let i = 0; i < steps; i++) {
      this.bustVY += (fy + (targetY - this.bustY) * kY) * h;
      this.bustVY *= decay;
      this.bustY += this.bustVY * h;
      this.bustVX += (fx + (targetX - this.bustX) * kX) * h;
      this.bustVX *= decay;
      this.bustX += this.bustVX * h;
    }
    const lim = 1.6;
    if (this.bustY > lim) { this.bustY = lim; this.bustVY *= -0.3; }
    else if (this.bustY < -lim) { this.bustY = -lim; this.bustVY *= -0.3; }
    if (this.bustX > lim) { this.bustX = lim; this.bustVX *= -0.3; }
    else if (this.bustX < -lim) { this.bustX = -lim; this.bustVX *= -0.3; }

    // Pendulum arc: a sideways swing also lifts the tissue a little.
    const yArc = this.bustY - 0.12 * this.bustX * this.bustX;
    out.ParamBustX = Math.tanh(this.bustX * intensity);
    out.ParamBustY = Math.tanh(yArc * intensity);
  }
}
