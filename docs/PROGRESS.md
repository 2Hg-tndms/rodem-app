# RODEM 앱 진행 상황

새 대화에서 이어갈 때: "docs/PROGRESS.md 보고 N단계 이어서"

| 단계 | 내용 | 상태 |
|---|---|---|
| 0 | 저장소 + Vercel 프로젝트 + Redis | ✅ 완료 (기존 Upstash DB 공유, KV_ 접두사, ADMIN_PASSWORD) |
| 1 | 서버 API (메뉴·품절·영업·주문·매출·영수증설정, rodem 인증) | ✅ 완료 (실제 DB 연결 확인: 5개 분류 · 25개 메뉴) |
| 2 | 관리자 화면(웹): 카운터+품절 / 매출 / 편집 | |
| 3 | 키오스크 화면(웹) | |
| 4 | 관리자 앱 RODEM .exe + 출력 내장 | |
| 5 | 영수증 디자인 탭 | |
| 6 | 기존 매출 이전 + 앱 내부 사본 | |
| 7 | 키오스크 앱 RODEM KIOSK .apk | |
| 8 | 자동 업데이트, 매뉴얼 | |
| 9 | 엑셀 내보내기 | |

서버 주소: **https://rodem-app.vercel.app**

다음: **2단계 관리자 화면(웹)** — 카운터(+품절 탭) / 매출 / 편집, 비밀번호 rodem 한 번 입력

결정 사항 전체: claude.ai 프로젝트 문서 `RODEM-app-plan`

## 서버 구조 (1단계)
- `lib/core.js` 공통(키 이름, 운영시간, 인증, CORS) · `lib/default-menu.js` 기본 메뉴 · `lib/sales.js` 매출 원장
- `GET /api/state?live=&menu=[&orders=1]` 앱이 주기적으로 확인. 변화 없으면 Redis 명령 1회
- `/api/orders` 주문 접수(품절·마감 검사, 가격 서버 재계산) · 완료/대기/수정/삭제 · 오픈/마감/번호초기화
- `/api/admin` 로그인·메뉴·품절·영수증 설정·사진 업로드 · `/api/photo` 사진 · `/api/sales` 매출(+기존 사이트에서 가져오기)
- Redis 키는 전부 `app:` 로 시작 (기존 rodem-cafe 키와 분리)
- 관리자 인증: 헤더 `X-Admin-Password` = Vercel 환경변수 `ADMIN_PASSWORD`
