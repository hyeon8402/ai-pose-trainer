/**
 * Everything the camera page says in Korean: exercise names, coaching messages, how to film.
 */
// exercises.js의 영어 메시지는 테스트와 맞추기 위해 그대로 두고, 화면에 보일 때만 바꿔요.
export const EXERCISE_KO = { Squat: "스쿼트", "Hack squat": "핵 스쿼트", "Push-up": "팔굽혀펴기", "Bench press": "벤치프레스", "Chest press": "체스트 프레스" };
const FEEDBACK_KO = {
  "No person detected": "사람이 보이지 않아요",
  "Step back: show hips, knees and ankles": "뒤로 물러나서 엉덩이·무릎·발목이 보이게 해 주세요",
  "Show your full body from the side": "몸 전체가 옆에서 보이게 해 주세요",
  "Get into push-up position": "팔굽혀펴기 자세를 잡아 주세요",
  "Go lower": "조금 더 내려가요",
  "Good rep!": "좋아요!",
  "Check this rep": "이 회차는 확인 필요 (안 셈)",
  "Keep your chest up": "세는 중",
  "Good depth - now stand up": "충분해요, 이제 일어나요",
  "Good depth - push up": "충분해요, 이제 밀어 올려요",
  "Keep going down": "계속 내려가요",
  "Ready - start squatting": "준비됐어요, 앉아 보세요",
  "Keep your body aligned": "세는 중",
  "Good posture": "세는 중",
  "Get ready...": "준비하세요...",
  "Press Start": "시작을 누르세요",
  "Show your arm and hip from the side": "팔과 엉덩이가 옆에서 보이게 해 주세요",
  "Hold the bar over your chest": "바를 가슴 위로 들어 주세요",
  "Good depth - press up": "충분해요, 이제 밀어 올려요",
  "Hold your arms out in front of your chest": "팔을 가슴 앞으로 뻗어 주세요",
  "Good depth - press": "충분해요, 이제 밀어요",
  "Lower to your chest": "가슴 쪽으로 내려요",
  "Ready - start pressing": "준비됐어요, 시작해 보세요",
  "Hold the handles in front of your chest": "손잡이를 가슴 앞에서 잡아 주세요",
  "Good depth - push forward": "충분해요, 이제 앞으로 밀어요",
  "Bring the handles to your chest": "손잡이를 가슴 쪽으로 당겨요",
  "Lower the bar to your chest": "바를 가슴까지 내려요",
  "Ready - lower the bar": "준비됐어요, 바를 내려 보세요",
};
// the counters also judge posture; the app counts only, so those messages are not shown as warnings
export const POSTURE = new Set(["Keep your chest up", "Keep your body aligned"]);
export const ko = (text) => FEEDBACK_KO[text] ?? text;
export const MODEL_KO = { heavy: "정확도 우선", full: "기본", lite: "가벼운" };

export const GUIDE = {
  Squat: ["폰을 허리 높이에 고정해요 (거치대·물병에 기대기)", "몸 옆에서, 또는 45° 비스듬히 찍어요", "머리부터 발끝까지 다 나오게 (바벨까지)", "한 세트 2~10회, 20초 안쪽이 좋아요"],
  "Hack squat": ["폰을 머신 옆에 무릎~엉덩이 높이로 세워요", "몸 옆면이 보이게 (엉덩이·무릎·발목이 다 나오게)", "원판이 다리를 가리지 않는 쪽에서 찍어요", "한 세트 2~12회"],
  "Push-up": ["폰을 바닥에 세워서 2~3m 떨어뜨려요 (눕히지 말고 세워서)", "몸 옆면이 보이게 엎드려요", "머리부터 발끝까지 다 나오게", "한 세트 2~10회"],
  "Bench press": ["폰을 벤치 옆 1.5~2m, 벤치 높이에 세워요", "어깨·팔꿈치·손목·엉덩이가 옆에서 보이게", "바가 화면 밖으로 나가지 않게", "무거운 무게는 보조자와 함께"],
  "Chest press": ["폰을 머신 옆에 가슴 높이로 세워요", "어깨·팔꿈치·손목·엉덩이가 옆에서 보이게", "손잡이까지 화면에 들어오게", "한 세트 2~12회"],
};

export function explainCameraError(error) {
  switch (error && error.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "카메라 권한이 거부됐어요. 브라우저 설정에서 이 사이트의 카메라를 허용한 뒤 다시 시도해 주세요.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "이 기기에서 카메라를 찾지 못했어요.";
    case "NotReadableError":
      return "다른 앱이 카메라를 쓰고 있어요. 그 앱을 닫고 다시 시도해 주세요.";
    case "NotSupportedError":
      return "이 브라우저에서는 카메라를 쓸 수 없어요. 최신 크롬이나 사파리로 열어 주세요.";
    default:
      return `카메라를 켜지 못했어요 (${(error && error.message) || error}).`;
  }
}
