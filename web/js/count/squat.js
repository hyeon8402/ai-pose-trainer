/**
 * Squat and hack squat.
 */
import { calculateAngle, elevation, linScore } from "./measure.js";
import { Exercise } from "./exercise.js";

const HIP_TOP_S = 0.25; // hips still this long at the top: the rep is finished (SquatCounter._hipBack)

/** Counts squats from the knee angle (hip-knee-ankle), best seen from the side. */
export class SquatCounter extends Exercise {
  label = "Squat";
  UP_ANGLE = 155;
  START_ANGLE = 145;
  DOWN_ANGLE = 110;
  MAX_TORSO_LEAN = 70; // degrees from vertical
  TRACK_DEPTH = true; // hip below knee in the picture (a free squat)

  depthPart(a) {
    // hip height against the knee: 0 = parallel (full marks), 35 degrees above = none
    if (a.depth !== null && a.depth !== undefined) return { value: a.depth, score: linScore(a.depth, 0, 35) };
    return { value: a.minAngle, score: linScore(a.minAngle, 90, 115) };
  }

  formPart(a) {
    // most forward lean of the torso during the rep
    return { value: a.formValue, score: linScore(a.formValue, 45, 70) };
  }
  SIDES = [
    [11, 23, 25, 27], // left: shoulder, hip, knee, ankle
    [12, 24, 26, 28], // right
  ];
  VISIBLE = [1, 2, 3];

  HIP_RETURN = true; // also finish a rep when the hips are back up (touch-and-go, soft knees)

  /**
   * Touch-and-go reps: many lifters go straight into the next rep with the knees still a
   * little bent, and from the front or back the knee angle at those tops reads 120-140°,
   * under the finish line learned from the first lockout (user's own videos 2026-12-18:
   * 5 reps counted as 0, 3 reps merged into 1). The hips tell it plainly: they come back to
   * within a few centimetres of where they were while standing. So a rep is also finished
   * when, after a real descent (hips at least 25% of the standing hip-ankle span lower),
   * the hips are back within 15% of that descent from the standing height, the knee has
   * opened 40° from the bottom and is above DOWN_ANGLE. Needs at least 4 frames of really
   * standing first (otherwise only the knee angle counts, as before). Picture coordinates,
   * y grows downwards.
   */
  _hipBack(angle) {
    if (!this.HIP_RETURN || this._hipY === null || this._repHipMax === null || this._hipRef.length < 4) return false;
    const spans = Object.values(this._stand).filter((xs) => xs.length >= 4).map((xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1]);
    if (!spans.length) return false;
    const ref = [...this._hipRef].sort((a, b) => a - b)[this._hipRef.length >> 1];
    const travel = this._repHipMax - ref;
    if (!(travel >= 0.25 * Math.max(...spans))) return false;
    const near = this._hipY - ref <= 0.15 * travel && angle >= this._minAngle + 40 && angle > this.DOWN_ANGLE;
    if (!near && this._hipTop === null) return false;
    const reversed = this._hipTop !== null && this._hipY - this._hipTop > 0.03 * travel;
    if (!near && !reversed) {
      // left the top zone without a real turn (e.g. the knee angle collapsed): start over,
      // so time spent outside the zone never counts as "staying at the top" (GPT review 6)
      this._hipTop = this._hipTopT = this._hipTopP = this._hipTopV = null;
      return false;
    }
    if (reversed) return true;
    // the top is where the hips stop rising: wait until they start down again (3% of the
    // descent) or stay put for HIP_TOP_S. A video that ends while they are still rising
    // leaves the rep unfinished, as before.
    if (this._hipTop === null || this._hipY < this._hipTop) {
      this._hipTop = this._hipY;
      this._hipTopT = this._t;
      this._hipTopP = this._p ? [...this._p] : null;
      this._hipTopV = this._peakV;
      return false;
    }
    return this._t - this._hipTopT >= HIP_TOP_S;
  }

