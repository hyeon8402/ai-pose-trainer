/**
 * Exercise logic: joint angles, state machines for rep counting, rule-based feedback and
 * per-repetition statistics. The parts are in count/; everything is reachable from here.
 * (Began as a port of pose_trainer/core/exercises.py.)
 *
 * Educational demo only: the feedback is simple geometry, not a medical assessment.
 *
 * Landmarks are arrays [x, y, visibility] in PIXEL coordinates (33 of them, MediaPipe
 * order). Indices: shoulder 11/12, elbow 13/14, wrist 15/16, hip 23/24, knee 25/26,
 * ankle 27/28 (left/right).
 */
import { HackSquatCounter, SquatCounter } from "./count/squat.js";
import { PushUpCounter } from "./count/pushup.js";
import { BenchPressCounter, ChestPressCounter } from "./count/press.js";

export { calculateAngle, depthLabel, elevation, linScore, torsoAngle } from "./count/measure.js";
export { Exercise } from "./count/exercise.js";
export { BenchPressCounter, ChestPressCounter, HackSquatCounter, PushUpCounter, SquatCounter };

export const EXERCISES = {
  Squat: SquatCounter,
  "Hack squat": HackSquatCounter,
  "Push-up": PushUpCounter,
  "Bench press": BenchPressCounter,
  "Chest press": ChestPressCounter,
};
