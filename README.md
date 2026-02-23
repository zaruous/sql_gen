# MCP SQL Generator Agent (Node.js)

Java 기반 MCP 서버와 연동하여 SQL을 생성하는 AI 에이전트입니다.

## 🛠️ 환경 설정

### 1. 전제 조건
-   **Java MCP 서버**가 실행 중이어야 합니다 (기본값: `http://localhost:7070`).
-   **Ollama**가 설치되어 있어야 하며, `kimi-k2-thinking:cloud` 모델이 필요합니다.
    ```bash
    ollama pull kimi-k2-thinking:cloud
    ```

### 2. 패키지 설치
```bash
npm install
```

### 3. 환경 변수 설정
`.env` 파일을 생성하고 다음 내용을 입력합니다.
```text
OLLAMA_HOST=http://localhost:11434
OLLAMA_MODEL=kimi-k2-thinking:cloud
MCP_SERVER_URL=http://localhost:7070/sse
```

## 🚀 실행
```bash
node sql-generator.mjs
```

## 💡 주요 기능
-   **Semantic Search:** 사용자의 질문에 딱 맞는 테이블이 없어도 AI가 주석과 컬럼 정보를 보고 가장 유사한 테이블을 찾아냅니다.
-   **Smart Saving:** AI가 쿼리 내용에 맞는 파일명을 제안하며, `generated-sql/` 폴더에 날짜와 함께 저장됩니다.
-   **Context Awareness:** 이전 대화 맥락을 기억하여 연속적인 쿼리 수정 요청이 가능합니다.

## 📂 파일 구조
-   `sql-generator.mjs`: 에이전트 메인 로직
-   `generated-sql/`: 생성된 SQL 파일들이 저장되는 위치
-   `.env`: 접속 정보 설정 파일