  _checkStand(lm, sides, angle) {
    const {up} = this.thresholds();
    const spans = sides.map(({side:[,h,,a]}) =>
      [h, Math.hypot(lm[h][0]-lm[a][0],lm[h][1]-lm[a][1])]);
    if (this.stage === "up" && !this._descending && angle >= up) {
      for (const [h,d] of spans) {
        const xs = this._stand[h] ??= [];
        xs.push(d);
        if (xs.length > 12) xs.shift();
      }
    }
    const ratios = [];
    for (const [h,d] of spans) {
      const xs = this._stand[h];
      if (xs?.length >= 4) {
        const ref = [...xs].sort((a,b)=>a-b)[xs.length>>1];
        if (ref > 0) ratios.push(d/ref);
      }
    }
    this._shortStand = this.stage === "down" && angle > up &&
      ratios.length === sides.length && Math.max(...ratios) < 0.8;
  }
  update(lm, t) {
    this._beginFrame(t);
    const sides = lm ? this._visibleSides(lm) : [];
    if (!sides.length) {
      // nobody / no legs: the held torso still expires and the gap is counted
      this._holdTorso();
      this._noteTorsoState(this.torso !== null ? "held" : "missing");
      return this._state(null, lm ? "Step back: show hips, knees and ankles" : "No person detected", false);
    }

    const hip = this._middle(lm, sides, 1); // the moving point (hips are what the legs track)
    this._hipY = hip ? hip[1] : null;
    // Torso: only from shoulders that are really seen (a barbell often hides them). A hidden
    // shoulder used to keep its last position and still be measured and scored.
    const tp = this._torsoPoints(lm);
    const torsoNow = tp ? this._trackTorso(tp.shoulder, tp.hip) : this._holdTorso();
    this._noteTorsoState(tp ? (tp.sides === 2 ? "both" : "one") : this.torso !== null ? "held" : "missing");
    const kneeAngle = ([, h, k, a]) => calculateAngle(h, k, a);
    this._observe({
      point: hip,
      shoulder: tp?.shoulder ?? null,
      hip: tp?.hip ?? null,
      asym: this._asymmetry(lm, sides, kneeAngle),
      form: tp ? torsoNow : null, // this frame's measured lean only (never a held or old value)
    });
    const angle = this._smooth(this._bothSides(lm, sides, kneeAngle));
    this._checkStand(lm, sides, angle);
    this._trackReps(angle);
    // How low the hips went: knee -> hip height angle (0 = parallel), both legs when visible
    if (this.TRACK_DEPTH) this._trackDepth(this._bothSides(lm, sides, ([, h, k]) => elevation(k, h, this.up)));

    // Torso lean from vertical (uses the phone's tilt sensor when there is one)
    const lean = tp ? torsoNow ?? 0 : 0;
    const leanBad = (this._descending || this.stage === "down") && lean > this.MAX_TORSO_LEAN;
    if (leanBad) this._flagIssue();

    const sticky = this._stickyFeedback();
    let message;
    let ok;
    if (sticky) {
      ({ message, ok } = sticky);
    } else if (leanBad) {
      [message, ok] = ["Keep your chest up", false];
    } else if (this.stage === "down") {
      [message, ok] = ["Good depth - now stand up", true];
    } else if (this._descending) {
      [message, ok] = ["Keep going down", true];
    } else {
      [message, ok] = ["Ready - start squatting", true];
    }
    return this._state(angle, message, ok);
  }
}

/** Exercises available in the UI, in display order. */
/**
 * Hack squat (machine): seen from the side, the back rests on an inclined pad and the
 * knees usually stay a little bent at the top. Same counting as the squat with:
 * - lower knee angles: many people stop at 105-125° at the top (soft knees), and the
 *   bottom is around 60°; the top is learned from each person's own reps
 * - depth = how far the knees bend (the sled is tilted, so "hip below knee" means nothing)
 * - no torso score: the pad holds the back (its angle is the machine's, not a fault)
 * First version (2026-12-18), tuned on one side-view video (e2e/hack_heavy...).
 */
export class HackSquatCounter extends SquatCounter {
  label = "Hack squat";
  UP_ANGLE = 100; // finished: knees open past this
  START_ANGLE = 92; // a rep starts below this
  DOWN_ANGLE = 80; // deep enough: below this
  MAX_TORSO_LEAN = 999; // the pad sets the back angle
  TRACK_DEPTH = false;
  HIP_RETURN = false; // fixed lines checked on 3 videos; the hips travel along a slanted sled here

  /**
   * Fixed lines, not learned from the top like the squat: people stop at very different
   * tops on this machine (soft knees), and the knee angles differ a lot between pose
   * models on the same video (heavy: bottom ~58°, top ~112°; full: bottom ~72°, top
   * ~140°). A top learned while standing before the set (~130-150°) then blocked every
   * later rep. 100 / 92 / 80 count both models' reps on the test video.
   */
  thresholds() {
    return { up: this.UP_ANGLE, start: this.START_ANGLE };
  }

  depthPart(a) {
    // knee angle at the bottom: 75° or less = full marks, 100° = none (model-dependent: see thresholds)
    return { value: a.minAngle, score: linScore(a.minAngle, 75, 100) };
  }

  formPart() {
    return { value: null, score: null };
  }

  /**
   * Not measured on this machine: leaning back on the pad makes the torso look short, so a
   * front-diagonal view passes the "facing the camera" test and the near and far knee read
   * 19-30° apart on a symmetric lifter (video 42066, full model).
   */
  _asymmetry() {
    return null;
  }
}
