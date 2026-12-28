/**
 * Push-up.
 */
import { calculateAngle, linScore, torsoAngle } from "./measure.js";
import { Exercise, MIN_VISIBILITY } from "./exercise.js";

/**
 * Counts push-ups from the elbow angle (shoulder-elbow-wrist), side view. Only counts
 * while the body is roughly horizontal, so standing up or walking around never adds
 * reps. Body alignment is checked with the shoulder-hip-ankle (or knee) angle.
 */
export class PushUpCounter extends Exercise {
  label = "Push-up";
  TORSO_REF = "horizontal";
  UP_ANGLE = 150;
  START_ANGLE = 140;
  DOWN_ANGLE = 105;
  MAX_TILT = 40; // max degrees from horizontal (shoulder->hip line)
  MIN_BODY_ANGLE = 150; // below this the body is bent at the hips
  FORM_WORST = "min";

  formPart(a) {
    // straightest line shoulder-hip-ankle should stay near 180: 165+ full marks, 145 none
    return { value: a.formValue, score: linScore(a.formValue, 165, 145) };
  }
  SIDES = [
    [11, 13, 15, 23, 25, 27], // left: shoulder, elbow, wrist, hip, knee, ankle
    [12, 14, 16, 24, 26, 28], // right
  ];
  VISIBLE = [0, 1, 2, 3]; // shoulder, elbow, wrist, hip

  update(lm, t) {
    this._beginFrame(t);
    if (!lm) return this._state(null, "No person detected", false);
    const sides = this._visibleSides(lm);
    if (!sides.length) return this._state(null, "Show your full body from the side", false);

    // alignment uses the better-seen side; angles use both sides when possible
    const [sShoulder, , , sHip, knee, ankle] = sides[0].side.map((i) => lm[i]);
    const shoulder = this._middle(lm, sides, 0);
    const hip = this._middle(lm, sides, 3);

    // Must be in a push-up position (body roughly horizontal). "Horizontal" is judged against
    // true up from the phone's tilt sensor, so it still works with the phone on its side and
    // screen rotation locked (the picture then arrives turned by 90 degrees).
    const fromVertical = torsoAngle(shoulder, hip, this.up);
    const tilt = fromVertical === null ? 90 : Math.abs(90 - fromVertical);
    if (tilt > this.MAX_TILT) {
      this.restartMotion();
      return this._state(null, "Get into push-up position", false);
    }

    const elbowAngle = ([s, e, w]) => calculateAngle(s, e, w);
    const lowerPt = ankle[2] >= MIN_VISIBILITY ? ankle : knee[2] >= MIN_VISIBILITY ? knee : null;
    this._observe({
      point: shoulder,
      shoulder,
      hip,
      asym: this._asymmetry(lm, sides, elbowAngle),
      form: lowerPt ? calculateAngle(sShoulder, sHip, lowerPt) : null,
    });
    const angle = this._smooth(this._bothSides(lm, sides, elbowAngle));
    this._trackReps(angle);
    this._trackTorso(shoulder, hip);

    // Body alignment: shoulder-hip-ankle (fall back to knee)
    const lower =
      ankle[2] >= MIN_VISIBILITY ? ankle : knee[2] >= MIN_VISIBILITY ? knee : null;
    let aligned = true;
    if (lower) aligned = calculateAngle(sShoulder, sHip, lower) >= this.MIN_BODY_ANGLE;
    if (!aligned) this._flagIssue();

    const sticky = this._stickyFeedback();
    let message;
    let ok;
    if (sticky) {
      ({ message, ok } = sticky);
    } else if (!aligned) {
      [message, ok] = ["Keep your body aligned", false];
    } else if (this.stage === "down") {
      [message, ok] = ["Good depth - push up", true];
    } else if (this._descending) {
      [message, ok] = ["Keep going down", true];
    } else {
      [message, ok] = ["Good posture", true];
    }
    return this._state(angle, message, ok);
  }
}
