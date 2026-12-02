# mollu-archive (몰루 아카이브)

블루 아카이브의 게임 정보를 모아 두는 비상업 팬 아카이브. 지금은 총력전·대결전 택틱 작성·공유·통계와 미래시를 만든다. 서비스 이름은 "몰루 아카이브", 영문 표기는 `mollu-archive`다(예전 이름: ba-archive).

기준 문서(명세서, 디자인 기준, 운영 문서, 조사 기록)는 비공개 문서 저장소에 있다. 그 저장소의 규칙은 아래 줄로 불러온다.

@~/.claude/mollu-archive-private.md

## 목표

- 1단계(지금): 택틱 편집기, 택틱 읽기 화면, 공유, 서비스 내 통계, 계정. 범위는 명세서 4.1절을 따른다.
- 2단계: 내 총력전 기록과 한국 서버 통계, 일본·유럽 순위 데이터 연동(허락을 받은 뒤), 미뤄 둔 편집·보기 기능.
- 3단계(AI): 클리어 영상에서 택틱 초안 만들기. Python 작업기를 따로 둔다.
- 이후: 블루 아카이브 플레이어가 한곳에서 쓰는 올인원 서비스.

## 기술 스택

- Frontend: React 19.3.1 + TypeScript 7.0.2 + Vite 8.3.8. 빌드 결과물을 서버 프로그램(JAR)에 담아 API와 같은 주소로 내보낸다.
- 화면 라우터: `react-router` 8.5.1. 데이터 모드(`createBrowserRouter`와 `RouterProvider`)로 쓰고 로더는 쓰지 않는다. 판을 고정한다. 라우트 표는 `web/src/App.tsx` 한 곳에 둔다.
- 끌어 놓기: `@dnd-kit/react` 0.5.3과 `@dnd-kit/helpers` 0.5.3, 센서와 플러그인 설정에 직접 쓰는 `@dnd-kit/dom` 0.5.3. 판을 고정한다. 화면 패키지는 정확한 버전을 적고 `npm ci`로 설치한다.
- 화면 스타일: CSS 파일 하나와 CSS 변수 토큰. 라이트·다크는 `light-dark()`로 적고, Vite의 `build.cssTarget`을 `light-dark()`를 아는 판으로 둔다. CSS 프레임워크는 쓰지 않는다. 값은 디자인 기준 2.6절
- 글꼴: 사이트 전체 경기천년제목 Medium·Bold(게임과 같은 글꼴). 경기도 공식 배포 파일을 고치지 않고(서브셋, 형식 바꾸기 없이) 화면 코드에 두고 서비스 주소에서 내보낸다. 없는 글자만 Pretendard 1.3.9(`pretendard`, SIL OFL 1.1, npm 패키지)로 대신한다. Saira는 넣지 않는다. Google Fonts나 CDN은 쓰지 않는다. 라이선스 글(경기도 표기 포함)은 `web/public/licenses/fonts.txt`. 2026-11-27에 정했고 명세서 9.1절과 디자인 기준 3절에 있다
- Backend: Kotlin 2.4.21 + Spring Boot 4.2.0(Spring MVC), Spring Security(지금은 Google 로그인. Discord 로그인과 패스키는 예정), Spring Data JPA, Flyway. 빌드는 Gradle 9.9.2와 JDK 25를 쓴다. Gradle 자체를 JDK 21 이상으로 띄운다. S3는 AWS SDK for Java v2 2.59.9의 S3 모듈(URLConnection 클라이언트)을 쓰고, 복사 명령에서만 싣는다.
- 통계와 목록 필터: jOOQ. 코드는 마이그레이션 SQL 파일에서 생성한다. 실행 중인 DB가 필요 없다. 인덱스가 걸리는 글자 열은 `varchar`로 쓴다.
- 택틱 문서: PostgreSQL의 JSON 열(jsonb)에 넣는다. 문서 전용의 엄격한 Jackson 매퍼로만 읽고 쓴다.
- 타입 생성: 서버가 springdoc-openapi 3.2.1과 직접 쓴 보정 코드로 OpenAPI 문서를 만든다. openapi-typescript 7.13.0이 거기서 TypeScript 타입을 만든다. 생성 도구만 TypeScript 5.9.3으로 따로 돌린다. 생성물은 Git에 넣고 자동 검사가 최신인지 본다.
- DB: PostgreSQL 18.7. Docker 없이 Windows에 직접 설치해 개발한다.
- 운영: AWS 서울 리전. EC2 한 대(Amazon Linux 2023, arm64)에 앱·PostgreSQL·Caddy, Terraform(`infra/terraform`), GitHub Actions OIDC + SSM Run Command 배포, S3 백업, S3 + CloudFront 에셋(인증서는 us-east-1 ACM). Docker 없음. 절차는 비공개 운영 문서, 이유는 명세서 9.3절
- 에셋(이미지) 저장: 인터페이스 뒤의 일반 에셋 저장소. 운영은 비공개 S3 버킷 + CloudFront(OAC, `assets.mollu-archive.app`), 종류는 키 접두어(`students/icon/` 등). 개발과 테스트는 로컬 폴더 구현을 쓴다(개발은 Git이 무시하는 `storage/assets/`, 테스트는 실행마다 만드는 임시 폴더).
- 테스트: 서버는 JUnit과 설치된 PostgreSQL(실행마다 새 스키마를 만들고 끝나면 지운다). 화면은 Vitest와 Playwright
- 린트와 포맷: 서버는 ktlint, 화면은 Biome
- API 오류 형식: `application/problem+json`
- 편집기(IDE): IntelliJ IDEA

