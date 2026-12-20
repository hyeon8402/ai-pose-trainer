# v4 · 가슴, 앞어깨, 양쪽 장딴지 UV 보정
![왼쪽 v3 오른쪽 v4](compare.jpg)
![양쪽 회전 확인](angles.jpg)

Claude 적용 후보. chest-calves-v3의 muscles.u8과 manifest.json을 기준으로 patch.png를 덧씌운다. 기존 어깨와 가슴의 공통 경계를 한 곡선으로 맞추고 장딴지의 양쪽 꼭짓점과 바깥 윤곽을 넓혔다. 사용자 선을 참고해 수동으로 곡선 제어점을 잡고 모델 좌표에서 보간했다. 자동 근육 분할이나 해부학적 검증은 하지 않았다.

- body.glb Git blob be0fb72cebec68a0d11a2a50ed4bbb0e184c6956 전용. 원본 UV에 GLB 텍스처 변환을 한 번 적용한 좌표를 사용한다. 이 모델의 정규화된 원시 UV에는 약 16.003664를 곱한다. 이미 변환된 map UV에는 중복 적용 금지.
- 4096² 단일 채널 PNG 원시값을 읽는다. 255는 v3 유지, 0은 해제, 1 가슴, 2 전면 어깨, 19 장딴지. 색 공간 변환과 선형 필터링 금지. R8 약 16 MiB. adapter.mjs의 fragment를 프래그먼트 셰이더에 삽입하고 기존 tint 대신 patchedTint(변환한 UV, 기존 tint)를 쓴다. tintById는 v3 팔레트와 동일하게 갱신하며 0은 투명이다. 탭도 같은 좌표로 pick을 호출한다. WebGL2 기준이며 미지원 시 v3 유지.
- 로컬 CPU 렌더 확인. 4096 해상도에서 삼각형 중복 기록 2591픽셀 중 보정 대상 147픽셀은 기존 표시로 돌렸다. 양쪽 측면의 폭과 겨드랑이 접점, 확대 시 이음새는 폰에서 추가 확인 필요. 셰이더 통합 및 실기 성능 미검증. 앱 변경 없음.
- 재생성은 이 디렉터리에서 g++ -O3 -shared -fPIC uv.cpp -o uv.so 실행 후 Python bake.bake(p,t,uv,L) 호출. p는 원본 좌표 ×1000, t는 int32 삼각형 배열, uv는 변환 후 좌표, L은 v3 마스크. NumPy, Pillow, SciPy 필요.
