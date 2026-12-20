# 3D 근육 피로도 지도 — GPT 검토 요청 (2026-12-20)

이 문서는 운동 기록 앱 "AI PT"(안드로이드 Capacitor 웹앱, 갤럭시 S25+에서 사용)에 방금 넣은 **3D 근육 피로도 지도**를 같이 검토받기 위한 자료예요.
사용자가 결정하고, Claude가 구현하고, GPT의 의견 중 검증된 것만 반영합니다.

함께 보는 그림 (`collab/design/2026-12-20_3d/`, 폰 크기 캡처는 `collab/design/screens/3d_*.png`):
- `3d_각도별.jpg`: 앱 통계 화면, 앞·탭 후·옆·뒤
- `3D피로도_돌리기.mp4`: 손가락으로 한 바퀴 돌리는 영상
- `투영맞춤_확인.jpg`: 3D 모델 점들을 2D 그림 위에 투영해 겹쳐 본 것 (청록=앞면, 분홍=뒷면)

---

## 1. 무엇을 만들었나

- 통계 탭의 "근육 피로도" 카드가 2D 사진(앞·뒤 한 장) → **손가락으로 돌리는 3D 몸**으로 바뀜.
- 근육 19개 부위마다 최근 운동 부하(%)를 색으로 칠함: 낮음 초록 · 보통 노랑 · 높음 주황 · 매우 높음 빨강, 5% 미만은 색 없음.
- 시간 슬라이더(7일 전 ~ 3일 뒤)를 움직이면 색이 바뀜. 부위를 탭하면 이름·부하·회복 시간·원인 운동이 아래에 나오고 3D에 흰 테두리.

## 2. 3D 모델

- 앱의 기존 2D 근육 그림(앞·뒤, 얼굴 없는 근육 조각상)을 사용자가 **Tripo AI**(이미지 → 3D)에 넣어 생성.
- 원본 GLB: 약 500만 삼각형, 44MB, PBR 텍스처(색 4K JPEG, 메탈/러프, 노멀맵 PNG).
- 앱용: gltfpack으로 4%로 단순화(약 20만 삼각형), 텍스처 2048(노멀·색)/1024(메탈러프) JPEG, 양자화 + meshopt 압축 → **2.3MB**.
- 표시: three.js r187에서 필요한 것만 esbuild로 묶음(0.65MB). 통계 화면을 열 때만 동적 import.
- 라이선스: Tripo 무료 플랜 결과물(Tripo가 권리 보유, 비상업 사용). 앱은 개인용 무료 앱. three.js는 MIT. 앱 정보 화면에 출처 표기.

## 3. 색칠 방식 (핵심)

모델은 **근육 구분이 없는 한 덩어리 메시**라서, 기존 2D 근육 영역(그림 위에 손으로 그린 폴리곤, 부위별)을 그대로 씀.

1. 2D 영역 폴리곤을 897×1000 캔버스(= body.webp 좌표)에 피로도 색으로 칠함 → CanvasTexture.
2. 셰이더에서 몸 표면 점의 **모델 좌표**를 구해 2D 그림 좌표로 투영:
   - 앞 그림: x = 224 − z·1004, y = 7 + (0.4895 − y)·1004 (모델은 +x 방향이 정면)
   - 뒤 그림: x = 672 + z·992, y = 6 + (0.4895 − y)·992
   - 맞춤값은 그림의 몸 외곽(알파) 높이·가운데와 모델 경계 상자로 구함. 겹쳐 보면 잘 맞음.
3. 표면 법선의 x 성분으로 앞/뒤 선택: `smoothstep(-0.18, 0.18, n.x)`로 옆구리에서 섞음.
4. 원래 텍스처 밝기를 살려서 색을 섞음: `mix(base, color * (0.45 + lum*1.1), alpha*0.82)`.
5. 탭: 레이캐스트 → 맞은 점·면 법선을 같은 식으로 2D 좌표로 → "근육 번호" 캔버스(부위마다 빨강 채널 10, 20, …)에서 읽음.

셰이더 부분 (MeshStandardMaterial.onBeforeCompile):

