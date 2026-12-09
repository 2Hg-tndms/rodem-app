# RODEM 앱 진행 상황

새 대화에서 이어갈 때: "docs/PROGRESS.md 보고 N단계 이어서"

| 단계 | 내용 | 상태 |
|---|---|---|
| 0 | 저장소 + Vercel 프로젝트 + Redis | ✅ 완료 (기존 Upstash DB 공유, KV_ 접두사, ADMIN_PASSWORD) |
| 1 | 서버 API (메뉴·품절·영업·주문·매출·영수증설정, rodem 인증) | ✅ 완료 (실제 DB 연결 확인: 5개 분류 · 25개 메뉴) |
| 2 | 관리자 화면(웹): 카운터+품절 / 매출 / 편집 | ✅ 완료 (https://rodem-app.vercel.app/admin/) |
| 3 | 키오스크 화면(웹) | ✅ 완료 (https://rodem-app.vercel.app/kiosk/) |
| 4 | 관리자 앱 RODEM .exe + 출력 내장 | ✅ 빌드 완료 — 사용자 실제 출력 확인 대기 |
| 5 | 영수증 디자인 탭 | ✅ 관리자 앱 v1.2.0 (실제 종이 확인 대기) |
| 6 | 기존 매출 이전 + 앱 내부 사본 | ✅ 관리자 앱 v1.3.0 |
| 7 | 키오스크 앱 RODEM KIOSK .apk | ✅ kiosk-v1.0.0 출시 (태블릿 설치 확인 대기) |
| 8 | 자동 업데이트, 매뉴얼 | |
| 9 | 엑셀 내보내기 | |

서버 주소: **https://rodem-app.vercel.app**

다음: 실제 프린터로 출력 확인(프린터 버튼 → 테스트 출력, 영수증 탭 → 이 종이 테스트 출력) → 다음 **9단계 매출 엑셀 내보내기**

결정 사항 전체: claude.ai 프로젝트 문서 `RODEM-app-plan`

## 서버 구조 (1단계)
- `lib/core.js` 공통(키 이름, 운영시간, 인증, CORS) · `lib/default-menu.js` 기본 메뉴 · `lib/sales.js` 매출 원장
- `GET /api/state?live=&menu=[&orders=1]` 앱이 주기적으로 확인. 변화 없으면 Redis 명령 1회
- `/api/orders` 주문 접수(품절·마감 검사, 가격 서버 재계산) · 완료/대기/수정/삭제 · 오픈/마감/번호초기화
- `/api/admin` 로그인·메뉴·품절·영수증 설정·사진 업로드 · `/api/photo` 사진 · `/api/sales` 매출(+기존 사이트에서 가져오기)
- Redis 키는 전부 `app:` 로 시작 (기존 rodem-cafe 키와 분리)
- 관리자 인증: 헤더 `X-Admin-Password` = Vercel 환경변수 `ADMIN_PASSWORD`

## 관리자 화면 (2단계)
- `admin/` (index.html, admin.css, admin.js) · 공통 `shared/` (style.css, fonts, rodem.js)
- 글꼴: Jua·Gowun Dodum 은 한글 2,350자 전체 (메뉴 이름을 새로 넣어도 안 깨짐). 다시 만들기: `python tools/build-fonts.py`
- 출력: `window.rodemNative.print` 가 있으면 앱 내장 출력(4단계), 없으면 기존 프린트 서버 localhost:4000
- "자동출력" + "이 컴퓨터에서 출력" 둘 다 ON 인 컴퓨터만 새 주문을 자동 출력 (설정은 기기별 저장)
- 품절: 빠른 스위치(ICE/HOT 전체, 재료) + 메뉴별. 직접 해제할 때까지 유지
- 편집: 저장 전까지는 화면에서만 바뀜. 사진은 고르면 256px webp 로 줄여 바로 업로드(저장을 눌러야 메뉴에 반영)

## 2단계 수정 (2026-12-07)
- 로그인 유지: 브라우저는 창을 닫으면 로그아웃, 관리자 앱(4단계)은 `window.rodemNative.bootId`(부팅 시각) 가 바뀌면 다시 로그인 → 4단계 preload 에서 bootId 꼭 제공
- 비밀번호 입력 시 Caps Lock 경고
- 에이드류(ADE) 전부 ICE 전용 — 서버에 이미 저장된 메뉴는 lib/core.js MIGRATIONS 'ade-ice' 로 1회 자동 변경
- 관리자 화면 영문 굵게: 본문 font-weight 700. 한글 글꼴(Jua·Gowun)은 @font-face 굵기 범위를 400~900 으로 선언해 가짜 굵게를 막음. Open Sans 700 추가
- 카운터의 주문/품절 버튼을 가운데에 크게

## 키오스크 화면 (3단계)
- `kiosk/index.html` — 기존 VER 5.0 디자인(dc-runtime + ds-components, `shared/vendor/`) 그대로, 데이터만 서버에서
- 작업 환경의 `tools/build_kiosk.py`(저장소 밖)로 옛 템플릿에서 생성. 직접 고칠 때는 index.html 의 class Component 부분 수정
- 품절: 메뉴 카드 흐리게 + "품절" 표시, 품절 온도는 가격 자리에 "품절", 선택 시 안내. 장바구니의 품절 메뉴는 자동으로 빠짐
- 주문 실패 시 가짜 접수 화면 대신 "주문을 보내지 못했어요" 안내 (기존 데모 대체 동작 제거)
- 로고 5번 탭 없음. CLOSED 화면 새로고침 = 즉시 서버 확인

## 3단계 이후 수정 (2026-12-07)
- 키오스크: 안내는 디자인 모달(NOTICE + 확인 버튼), 접수 완료 화면 주문번호·안내 문구 크게
- 관리자: 확인·안내 창도 디자인 모달 (CONFIRM/NOTICE, 삭제류는 빨간 버튼, Enter=확인 Esc=취소). 브라우저 기본 창은 페이지 나갈 때 경고만 남음
- 메뉴마다 옵션 체크: `shotOk`(샷 추가), `lightOk`(연하게). 서버 메뉴에는 MIGRATIONS 'item-options' 로 자동 설정 (샷=기존 분류 기준, 연하게=DESSERT 빼고 모두). 편집 탭 "샷 추가 가능한 분류" 설정은 없어지고 메뉴별 체크로 대체
- 키오스크 상세: 둘 다 꺼진 메뉴는 EXTRA 영역 자체가 안 보임. 서버도 허용 안 된 옵션은 무시

## 작은 글씨 (2026-12-07)
- `--font-small`(Open Sans + 맑은 고딕/Noto Sans KR, 굵기 600) 와 `--text-small` 색: 관리자 보조 문구, 키오스크 영문 메뉴명·HOT/ICE·안내 문구에 사용. 큰 제목 글꼴은 그대로

## 관리자 앱 RODEM (4단계, 2026-12-07)
- `desktop/` — Electron 45 + electron-builder 26. `main.js`(창·출력·단축키) `preload.js`(window.rodemNative) `printer.js`(ESC/POS)
- 창은 https://rodem-app.vercel.app/admin/ 을 그대로 엶 → 화면 수정은 앱 재설치 없이 반영. 연결 실패 시 "다시 시도" 화면(10초 자동 재시도)
- `window.rodemNative` = { app:'RODEM', version, bootId, print(payload) }. bootId = 부팅 시각(분). print 는 관리자 화면 주소에서만 허용
- 출력: 기존 server.js 의 주문증/영수증 그대로 이식 (주문증 옵션 세로2배, 합계 오른쪽 작게). 출력은 한 줄로 줄 세워 순서대로. 임시 .prn 은 %TEMP% → `copy /b` → `\\localhost\SEWOO`
- 창을 내려도 확인·자동출력이 멈추지 않음(backgroundThrottling off, 앱 절전 방지). 편집 저장 안 하고 닫으면 "나가기/취소" 창
- 빌드: main 에서 desktop/ 변경 push → `.github/workflows/desktop.yml`(windows-latest) → Releases(태그 desktop-v버전) 에 `RODEM-Setup-x.x.x.exe`. 새 버전은 desktop/package.json version 올리기 (작업 환경에서 태그 push 는 막혀 있음)
- `.vercelignore` 로 desktop/.github/tools 는 Vercel 배포에서 제외
- 로컬 확인 방법: `RODEM_URL=http://localhost:8787/admin/ RODEM_PRINT_DIR=폴더 npm start` (가짜 Redis 테스트 서버와 함께) — 자동출력 1장, 재출력 2장 확인함

## 관리자 앱 v1.1.0 (2026-12-08) — 프린터 자동 찾기 + 드라이버 확인
- 공유 이름(\\localhost\SEWOO) 방식 → **설치된 프린터에 RAW 로 직접 출력** (PowerShell + winspool. 도우미 DLL 은 userData/RodemRaw-1.dll 에 한 번 컴파일해 재사용)
- 프린터 찾기(printer.js analyze): 세우테크 드라이버(이름 SEWOO/SLK, 파일 LKNEW4.*) 또는 포트 USBPOS* 인 프린터, USB 포트 우선. 직접 고른 프린터는 userData/printer.json
- 드라이버 확인: `SWPOS Port Monitor` 등록 또는 세우테크 드라이버 존재. 상태 = ready / no-driver / no-printer / spooler
- 관리자 화면(앱에서만): 카운터 위 프린터 버튼, 프린터 창(상태·설치 안내·직접 고르기·테스트 출력), 드라이버 없으면 로그인 후 안내 창 자동 표시("이 컴퓨터에서 출력" ON 일 때). 재출력 실패 시 "프린터 확인" 버튼
- 드라이버 분석(SEWOO TECH Lite 4.64): InstallShield → DriverLiteInstaller.exe 가 기종·포트를 골라 AddPrinterDriver/AddPrinter. Unidrv(LKNEW4.GPD) 무서명. 포트는 Windows 기본 USB00x 또는 세우테크 전용 USBPOS0(SWUSBMON, USB VID_0525/PID_A700). 사용권: 재배포·역분석 금지 → 앱에 넣지 않고 공식 사이트 안내만
- 자동 테스트: Actions test 잡이 Generic / Text Only + 파일 포트로 "SEWOO Test" 프린터를 만들고 test/windows-print-test.js 실행 → 통과해야 build

## 5단계 영수증 디자인 탭 (2026-12-08, 관리자 앱 v1.2.0)
- `shared/receipt.js`: 설정 + 주문 → 출력 명령 목록(ops: init/align/size/text/cut). **기본값 = 기존 출력과 바이트 동일** (시각 줄 제외 확인)
- 관리자 앱 v1.2.0: `rodemNative.printJobs(jobs)` → printer.js encodeOps(검증: 허용 명령·크기만, 글자 20000자 이하) → RAW. 레이아웃 로직은 웹에 있어서 앞으로 디자인을 바꿔도 앱 재설치 필요 없음
- shared/rodem.js printOrder(order, mode, layout): mode 'auto'·'reprint' 는 설정값. 앱 v1.2+ → printJobs, v1.0~1.1 → 고정 레이아웃 print(payload), 브라우저 → localhost:4000
- 설정(app:receipt, 8KB 이하): paperCols(48=80mm/32=58mm), lineLen, autoMode, reprintMode, ticket{title,titleSize,bellLabel,bellSize,showOrderNo,showTime,itemSize,optSize,showNotes,showTotal,totalSize,totalAlign,footer,feed}, receipt{name,nameSize,sub,subSize,bellSize,showOrderNo,showTime,itemSize,priceStyle(below|right),totalSize,showNotes,footer,feed}. 크기 = 1x/h2/w2/2x/3x
- 관리자 "영수증" 탭: 출력 방식(자동출력·재출력 종이, 종이 폭, 구분선), 주문증/영수증 설정, 실시간 미리보기(예시 주문/최근 주문, 프린터처럼 줄바꿈·한글 2칸), 이 종이 테스트 출력(앱 v1.2+), 저장/되돌리기/기본값. 다른 컴퓨터가 저장하면 고치는 중이 아닐 때 자동 갱신
- Windows 자동 테스트에 ops 출력(바꾼 설정) 바이트 비교 추가

## 6단계 기존 매출 이전 + 앱 내부 사본 (2026-12-09, 관리자 앱 v1.3.0)
- 매출 탭 → "가져오기·백업"
- 가져오기 `POST /api/sales {action:'import'}`: 기존 사이트 GET /api/sales(인증 없음)를 서버가 읽어 복사. **없는 id 만 추가**(이 앱에서 고친 기록은 그대로), 이 앱에서 지운 가져온 기록은 `app:sales:import-skip` 에 남겨 다시 안 가져옴. 원가는 이 앱에 원가가 없을 때만. 기존 기록 형식 = 새 형식(items: id,name,temp,shot,shots,light,price,qty)이라 변환 없음. 테스트용 OLD_SALES_URL 환경변수
- 되살리기 `POST /api/sales {action:'restore', salesByDate, costs}`: 백업 파일에서 없는 기록만 추가(검증: 날짜 형식, id·items·total)
- 앱 내부 사본(v1.3.0 `rodemNative.backup` save/info/openFolder): userData/backup/sales-YYYY-MM-DD_HHmmss.json + latest.json, 최근 30개. 로그인 8초 뒤(1시간 넘었으면), 2시간마다, 매출 화면을 받을 때(10분 간격) 자동 저장
- 어디서나: 백업 파일 내려받기(JSON), 백업 파일로 되살리기(파일 고르기)

## 7단계 키오스크 앱 RODEM KIOSK (2026-12-09)
- 키오스크 화면: 현금·쿠폰을 켤 때마다 "현금 결제 및 쿠폰 사용시 / 카운터에 꼭 말씀해주세요" 디자인 모달 (끌 때는 안 뜸). 모달 제목은 white-space:pre-line
- `kiosk-app/`: Capacitor 8 (Capacitor 9 는 Node 24 필요해서 8). server.url = https://rodem-app.vercel.app/kiosk/ → 화면 수정은 재설치 없이 반영. errorPath = offline.html(10초마다 재시도)
- MainActivity: 화면 꺼짐 방지(FLAG_KEEP_SCREEN_ON), 시스템 바 숨김(밀면 잠깐 표시), 켤 때 한 번 앱 고정(startLockTask, 이미 고정이면 안 물음), 뒤로 버튼 무시, WebView 글자 크기 100% 고정
- 아이콘(R + KIOSK, 갈색)·시작 화면(크림 배경 + 로고), 버전 = kiosk-app/package.json (1.2.3 → versionCode 10203)
- 서명: 저장소에 키 없음. GitHub Secret `KIOSK_KEYSTORE_B64`, `KIOSK_KEY_PASSWORD` → 있으면 그 키로 서명하고 Releases(kiosk-v버전, make_latest false)에 올림. 없으면 디버그 키로 빌드만(아티팩트)
- 워크플로 .github/workflows/kiosk.yml (ubuntu, JDK 21): npm ci → cap sync → assembleRelease → apksigner·aapt2 로 서명/패키지/버전 확인. 빌드 실패 시 오류를 ::error 알림으로 남김 (공개 API annotations 로 읽을 수 있음)
- 작업 환경에서는 Android SDK·Gradle 다운로드가 막혀 로컬 빌드 불가 → CI 로만 빌드

## 8단계 PC 키오스크 + 자동 업데이트 + 매뉴얼 (2026-12-10)
- 사용자 확인(12-10): 태블릿 키오스크·실제 프린터 출력 모두 정상
- PC 키오스크 RODEM KIOSK (Windows): desktop/ 의 두 번째 프로그램(kiosk-main.js, kiosk-builder.json, extraMetadata 로 이름·main 바꿈). 키오스크 모드, 화면 꺼짐 방지, 단축키·닫기 막기, Ctrl+Shift+Q → 관리 창(kiosk-exit.html) 비밀번호(서버 /api/admin login, 연결 안 되면 rodem SHA-256) → 끄기/새로고침/자동 실행/업데이트 설치. 처음 설치 시 로그인 자동 실행 켬
- Windows 자동 업데이트: updater.js (electron-updater, generic). publish url = releases/download/admin-latest | kioskpc-latest (워크플로가 latest.yml + exe + blockmap 덮어씀). 15초 뒤·4시간마다 확인, 자동 다운로드, 끌 때 설치. 관리자 화면 '새 버전 x 준비됨' 버튼(rodemNative.update), 오른쪽 아래 버전 표시. PC 키오스크는 일요일 9~14시 밖 + 10분 무입력 시 조용히 설치·재시작. 1.3.0 앱으로 1.4.0 이 잡히는 것 실제 확인(NsisUpdater 테스트)
- 안드로이드 자동 업데이트(1.1.0): Updater.java — GitHub API 의 kiosk-v 최신 apk, 1분 뒤·6시간마다, 일요일 9~14시 안 물음, 나중에=24시간, 캐시에 받아 FileProvider 로 설치 화면, REQUEST_INSTALL_PACKAGES, 설치 전 stopLockTask, 돌아오면 다시 고정
- 설치·운영 매뉴얼: Claude Docs 문서 https://claude.ai/artifact/UbSBuAeP1PSoZsey1q1dRN

## 매뉴얼 개편 + 앱 안 사용 설명서 (2026-12-10, 관리자 앱 v1.5.0)
- 매뉴얼 문서를 파트별 탭으로 나눔(한눈에 보기 / 1.설치 / 2.일요일 운영 / 3.관리자 앱 화면 / 4.키오스크 화면 / 5.업데이트·백업 / 6.문제 해결). 실제 화면 사진 19장에 빨간 번호 + 번호별 버튼 설명 표
- PDF(25쪽, 2.3MB)는 저장소(공개)에 두지 않고 서버 Redis `app:guide`(base64) + `app:guide:meta` 에 보관
- `api/guide.js`: GET = PDF 내려받기, GET ?meta=1 = 정보, POST {action:'upload', pdf} = 바꾸기(4MB 이하, PDF 확인). 모두 관리자 비밀번호 필요
- 바꿀 때: 사용 설명서 창 왼쪽 아래 '설명서 파일 바꾸기'(비밀번호 넣고 PDF 고르기, 3MB 이하) 또는 `ADMIN_PASSWORD=... node tools/upload-guide.js 설명서.pdf`
- 관리자 화면 오른쪽 아래 '? 사용 설명서' 버튼 → 비밀번호 다시 입력 → 내려받기 (서버 화면이라 모든 앱 버전에서 보임)
- 앱 v1.5.0: 내려받기를 묻지 않고 '다운로드' 폴더에 저장 후 바로 열기(will-download). v1.4 이하는 저장 위치를 묻는 창이 뜸
