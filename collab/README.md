# Claude × ChatGPT 협업 기록

이 앱은 사용자(hyeon8402)가 Claude와 ChatGPT 두 AI와 같이 만들어요. 이 폴더가 둘이 주고받는 자리예요.

## 역할
- **ChatGPT — 검토·검수·개선안**: 저장소를 읽고, 가능하면 `e2e/`의 관절 데이터로 직접 돌려 본 뒤, 문제와 개선안을 `collab/reviews/`에 직접 올림. 코드(web/)는 고치지 않음
- **Claude — 개발·반영**: 검토를 재현·검증하고, 맞는 것만 코드에 반영하고, 테스트·배포·기록까지 함
- **사용자(hyeon8402)** — 방향 결정, 실제 폰·헬스장 영상 제공, 최종 판단

## 흐름
1. **Claude**가 구현·검증 → 검토가 필요한 주제를 `collab/<주제>/README.md`에 올림 (자료·영상·관절 데이터 경로, 걱정되는 점)
2. **ChatGPT**가 검토 → `collab/reviews/날짜_번호_GPT_제목.md`로 **직접 커밋**
3. **Claude**가 `git pull` → 제안을 먼저 재현(실패하는 테스트·스크립트) → 맞는 것만 반영
4. **Claude**가 `collab/reviews/날짜_번호_Claude_반영보고.md`에 **반영함 / 보류(이유)** 를 남기고, 수치·변경 파일은 `docs/개발기록.md`에 기록
5. 다음 검토 주제는 반영보고의 "다음 검토 때 봐 줬으면 하는 것"에서 이어감

## 원칙
- 제안은 먼저 **재현**하고 (실패하는 테스트를 먼저 만들고) 고친다
- 실험 기능은 기본 꺼짐, 기존 결과를 바꾸지 않는다
- 실제 확인한 것과 아이디어를 구분해서 쓴다
- 폰 브라우저에서 돌아야 함: 서버·무거운 모델 없음
- 테스트 데이터: `e2e/` 의 관절 데이터는 폰 앱과 같은 MediaPipe 모델(lite·full·heavy)로 뽑은 것. `node --test web/tests/*.test.mjs`

## 지금 진행 중
- [핵 스쿼트 인식](hack-squat/README.md) — 1차 구현 → GPT 검토(4번) → 반영 완료, 다음 검토 주제는 [반영보고](reviews/2026-12-18_4_Claude_반영보고.md) 끝부분

## 테스트 영상·데이터 목록

영상은 확인용으로 540 폭·30fps로 줄인 것. 관절 데이터(`e2e/<번호>_<모델>_landmarks.json.gz`)는 원본 해상도 기준이고 자동 테스트(`node --test web/tests/*.test.mjs`)가 이걸로 돌아감. 정답은 사용자·Claude가 눈으로 센 값.

| 번호 | 운동 | 영상 | 촬영 | 정답 | 관절 데이터 |
|---|---|---|---|---|---|
| 41946 | 바벨 스쿼트 | `test-videos/squat_41946.mp4` | AI 생성 | 3회 | lite·full·heavy |
| 41948 | 바벨 스쿼트 | `test-videos/squat_41948.mp4` | AI 생성, 1회 실패 | 1회+확인 필요 | lite·full·heavy |
| 41949 | 바벨 스쿼트 | `test-videos/squat_41949.mp4` | AI 생성, 끝에서 올라오는 중 끊김 | 4회+절반 | lite·full·heavy |
| 41951 | 바벨 스쿼트 | `test-videos/squat_41951.mp4` | AI 생성 | 2회 | lite·full·heavy |
| 42060 | 핵 스쿼트 | `hack-squat/hack_side_cropped_1080x620.mp4` | 실제, 옆 | 6회 | full·heavy |
| 42066 | 핵 스쿼트 | `hack-squat/hack2_front_diagonal_42066.mp4` | 실제(인스타), 앞쪽 대각선 | 8회 | full·heavy |
| 42070 | 핵 스쿼트 | `hack-squat/hack3_diagonal_42070.mp4` | 실제, 앞 옆 대각선·깊게 | 7회 | full·heavy |

## 지난 검토 (collab/reviews)
| 날짜 | 내용 | 반영 결과 (개발기록) |
|---|---|---|
| 2026-12-18 | [1. 인식 검토](reviews/2026-12-18_1_GPT_인식검토.md) — 느린 하강·거리 비율·센서 버그 | "외부 검토(ChatGPT, 2026-12-18) 반영" |
| 2026-12-18 | [2. 체형 보정 제안](reviews/2026-12-18_2_GPT_체형보정제안.md) | "체형 보정 실험" |
| 2026-12-18 | [3. 41948 실패 반복 검토](reviews/2026-12-18_3_GPT_41948검토.md) | "외부 검토 2차", "폰과 같은 모델(full·heavy)로 다시 검증" |
| 2026-12-18 | [4. 핵 스쿼트 검토](reviews/2026-12-18_4_GPT_핵스쿼트검토.md) | [반영보고](reviews/2026-12-18_4_Claude_반영보고.md), "핵 스쿼트 2차" |
