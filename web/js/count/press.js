/**
 * Bench press and chest press.
 */
import { calculateAngle, linScore } from "./measure.js";
import { Exercise } from "./exercise.js";

/**
 * Pressing movements counted from the elbow angle (shoulder-elbow-wrist), seen from the side.
 *
 * Instead of requiring the body to lie flat, it checks the arms against the TORSO: a rep
 * only starts or finishes while the arms point away from the chest (wrist roughly
 * perpendicular to the shoulder->hip line). So the same counter works lying flat, on an
 * incline bench or sitting upright on a chest-press machine, while arms hanging by the
 * side (walking, curls) or pressing overhead never add reps.
 * (Added for the Korean fork: not part of the original project.)
 */
export class PressCounter extends Exercise {
  label = "Press";
  UP_ANGLE = 150; // arms (almost) locked out
  START_ANGLE = 140;
  DOWN_ANGLE = 100; // hands near the chest
  MIN_PRESS_ANGLE = 50; // hip-shoulder-wrist: below this the arms hang by the side
  MAX_PRESS_ANGLE = 150; // above this the arms point overhead
  SIDES = [
    [11, 13, 15, 23], // left: shoulder, elbow, wrist, hip
    [12, 14, 16, 24], // right
  ];
  VISIBLE = [0, 1, 2, 3];
  MESSAGES = {
    hidden: "Show your arm and hip from the side",
    position: "Hold your arms out in front of your chest",
    down: "Good depth - press",
    descending: "Lower to your chest",
    ready: "Ready - start pressing",
  };

  /** Angle between the torso and the arm, measured at the shoulder. */
  pressAngle(shoulder, wrist, hip) {
    return calculateAngle(hip, shoulder, wrist);
  }

  update(lm, t) {
    this._beginFrame(t);
    if (!lm) return this._state(null, "No person detected", false);
    const sides = this._visibleSides(lm);
    if (!sides.length) return this._state(null, this.MESSAGES.hidden, false);

    const shoulder = this._middle(lm, sides, 0);
    const hip = this._middle(lm, sides, 3);
    const raw = this._bothSides(lm, sides, ([s, e, w]) => calculateAngle(s, e, w));
    const press = this._bothSides(lm, sides, ([s, , w, h]) => this.pressAngle(s, w, h));
    const inPosition = press >= this.MIN_PRESS_ANGLE && press <= this.MAX_PRESS_ANGLE;

    // Straight arms that are not pointing away from the chest: not a press. Checking this
    // whenever the arms are straight means a rep can neither start nor finish there.
    if (!inPosition && raw >= this.thresholds().start) {
      this.restartMotion();
      return this._state(null, this.MESSAGES.position, false);
    }

    const wristMid = this._middle(lm, sides, 2);
    this._observe({
      point: wristMid,
      shoulder,
      hip,
      asym: this._asymmetry(lm, sides, ([s, e, w]) => calculateAngle(s, e, w)),
    });
    const angle = this._smooth(raw);
    this._trackReps(angle);
    this._trackTorso(shoulder, hip);

    const sticky = this._stickyFeedback();
    let message;
    let ok;
    if (sticky) {
      ({ message, ok } = sticky);
    } else if (this.stage === "down") {
      [message, ok] = [this.MESSAGES.down, true];
    } else if (this._descending) {
      [message, ok] = [this.MESSAGES.descending, true];
    } else {
      [message, ok] = [this.MESSAGES.ready, true];
    }
    return this._state(angle, message, ok);
  }
}

/** Bench press, flat or incline: lying on a bench, side view. */
export class BenchPressCounter extends PressCounter {
  label = "Bench press";
  TORSO_REF = "horizontal"; // shown as the bench angle: 0 = flat
  MESSAGES = {
    hidden: "Show your arm and hip from the side",
    position: "Hold the bar over your chest",
    down: "Good depth - press up",
    descending: "Lower the bar to your chest",
    ready: "Ready - lower the bar",
  };
}

/** Seated chest-press machine (or standing cable press), side view. */
export class ChestPressCounter extends PressCounter {
  label = "Chest press";

  depthPart(a) {
    return { value: a.minAngle, score: linScore(a.minAngle, 95, 120) };
  }
  UP_ANGLE = 145; // machines often stop just short of a full lockout
  START_ANGLE = 135;
  MESSAGES = {
    hidden: "Show your arm and hip from the side",
    position: "Hold the handles in front of your chest",
    down: "Good depth - push forward",
    descending: "Bring the handles to your chest",
    ready: "Ready - start pressing",
  };
}
