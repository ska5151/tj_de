# 텅장 디버깅 (tj-debug)

돈이 새는 곳을 한 줄씩 추적하는 가계부 — React + Vite + Supabase.

## 화면

| 경로 | 화면 |
| --- | --- |
| `/login` | 로그인 (아이디 또는 이메일) · 아이디 찾기 · 비밀번호 재설정 |
| `/signup` | 회원가입 (아이디·전화번호·이메일 중복확인) |
| `/` | 가계부 — 빠른 등록, 내역 수정·삭제, 고정지출 내역 `고정` 표시, 검색 (메모·카테고리·자산·#태그·금액, 이 달/전체 기간), 이체 출금·입금 자산 `없음` 지원 (1024px 이상: 등록 폼 + 내역 테이블/필터) |
| `/fixed` | 고정관리 — 월별 결제 체크 시 가계부에 지출 등록 / 해제 시 삭제, 결제일(유동 포함)·메모, 한 달만 적용 |
| `/dashboard` | 대시보드 — 하루 사용 가능 금액 · 무지출일, 전월(진행 중인 달은 지난달 같은 기간) 대비 증감 · 가장 늘어난/줄어든 카테고리, 카테고리별(예산 대비 · 전월 대비 ▲▼) / 자산 / 해시태그 / 구분별, 지출 달력, 최근 6개월 추이 (고정지출 제외 기본) |
| `/settings` | 설정 — 카테고리·예산, 자산 (드래그로 순서 변경), 월 기준일 (특정 월만 시작일 변경 가능), 전체 백업·복원(JSON: 월 기준일·카테고리·자산·고정관리·내역, 없는 항목만 합치기), CSV 내보내기(보고 있는 달/전체, 엑셀 호환) · 가져오기(미리보기, 없는 카테고리·자산 자동 생성, 이미 있는 내역 건너뛰기), 앱 설치 (PWA — 설치 가능할 때만 버튼, iOS는 홈 화면 추가 안내) |

## 초기 프로젝트 세팅

### 0. 준비물

- Node.js 18 이상 (개발 환경: Node 24 / npm 12)
- [Supabase](https://supabase.com) 계정

### 1. 저장소 받기 · 패키지 설치

```bash
git clone <저장소 주소> tj_de
cd tj_de
npm install
```

### 2. Supabase 프로젝트 만들기

1. Supabase 대시보드에서 **New project** 생성
2. **SQL Editor** 에서 [`supabase/schema.sql`](supabase/schema.sql) 전체를 붙여넣고 실행
   - 테이블: `profiles` · `categories` · `assets` · `transactions` · `fixed_expenses` · `fixed_payments`
   - 모든 테이블에 RLS 적용 (본인 `user_id` 행만 조회·수정)
   - RPC: 중복확인, 아이디 로그인(비밀번호가 맞을 때만 이메일 반환 · 15분 10회 제한), 아이디 찾기
   - 가입 트리거: 프로필만 생성 — **카테고리·자산은 빈 상태로 시작** (설정에서 직접 추가)
   - 뷰: `asset_balances` (자산별 현재 잔액)
   - 여러 번 실행해도 안전하도록 작성되어 있어, 스키마가 바뀌면 다시 전체 실행하면 됩니다
3. **Authentication → Sign In / Providers → Email** 에서 **Confirm email** 끄기 → **Save**
   - 끄면 가입 즉시 로그인됩니다
   - 켜두면 가입 후 메일 인증이 필요하고, 기본 메일 서비스는 시간당 발송 한도가 낮아
     `email rate limit exceeded` 오류가 날 수 있습니다
4. **Authentication → URL Configuration**
   - Site URL: `http://localhost:5173` (배포 시 배포 주소)
   - Redirect URLs: `http://localhost:5173/**` (비밀번호 재설정 링크가 `/reset` 으로 돌아옴, 배포 주소도 `/**` 로 추가)

### 3. 환경변수

```bash
cp .env.example .env
```

`.env` 에 Supabase 값을 입력합니다 (**Project Settings → API**).

```env
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon(public) key>
```

> `.env` 는 `.gitignore` 에 포함되어 커밋되지 않습니다. **service_role(secret) 키는 절대 넣지 마세요.**

### 4. 실행

```bash
npm run dev       # 개발 서버 → http://localhost:5173
npm run build     # 프로덕션 빌드 → dist/
npm run preview   # 빌드 결과 미리보기
```

### 5. 처음 사용

1. `/signup` 에서 가입 (가입 즉시 로그인)
2. **설정** 에서 카테고리(지출·수입·이체)와 자산을 추가하고, 필요하면 예산 · 월 기준일 설정
3. **가계부** 에서 내역 등록, **고정관리** 에서 월세·구독 등 고정지출 등록

## 기존 DB 업데이트

이미 운영 중인 DB는 `supabase/schema.sql` 을 다시 전체 실행하면 추가된 컬럼이 반영됩니다
(기존 데이터는 유지). 개별로 적용하려면:

```sql
-- 고정관리: 유동 결제일 · 메모 · 적용 기간 · 기간 묶음
alter table public.fixed_expenses alter column day drop not null;
alter table public.fixed_expenses add column if not exists memo text;
alter table public.fixed_expenses add column if not exists start_period text;
alter table public.fixed_expenses add column if not exists end_period text;
alter table public.fixed_expenses add column if not exists series_id uuid;
-- 고정관리 결제 체크 ↔ 가계부 내역 연결
alter table public.fixed_payments add column if not exists transaction_id uuid
  references public.transactions(id) on delete cascade;
```

### 아이디 로그인 보안 업데이트

예전 `email_for_username` 은 로그인하지 않아도 아이디만으로 이메일 전체를 돌려줬습니다.
이제 `login_email(아이디, 비밀번호)` 가 비밀번호가 맞을 때만 이메일을 돌려줍니다. 운영 DB에는 순서대로 적용하세요.

1. `schema.sql` 의 `login_attempts` 테이블 · `login_email` 함수 · `grant` 부분 실행 (기존 로그인은 그대로 동작)
2. 새 프론트 배포
3. `drop function if exists public.email_for_username(text);` 실행

가입 시 기본 카테고리·자산을 만들지 않도록 바꾸려면 `schema.sql` 의 `handle_new_user` 함수 부분만 실행하세요.

## 동작 참고

- **월 기준일**: 기준일을 25일로 두면 `10-25 ~ 11-24` 가 한 달로 묶이고, 화면에는 시작일이 속한 달(`2026-10`)로 표시됩니다.
- **자산 잔액** = 기초금액 + 수입 − 지출 ± 이체 (`asset_balances` 뷰).
- **고정관리**
  - 결제 체크 → 가계부에 지출 등록(결제일 기준, 유동은 오늘), 해제 → 삭제. 가계부에서 지우면 체크도 해제됩니다.
  - 수정 · 삭제는 보고 있는 달부터 적용되고 지난 달은 그대로 유지됩니다.
  - "한 달만 적용" 체크 시 해당 월에만 표시됩니다.
- **대시보드**는 고정관리로 등록된 지출을 제외하고 계산합니다.
- 데스크톱 탭 단축키: `Alt/⌘/Ctrl + 1~4`.

## 폴더 구조

```
src/
  App.jsx              라우팅 (로그인 여부에 따라 분기)
  lib/
    supabase.js        Supabase 클라이언트 (.env)
    store.jsx          인증 · 계정별 데이터(프로필·카테고리·자산·잔액) 컨텍스트
    format.js          금액 · 날짜 · 월 기준일 기간 계산
    csv.js             가계부 내역 CSV 쓰기 · 읽기 (내보내기 · 가져오기)
    backup.js          전체 백업(JSON) 만들기 · 복원 (합치기)
    useDragSort.js     드래그 순서 변경 훅
  components/          공용 UI (Layout, EntryForm, TxSheet, ui)
  pages/               화면 (Ledger, Fixed, Dashboard, Settings, Login, Signup, Reset)
supabase/schema.sql    DB 스키마 · RLS · RPC · 트리거
```