버전과 세부 도구는 착수 실험(명세서 10절 순서 0)에서 정했다(2026-11-24). 이유와 주의점은 명세서 9.1절과 착수 실험 결과(비공개 문서 저장소)에 있다. 버전을 바꾸면 명세서 9.1절과 이 절을 함께 고친다.

## 명령어

저장소 루트에서 `.\mollu <명령>`으로 실행한다(`mollu.cmd`가 `server\gradlew.bat`을 부른다). 자세한 설명은 [README.md](README.md)에 있다.

- 개발 서버: `.\mollu server`(API, 8080)와 `.\mollu web`(Vite, 5173)을 함께 띄운다. 끝나면 둘 다 내린다
- 테스트: `.\mollu test`(서버 테스트와 화면 단위 테스트). 브라우저 테스트는 `.\mollu e2e`
- 린트/포맷: `.\mollu format`(ktlint와 Biome으로 고친다). 검사만 하는 것은 전체 검사에 들어 있다
- 전체 검사: `.\mollu check`. 서버 린트, 서버 테스트, 생성물 두 개가 최신인지, 화면 린트, 화면 타입 검사와 배포 빌드(`vite build`), 단위 테스트를 차례로 돌린다. 작업을 마치기 전에 돌린다
- 생성물 다시 만들기: `.\mollu generate`. 서버의 API 타입을 고쳤을 때 돌리고 `server\openapi\openapi.json`과 `web\src\generated\api.d.ts`를 함께 커밋한다
- 빌드와 실행: `.\mollu build`, `.\mollu run`(http://localhost:8080)
- 기본 데이터 가져오기: `.\mollu import [source]`(개발 DB. `source`는 `file:<폴더>`). 운영은 systemd 유닛 `mollu-import`로 돌린다(비공개 운영 문서)
- 학생 아이콘 복사: `.\mollu student-icons [all|source]`(가져오기 다음에 돌린다. 개발 DB와 로컬 저장소 `storage\assets\`. `all`은 모두 다시 받기, `source`는 `file:<폴더>`). 운영은 systemd 유닛 `mollu-copy-student-icons`로 돌린다(절차는 비공개 운영 문서의 "학생 아이콘 복사")
- 학생 그림(상반신·전신) 받아 두기: `.\mollu student-art <collection|portrait> [all|source]`(가져오기 다음에 종류마다 한 번씩. 개발 DB와 로컬 저장소 `storage\assets\`. `all`과 `source`는 `student-icons`와 같다). 학생 상세 화면에서만 쓰고(파티 편성 카드는 학생 얼굴 아이콘을 쓴다), 화면 꾸밈에는 쓰지 않는다(명세서 11.1절). 운영은 systemd 유닛 `mollu-copy-student-collection`, `mollu-copy-student-portrait`로 돌린다(절차는 비공개 운영 문서의 "학생 그림 복사")
- 배포: main에 합치면 `deploy` 워크플로가 올린다. 백업 복원 확인은 `.\mollu restore-test`

## 브랜치

- `develop`이 기본 브랜치다. 작업 브랜치(`feat/*`, `fix/*`, `docs/*`)는 `develop`에서 따고, PR도 `develop`으로 연다.
- `main`은 운영이다. 합치면 바로 배포되므로, 운영에 올릴 때만 `develop` → `main` PR을 연다. 사용자가 요청할 때만 한다.
- 급한 운영 수정은 `main`에서 `hotfix/*`를 따서 `main`에 합치고 `develop`에도 합친다.
- PR은 일반 merge로 합친다(squash 금지).
- PR을 쌓았으면, 아래 PR을 합치기 전에 위 PR의 대상 브랜치를 먼저 바꾼다. 대상 브랜치가 지워지면 GitHub가 위 PR을 닫는다.
- 자세한 규칙은 명세서 9.3절 "브랜치"
- 인프라를 고치면 `terraform -chdir=infra/terraform/prod fmt`와 `validate`를 돌린다. `apply`는 사용자 확인을 받고 한다

서버 테스트는 `.env`의 `TEST_DB_*`로만 붙는다. 화면 패키지는 `npm ci`로 설치하고, 더할 때는 정확한 버전을 적는다.

## 규칙

- 게임 공식 이미지·텍스트 등 저작권 있는 원본 에셋은 저장소에 커밋하지 않는다. 필요한 경우 출처 URL만 기록한다.
- 게임을 닮았다는 것만으로는 디자인에서 빼지 않는다. 공식으로 오인되지 않게 하고(비공식 표기, 공식 로고를 흉내 내지 않기), 삭제 요청에 바로 따를 수 있게 하고, 제3자 라이선스를 지킨다. 인게임 UI 그림(카드 바탕, 테두리, 별, 배지, 분류 글자 등)은 화면 꾸밈에도 쓴다. 캐릭터 그림과 값을 가리키는 게임 아이콘은 데이터 자리(택틱·목록과 파티 편성 카드의 학생 얼굴 아이콘, 학생 상세의 상반신·전신 그림, 지형·타입 값 앞의 아이콘, 보스를 고르는 목록의 보스 배너 그림)에만 쓴다. 그림이 빠지면 CSS 모양이나 글자로 돌아가게 만들고, 원본 그림은 저장소에 넣지 않는다(명세서 11.1절).
- 글꼴 경기천년제목은 경기도 공식 배포본만 쓴다. 다른 곳에서 구한 파일은 쓰지 않는다.
- 학생·보스·시즌 데이터와 학생 얼굴 아이콘, 지형·타입 아이콘은 SchaleDB 방침(명세서 11.2절)을 따른다.
- 데이터 스키마를 바꿀 때는 마이그레이션을 함께 작성한다.
- 명세서와 다르게 만들게 되면 명세서를 먼저 고친다. 범위를 바꾸는 변경은 사용자에게 확인한다.
- 게임 서버에서 데이터를 직접 수집하지 않는다. 다른 팬 사이트의 데이터는 운영자 허락 없이 자동으로 긁지 않는다(명세서 11.2절).
- 광고와 후원 없이 비상업으로 운영한다. 화면에 비공식 팬 사이트 표기와 저작권 고지를 넣는다.