```js
mat.onBeforeCompile = (shader) => {
        shader.uniforms.uFat = { value: tex };
        shader.uniforms.uBodyInv = uBodyInv;
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", "#include <common>\nvarying vec3 vW3;\nvarying vec3 vN3;")
          .replace("#include <fog_vertex>", "#include <fog_vertex>\nvW3 = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvN3 = normalize(mat3(modelMatrix) * objectNormal);");
        const f = FIT;
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", "#include <common>\nuniform sampler2D uFat;\nuniform mat4 uBodyInv;\nvarying vec3 vW3;\nvarying vec3 vN3;")
          .replace(
            "#include <map_fragment>",
            `#include <map_fragment>
            {
              vec3 bp = (uBodyInv * vec4(vW3, 1.0)).xyz;
              vec3 bn = normalize(mat3(uBodyInv) * vN3);
              vec2 fu = vec2((${f.front.cx.toFixed(1)} - bp.z * ${f.front.s.toFixed(3)}) / ${PHOTO.width.toFixed(1)}, (${f.front.top.toFixed(1)} + (${f.y0} - bp.y) * ${f.front.s.toFixed(3)}) / ${PHOTO.height.toFixed(1)});
              vec2 bu = vec2((${f.back.cx.toFixed(1)} + bp.z * ${f.back.s.toFixed(3)}) / ${PHOTO.width.toFixed(1)}, (${f.back.top.toFixed(1)} + (${f.y0} - bp.y) * ${f.back.s.toFixed(3)}) / ${PHOTO.height.toFixed(1)});
              vec4 cf = texture2D(uFat, fu);
              vec4 cb = texture2D(uFat, bu);
              vec4 c = mix(cb, cf, smoothstep(-0.18, 0.18, bn.x));
              float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
              diffuseColor.rgb = mix(diffuseColor.rgb, c.rgb * (0.45 + lum * 1.1), c.a * 0.82);
            }`,
          );
      };
```

## 4. 조작

- 가로로 끌기: 회전(0.012 rad/px). 세로: ±0.35 rad 기울기.
- 캔버스 `touch-action: pan-y` → 세로로 쓸면 페이지 스크롤, 가로는 회전, 두 손가락은 앱이 확대(0.85~2.6배).
- 두 번 탭: 1.8배 확대 ↔ 원래.
- 손을 떼고 6초 뒤부터 천천히 자동 회전(0.35 rad/s). 화면이 안 보이거나 캔버스가 DOM에 없으면 렌더 루프 멈춤.
- WebGL이 안 되거나 불러오기 실패 → 기존 2D 실사 그림 그대로.
- 설정 "피로도 지도 그림": 3D(기본) / 실사 / 단순 그림.

## 5. 알고 있는 한계

1. **옆면 색 정확도**: 앞·뒤 2장 투영이라 허벅지 바깥, 옆구리, 어깨 옆처럼 정면·뒷면 경계는 두 그림 색이 섞이고 경계가 흐림.
2. 앞에서 투영하면 몸을 관통하므로 팔이 몸통 앞에 있는 자세에선 팔 뒤쪽 몸통에도 팔 색이 찍힐 수 있음(현재 모델은 팔이 벌어져 있어 거의 없음).
3. 2D 영역은 원래 2D 그림용으로 그린 것이라 3D에서 보면 가장자리가 살짝 어긋나는 곳이 있음.
4. 렌더는 GPU 없는 환경(SwiftShader)에서만 확인. 실제 폰 프레임은 아직 측정 전.
5. 자동 회전이 통계 화면을 보는 동안 계속 그림 → 배터리.

## 6. 검토해 줬으면 하는 것

1. **색칠 방식**: 앞·뒤 투영 + 법선 섞기보다 나은 현실적인 방법이 있을까? (예: 한 번만 계산해 정점마다 근육 번호를 저장하고 옆면은 이웃 정점으로 채우기, UV 공간에 근육 마스크 텍스처를 구워 두기, 왼쪽/오른쪽 옆 투영 추가 등) 각각의 장단점과 우리 상황(근육 19개, 한 덩어리 메시)에서 추천.
2. **디자인**: 색 섞는 비율, 바탕 조명·배경, 선택한 부위 표시(흰 테두리) 방식, 자동 회전 여부·속도. 피트니스 앱에서 보기 좋은 3D 근육 지도 사례가 있으면 알려줘.
3. **조작감**: pan-y로 세로 스크롤과 회전을 나눈 것, 확대 범위, 두 번 탭 확대가 자연스러운지. 더 좋은 제스처가 있으면.
4. **성능**: 20만 삼각형 + 2048 텍스처 + 셰이더 텍스처 2번 샘플이 S25+ 웹뷰에서 무리 없는지. 더 줄인다면 어디를(면 수, 텍스처, 픽셀 비율 최대 2).
5. 놓친 버그 가능성(셰이더 좌표계, 레이캐스트 법선 변환, 캔버스 재부착, 메모리 해제 등).

## 7. 답변 형식 부탁

- 결과는 `collab/reviews/2026-12-20_10_GPT_3D피로도.md`로 **직접 커밋**해 줘 (코드 web/은 고치지 않기).
- 관련 코드: `web/js/log/body3d.js`(3D 뷰어 전체), `web/js/log/body-photo.js`(2D 근육 영역), `web/js/log/app.js`의 `attach3d`·`fatigueCard`, 점검 `e2e/map3d.mjs`.

- 항목 번호별로, **꼭 고칠 것 / 고치면 좋은 것 / 그대로 둬도 되는 것**으로 나눠서.
- 제안마다 이유와 예상 작업량(작음/중간/큼).
- 확실하지 않은 건 "추측"이라고 표시.
