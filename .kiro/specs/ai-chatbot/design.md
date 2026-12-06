# Design Document

## Overview

本書は、requirements.md で定義した AI チャットボット（Chatbot_System）の設計を定める。ユーザーがブラウザ上で OpenAI の API と対話し、会話履歴を認証済みユーザー単位で保持できる Web アプリケーションである。画面は 4 ページ（Auth_Page、Settings_Page、Chat_Page、Session_List_Page）で構成する。認証は、メールアドレスとパスワードに、メールで届く Verification_Code による 2 段階認証を加えた方式とする。構成は AWS Amplify Gen 3 を基盤とする。

### Amplify のバージョン選定

Amplify Gen 3（`aws amplifygen3` CLI と `amplify.jsonc`）を採用する。ワークスペースには Amplify プロジェクトがなく、新規アプリでは Gen 3 が AWS の推奨既定であるためである。

代替案は Amplify Gen 2（`amplify/backend.ts`、`npx ampx`、AppSync と DynamoDB、Cognito、Lambda 関数を CDK で定義する方式）である。Gen 2 は Cognito を使うため、必須の多要素認証（MFA）、サインイン失敗のロック、メールコードの設定が揃っており、本版の認証要件には Gen 3 より適合する可能性が高い。一方で、定義するリソースが多く、認証・認可・API を自分で組み立てる範囲が広い。Gen 3 は Postgres、サインイン、Data API、行レベルセキュリティ（RLS）が一式で用意され構成が少ない。代わりに、スタンドアロンの Lambda 関数、Cron、WebSocket が使えず、2 段階認証をユーザーごとの任意設定としてしか提供しない（後述の「認証」の節）。本件は SSE（通常の HTTP 応答）で足り、定期実行も不要なため、Gen 3 を採用する。認証要件との不一致は、承認済みの要件変更で Gen 3 の挙動に合わせて解消した（「決定事項」を参照）。Gen 3 では強制できない部分は「受容する残存リスク」に記録した。

### 設計方針

- 応答生成は OpenAI API に固定する。API キーは Amplify のシークレットとして保持し、サーバー側ルートだけが実行時に読む。ブラウザに渡る値は、公開してよい値だけである。
- 認証は Amplify Gen 3 バックエンドの `/auth`（メールとパスワード、メールアドレス確認、メールで送るコードによる 2 段階認証 `plugins.twoFactor`）に任せ、パスワードと確認コードを自前で保管しない。ブラウザは `/auth` を直接呼ばず、認証のすべての手順をサーバー側ルート（`/api/auth/*`）経由で行う。サインインの失敗回数制限、確認コードの再送間隔、2 段階認証の登録済み判定など、プラットフォームにない部分をサーバー側ルートと Postgres で補う。再送間隔とサインインのロックアウトは、本アプリケーションの画面と `/api/auth/*` ルートを通る経路にだけ適用する（要件の前提）。
- 会話データは Amplify Gen 3 のマネージド PostgreSQL（`public` スキーマ）に保存する。所有者ごとの分離は、すべてのテーブルの RLS で DB 層で強制する（Requirement 4.11、4.12）。さらに、2 段階認証が完了していないユーザーは、RLS により会話データを読み書きできない。
- 応答は SSE 形式のストリーミングで、サーバー側ルートの通常の HTTP 応答として返す。
- ビジネスロジック（検証、文脈組み立て、レート制限、ロックアウト判定、再送間隔の判定、ルートガード、シリアライズなど）は、外部サービスに依存しない純粋関数として `core` パッケージに切り出す。永続化が必要なものは、ストアのインターフェースを介して純粋関数に状態を渡す。
- AWS 上のリソースは、プロジェクトに割り当てられた単一の Region で動く。Lambda@Edge、CloudFormation StackSets、リージョン間機能は使用しない。

### 技術選定とトレードオフ

| 領域               | 採用                                                                                                          | 主な代替案                              | 選定理由とトレードオフ                                                                                                                                                                                                                                                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 言語               | TypeScript（Node.js 22）                                                                                      | Python                                  | フロントエンドとサーバー側ルートで型と `core` ロジックを共有できる。Amplify Gen 3 のクライアント SDK も TypeScript 向けである。                                                                                                                                                                                                                        |
| Amplify            | Amplify Gen 3                                                                                                 | Amplify Gen 2                           | 前節のとおり。Gen 3 は構成が少なく、DB と認証と RLS が一式で揃う。Gen 2 は認証の制御が細かいが、定義と運用の範囲が広がる。                                                                                                                                                                                                                             |
| Web フレームワーク | Next.js（App Router）                                                                                         | Vite + React（SPA）と別のサーバーコード | OpenAI 呼び出しと認証の代行はサーバー側でしか行えない。Gen 3 にはスタンドアロン関数がないため、Vite の SPA ではサーバーコードの置き場がなく、別のホスティングが必要になる。Next.js は Route Handler でサーバーコードを同居でき、ストリーミング応答も扱える。トレードオフとして、Next.js ミドルウェアは約 10 秒で打ち切られるため、重い処理を置かない。 |
| ホスティング       | Amplify Gen 3 Hosting（Web アプリとサーバーコード）                                                           | S3 + CloudFront                         | `aws amplifygen3 deploy` で Web アプリとサーバーコードを一括でデプロイできる。ホスティングの内部構成は Amplify が管理する。                                                                                                                                                                                                                            |
| 認証               | Amplify Gen 3 バックエンドのサインイン（メールとパスワード、`requireEmailVerification`、`plugins.twoFactor`） | 外部 IdP、自前実装、Gen 2（Cognito）    | パスワード保管（Requirement 6.8）、セッション発行、メールコードの生成・有効期限・試行回数制限を Amplify に任せる。失敗回数ロックと再送間隔はプラットフォームにないため、サーバーコードで補う。                                                                                                                                                         |
| 会話保存           | Amplify Gen 3 マネージド PostgreSQL 17（デプロイ時は Aurora PostgreSQL）と Data API                           | 外部の DB                               | `auth.uid()` を使った RLS で所有者分離を DB 層で強制できる。スキーマ変更は `migrations/` の SQL ファイルで管理する。                                                                                                                                                                                                                                   |
| シークレット       | Amplify のシークレット（`var set OPENAI_API_KEY --secret`）                                                   | 環境変数への平文設定                    | 値を `amplify.jsonc` やソースに置かない。実行時にサーバー側ルートだけが読む。`NEXT_PUBLIC_*` には置かない。                                                                                                                                                                                                                                            |
| OpenAI モデル      | 環境変数 `OPENAI_MODEL`。既定値は実装時に決定する                                                             | モデル名の固定                          | モデル名は設定値にして、コード変更なしで差し替えられるようにする。提供状況と価格は変わるため、実装時に OpenAI の公式ドキュメントでモデル名を再確認する。この設計時点では確認を済ませていない。                                                                                                                                                         |
| OpenAI 呼び出し    | Chat Completions API（`stream: true`）                                                                        | Responses API                           | 履歴を自前で保持して毎回渡す本設計と相性が良い。サーバー側で状態を持つ Responses API は、履歴の所有者管理を二重にする。                                                                                                                                                                                                                                |
| ストリーミング     | SSE（通常の HTTP 応答のストリーム）                                                                           | WebSocket                               | Gen 3 は WebSocket を使えない（ハンドシェイクが `400`）。応答本文のサイズ上限（6 MB）はなく、ストリームで返せる。                                                                                                                                                                                                                                      |
| ローカル開発       | `aws amplifygen3 local init --type fullstack`、`local run`                                                    | 本番の環境での直接確認                  | ローカルの Postgres とサインインを再現できる。確認コードとメールアドレス確認のメールは Mailpit に届く。Docker または Finch が必要である。                                                                                                                                                                                                              |
| テスト             | Vitest + fast-check                                                                                           | Jest                                    | Next.js と同じ TypeScript 設定を共有できる。fast-check は TypeScript 向けの成熟したプロパティテストライブラリである。                                                                                                                                                                                                                                  |

### 前提

- 利用者の Region は、AWS Settings の「View all projects > Overview > Additional Info > Region」で確認してもらう。確認できない場合は `~/.aws/config` を参照する。リソースは、その単一の Region に作成する。
- 支出上限が設定されている場合、上限超過でリソースにアクセスできなくなる。操作が突然 Access Denied になったら、AWS Settings の Billing で確認する。
- 要件と Amplify Gen 3 の制約が衝突していた箇所は、承認済みの要件変更で Gen 3 の挙動に合わせた。決定の一覧は「決定事項」、受容するリスクは「受容する残存リスク」、残る確認事項は「未確定事項」にまとめた。
- 開発中の認証メールは、Amplify の共有送信元（1 日あたり最大 100 通、英語の本文のみ）を使ってよい。公開リリース前に、Amazon SES などの独自 SMTP と日本語のメールテンプレートへ切り替える。これは前提であり、受け入れ基準ではない。

## Architecture

```mermaid
flowchart LR
    U[ブラウザ<br/>Chat_UI 4 ページ] -->|HTTPS| HOST[Amplify Gen 3 Hosting<br/>Next.js ページとサーバー側ルート]
    HOST --> API[サーバー側ルート<br/>Chat_API と /api/auth/*]
    API -->|Origin 付きで代行<br/>サインイン、2 段階認証、サインアップ、<br/>パスワード変更、サインアウト| AUTH[Amplify Gen 3 バックエンド /auth<br/>Auth_Service]
    AUTH -->|確認メール、確認コード| MAIL[(メール)]
    API -->|ユーザーの JWT で Data API| DB[(Amplify Gen 3 Postgres<br/>Conversation_Store、RLS)]
    API -->|service_role で Data API| SRV[(サーバー専用テーブル<br/>rate_limits, login_attempts,<br/>second_step_sends, user_security 書き込み)]
    API -->|Amplify シークレット| KEY[OPENAI_API_KEY, TICKET_SEAL_KEY]
    API -->|HTTPS ストリーム| OAI[OpenAI API<br/>LLM_Service]
    HOST --> LOG[アクセスログ]
```

ブラウザは Amplify の `/auth` と Data API を直接呼ばない。認証のすべての手順（サインアップ、サインイン、確認コードの入力と再送、サインアウト、パスワード変更）は、サーバー側ルートが `/auth` を呼んで代行し、セッション Cookie をブラウザに設定する。サーバー側ルートは、リクエストのセッション Cookie から `createServerAuth` でユーザーを読み、ユーザーの JWT で Data API を呼ぶ。レート制限、ログインの失敗記録、確認コードの再送記録のような、ユーザーに直接触らせないテーブルは、サーバー側だけが `service_role`（`createServerAdmin`）で書く。

セッションは Cookie で保持され、`GET /auth/token` で 15 分有効な JWT に交換する。JWT が期限切れ（`401`）のときは、セッション Cookie で再度 `GET /auth/token` を呼び、1 回だけ再試行する。

### サインインの流れ（2 段階）

```mermaid
sequenceDiagram
    participant UI as Auth_Page
    participant API as /api/auth/*
    participant AU as Amplify /auth
    participant DB as Postgres
    UI->>API: POST /api/auth/sign-in (email, password)
    API->>DB: login_attempts を確認（ロック中なら拒否）
    API->>AU: POST /auth/sign-in/email
    alt 登録済み（2 段階認証あり）
        AU-->>API: twoFactorRedirect（セッションなし、2 段階認証の Cookie）
        API->>DB: login_attempts に成功を記録
        API->>AU: POST /auth/two-factor/send-otp
        API-->>UI: 確認コードを送信した（ticket Cookie に 2 段階認証の Cookie を封入）
    else 未登録（初回）
        AU-->>API: セッション発行（まだブラウザへ渡さない）
        API->>AU: POST /auth/two-factor/send-otp（このセッションで）
        API-->>UI: 確認コードを送信した（ticket Cookie にセッションを暗号化して封入）
    end
    UI->>API: POST /api/auth/second-step/verify (code)
    API->>AU: POST /auth/two-factor/verify-otp
    AU-->>API: 成功（セッション Cookie）
    API->>DB: user_security.second_step_enrolled を true に（service_role）
    API-->>UI: セッション Cookie を設定し、Chat_Page へ
```

### リクエストの流れ（メッセージ送信）

```mermaid
sequenceDiagram
    participant UI as Chat_Page
    participant API as Chat_API（サーバー側ルート）
    participant DB as Conversation_Store
    participant AI as LLM_Service
    UI->>API: POST /api/conversations/{id}/messages (セッション Cookie)
    API->>API: createServerAuth でユーザー確認、本文検証
    API->>DB: レート制限の確認と更新（service_role）
    API->>DB: 会話と履歴を取得（ユーザーの JWT、RLS。2 段階認証の完了も RLS で確認）
    API->>API: buildContext(System_Prompt, 履歴, 上限)
    API->>AI: chat.completions (stream)
    loop 断片ごと
        AI-->>API: delta
        API-->>UI: SSE event: delta
    end
    API->>DB: user と assistant の Message を 1 回の INSERT で保存
    API-->>UI: SSE event: done
```

### Region と制約への対応

- Amplify Gen 3 のプロジェクトは単一の Region で動く。他の Region へのリソース作成、クロスリージョンのレプリケーション、Lambda@Edge、StackSets は使用しない。
- CloudFront や WAF を自前で構成しない。ホスティングの前段は Amplify が管理する。
- Gen 3 のバックエンドには、Cron、スタンドアロン関数、WebSocket、マネージドなリアルタイム購読がない。本設計はこれらを使わず、定期実行する処理を持たない。期限切れデータの掃除が必要になった場合は、リクエスト時に古い行を削除する方式にする（例: レート制限の更新時に自分の古いタイムスタンプを捨てる）。
- アプリ側のレート制限（Postgres）で Requirement 6.7 を満たす。

### プラットフォームの制限と設計への影響

| 制限                                         | 影響                                                                                                                                                                                                         |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| サーバー側関数のタイムアウトは 60 秒         | Requirement 5.1 の 30 秒（最初の断片までの待機）は収まる。ストリーム全体も 60 秒以内に終える必要があるため、1 回の応答の生成に 55 秒の締め切りを設ける（Requirement 2.6、後述）。                                                     |
| コールドスタート                             | 静かな時間帯のあとの最初のリクエストは遅くなる。インスタンスを温かく保つ設定はない。Requirement 2.3（3 秒以内の最初の断片）の目標は、要件どおり起動済み（ウォーム）のインスタンスにだけ適用し、コールドスタートを伴う送信は対象外とする。                        |
| リクエスト本文は 6 MB まで                   | 本文は 4,000 文字までなので収まる。                                                                                                                                                                          |
| 応答本文に 6 MB の上限はない                 | SSE のストリームで返せる。                                                                                                                                                                                   |
| WebSocket、Cron、スタンドアロン関数がない    | 上記のとおり使わない。                                                                                                                                                                                       |
| Next.js ミドルウェアは約 10 秒で打ち切られる | ミドルウェアはセッション Cookie の有無によるルートガードとセキュリティヘッダーのような軽い処理に限る。OpenAI 呼び出しは Route Handler で行う。                                                               |
| 共有の送信元から送る認証メールは 1 日 100 通 | 共有の no-reply 送信元は、AWS アカウントと Region ごとに 1 日 100 通までである。サインインのたびに確認コードを送るため、約 100 回のサインインで尽きる。開発中は共有送信元を許容し、公開リリース前に Amazon SES などの独自 SMTP と日本語テンプレートへ切り替える（決定事項）。 |

## Components and Interfaces

### パッケージ構成

```
amplify.jsonc    Amplify Gen 3 の設定（backend.auth、セッション設定、2 段階認証など）
migrations/      Postgres のスキーマ変更（SQL ファイル、追記のみ）
packages/
  core/          純粋関数（検証、文脈組み立て、レート制限、ロックアウト、再送間隔、ルートガード、チケット封入、シリアライズ、整形）
app/             Next.js（ページと Route Handler）
  (public)/login/            Auth_Page
  (app)/chat/                Chat_Page
  (app)/conversations/       Session_List_Page
  (app)/settings/            Settings_Page
  api/                       Chat_API と認証代行のサーバー側ルート
lib/             Postgres、OpenAI、Amplify /auth のアダプタ
.secrets/        ローカル用のシークレット（git に含めない）
```

### core（純粋ロジック）

```ts
type Role = "user" | "assistant";
interface Message {
  id: string;
  role: Role;
  content: string;
  createdAt: string; /* ISO 8601 */
}
interface Conversation {
  id: string;
  ownerId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: Message[];
}

// Requirement 1.4, 1.5
type MessageValidation =
  | { ok: true }
  | { ok: false; reason: "empty" }
  | { ok: false; reason: "too_long"; length: number; max: 4000 };
function validateMessage(body: string): MessageValidation;

// Requirement 3.1, 3.2, 3.3
function buildContext(
  systemPrompt: string,
  history: Message[],
  maxInputTokens: number,
  countTokens: (text: string) => number,
): { role: "system" | Role; content: string }[];

// Requirement 3.4
function newConversationId(
  existing: ReadonlySet<string>,
  random: () => string,
): string;

// Requirement 4.2, 4.3
function sortConversationsForList(c: Conversation[]): Conversation[];
function sortMessagesForDisplay(m: Message[]): Message[];

// Requirement 4.7-4.10
function serializeConversation(c: Conversation): string;
type ParseResult =
  | { ok: true; value: Conversation }
  | { ok: false; error: { path: string; message: string } };
function parseConversation(json: string): ParseResult;

// Requirement 2.2, 2.5, 5.5
function accumulateChunks(chunks: readonly string[]): string;

// Requirement 6.7（スライディングウィンドウ。状態は呼び出し側がストアから読み書きする）
interface RateLimitState {
  timestamps: number[]; /* 受理済みのリクエスト時刻(ms) */
}
function checkRate(
  state: RateLimitState,
  nowMs: number,
  limit?: 20,
  windowMs?: 60000,
): { allowed: boolean; next: RateLimitState };

// Requirement 8.23（パスワード手順のみを数える。本アプリケーションの認証経路でのみ強制する。状態は呼び出し側がストアから読み書きする）
interface LoginAttemptState {
  failures: number[];
  lockedUntil?: number;
}
function recordLoginAttempt(
  state: LoginAttemptState,
  nowMs: number,
  success: boolean,
): { state: LoginAttemptState; rejected: boolean };

// Requirement 8.1, 8.6（サインアップ）
function validateSignUp(
  email: string,
  password: string,
):
  | { ok: true }
  | { ok: false; reasons: ("invalid_email" | "password_too_short")[] };

// Requirement 10.3, 10.5（パスワード変更の入力検証。現在のパスワードの正否は Auth_Service が判定する）
function validatePasswordChange(input: {
  current: string;
  next: string;
}):
  | { ok: true }
  | { ok: false; reasons: ("current_required" | "password_too_short")[] };

// Requirement 8.15, 8.16（確認コードの再送間隔。本アプリケーションの認証経路でのみ強制する。状態は呼び出し側がストアから読み書きする）
function evaluateResend(
  lastSentAtMs: number | undefined,
  nowMs: number,
  cooldownMs?: 60000,
): { allowed: true } | { allowed: false; remainingSeconds: number };

// Requirement 8.7, 8.8（2 段階認証の途中状態を、ブラウザに渡す改ざん不能な Cookie にする）
interface TicketPayload {
  emailHash: string;
  kind: "second_step" | "enrollment";
  /* kind が enrollment のときだけ。password 手順で発行されたセッション Cookie の名前と値 */
  pendingSession?: { name: string; value: string };
  /* kind が second_step のときだけ。Auth_Service が返した 2 段階認証の Cookie 一式 */
  twoFactorCookies?: { name: string; value: string }[];
}
function sealTicket(
  payload: TicketPayload,
  key: Uint8Array,
  nowMs: number,
  ttlMs: number,
  randomIv: () => Uint8Array,
): string;
function openTicket(
  token: string,
  key: Uint8Array,
  nowMs: number,
):
  | { ok: true; payload: TicketPayload }
  | { ok: false; reason: "invalid" | "expired" };

// Requirement 8.17（認証画面のエラー表示。資格情報の失敗はすべて同一の文言）
function mapAuthError(code: string): { message: string };

// Requirement 8.11, 8.12, 8.14（確認コード入力のエラー表示）
function mapSecondStepError(code: string): {
  message: string;
  restartSignIn: boolean;
  canResend: boolean;
};

// Requirement 8.2, 8.3, 8.12, 8.14, 8.15（表示と判定に使う定数。有効期間と誤入力の上限そのものは Auth_Service が強制する）
const VERIFICATION_CODE_TTL_SECONDS = 180; // プラットフォーム固定の 3 分
const VERIFICATION_LINK_TTL_SECONDS = 600;
const SECOND_STEP_MAX_WRONG_CODES = 5;
const RESEND_COOLDOWN_MS = 60000;

// Requirement 8.5, 8.18（メールアドレスが登録済みかを明かさない応答。registered は応答に影響しない）
type PublicNoticeKind =
  | "sign_up" /* 「確認メールを送信した」旨のみ */
  | "verification_email_resend"
  | "second_step_resend";
function publicNotice(
  kind: PublicNoticeKind,
  registered: boolean,
): { status: 200; message: string };

// Requirement 8.22, 9.5, 9.6（ルートガード）
type AuthState = "anonymous" | "authenticated";
type RouteDecision =
  | { kind: "render" }
  | { kind: "redirect"; to: "/login" | "/chat" };
function decideRoute(pathname: string, auth: AuthState): RouteDecision;

// Requirement 5.6
function formatErrorLog(input: {
  occurredAt: string;
  errorType: string;
  requestId: string;
  context?: Record<string, unknown>;
}): string;

// Requirement 7.2, 7.3, 7.4
function decideEnterKey(e: {
  key: string;
  shiftKey: boolean;
  isComposing: boolean;
}): "send" | "newline" | "none";
```

`buildContext` は先頭に System_Prompt を置き、履歴の新しい側から入力上限に収まる範囲を取る。`countTokens` は注入式とし、本番では `js-tiktoken` を使う。テストでは文字数を使う。

`decideRoute` は、`/login` を唯一の公開ルートとする。`anonymous` かつ `/login` 以外は `/login` へのリダイレクトを返し、`authenticated` かつ `/login` は `/chat` へのリダイレクトを返す。それ以外は `render` を返す。`/` は `/chat` へのリダイレクト（`authenticated`）または `/login` へのリダイレクト（`anonymous`）になる。

`sealTicket` と `openTicket` は、`node:crypto` の AES-256-GCM を使う。鍵はサーバーのシークレット `TICKET_SEAL_KEY` で、IV は注入式にして、テストで固定できるようにする。封入するトークンには発行時刻と有効期限を含め、改ざんまたは期限切れは `openTicket` が拒否する。

`formatErrorLog` は引数の `context` からは、キーが `content`、`password`、`token`、`authorization`、`cookie`、`apikey`、`code`、`otp`、`verificationcode`、`verificationlink`、`twofactor`、`ticket`、`session` に一致する値（大文字小文字を区別しない）を取り除き、残りだけを出力する。Message 本文、パスワード、Verification_Code、Verification_Link のトークン、2 段階認証の状態を保持する Cookie、Session_Token は、そもそも呼び出し側が渡さないことを原則とし、この関数を二重の防御とする。

### Chat_API と認証代行（サーバー側ルート）

| メソッドとパス                          | 説明                                                         | 対応要件                |
| --------------------------------------- | ------------------------------------------------------------ | ----------------------- |
| `GET /api/conversations`                | 認証ユーザーの会話一覧（更新日時の降順）                     | 4.2                     |
| `POST /api/conversations`               | 空の会話を作成                                               | 3.4                     |
| `GET /api/conversations/{id}`           | 会話の全 Message を返す                                      | 4.3                     |
| `DELETE /api/conversations/{id}`        | 会話を削除                                                   | 4.5                     |
| `POST /api/conversations/{id}/messages` | Message を送信し、SSE で応答を返す                           | 1.1, 2.1, 2.6, 3.1, 4.1, 4.4 |
| `POST /api/auth/sign-up`                | サインアップ。メールアドレス確認のリンクを送る               | 8.1, 8.5, 8.6 |
| `POST /api/auth/verification-email`     | メールアドレス確認メールの再送。登録の有無によらず同一の応答 | 8.3, 8.4, 8.5 |
| `POST /api/auth/sign-in`                | 失敗回数を確認し、パスワード手順を代行し、確認コードを送る   | 8.4, 8.7, 8.8, 8.17, 8.23 |
| `POST /api/auth/second-step/verify`     | 確認コードを検証し、成功したらセッション Cookie を設定する   | 8.9, 8.11, 8.12, 8.13, 8.14 |
| `POST /api/auth/second-step/resend`     | 確認コードを再送する（再送間隔を確認）                       | 8.15, 8.16, 8.18 |
| `POST /api/auth/sign-out`               | セッションを無効にし、Cookie を消す                          | 8.19, 10.2 |
| `POST /api/auth/password`               | 現在のパスワードと新しいパスワードでパスワードを変更する     | 10.3, 10.4, 10.5        |

保護されたパス（`/api/conversations` 系、`/api/auth/sign-out`、`/api/auth/password`）の先頭で、次の処理を共通処理として実行する。

1. `createServerAuth` でセッション Cookie からユーザーを読む。ユーザーが取れない場合は `401` を返す（Requirement 8.21）。JWT の期限切れは `GET /auth/token` で再取得し、1 回だけ再試行する。
2. 以降の Data API 呼び出しは、ユーザーの JWT で行う。会話の所有者の確認は、アプリのコードの `if` ではなく RLS が行う。他人の会話、存在しない会話は、どちらも行が返らないため、同じ `404` を返し、会話内容を含めない（Requirement 4.11）。2 段階認証が完了していないユーザー（`user_security.second_step_enrolled` が偽、または行がない）は、RLS により行が返らない。Chat_API は、この状態を `401`（`second_step_required`）として返し、Chat_UI は Auth_Page を表示する。
3. 送信パスでは、`rate_limits` テーブルの状態を `service_role` で読み、`checkRate` を実行して条件付きで更新する。超過時は `429` とレート制限エラーを返す（Requirement 6.7）。

SSE のイベントは次の 3 種とする。

```
event: delta   data: {"text":"..."}
event: done    data: {"messageId":"...","saved":true}
event: error   data: {"code":"timeout|rate_limited|upstream_error|refused|save_failed|deadline","retryable":true}
```

エラーコードと UI 表示の対応は次のとおりとする。

| code             | 発生条件                                                                   | Chat_UI の表示                     | 要件     |
| ---------------- | -------------------------------------------------------------------------- | ---------------------------------- | -------- |
| `timeout`        | OpenAI が 30 秒以内に最初の断片を返さない                                  | 応答の取得に失敗。再送信ボタン     | 5.1, 5.2 |
| `upstream_error` | OpenAI がエラーを返した                                                    | 応答の取得に失敗。再送信ボタン     | 5.2      |
| `rate_limited`   | OpenAI または本システムのレート制限                                        | 時間をおいて再試行する案内         | 5.4, 6.7 |
| `refused`        | 安全性ポリシーによる拒否（`finish_reason: content_filter` または拒否応答） | 応答を生成できなかった旨           | 6.6      |
| `save_failed`    | Postgres への保存失敗                                                      | 保存に失敗した旨。会話表示は維持   | 4.6      |
| `deadline`       | ストリーム全体が 55 秒の締め切りに達した                                   | 応答が制限時間により途中で打ち切られた旨。受信済みは保持 | 2.6 |

30 秒のタイムアウトは、OpenAI への呼び出しに `AbortController` を使い、最初の断片が届くまでの待機に適用する。関数のタイムアウトは 60 秒（変更不可）で、これを超えるとクライアントは `502` を受け取り、`error` イベントも送れない。そのため、1 回の応答の生成に、開始から 55 秒の締め切りを設ける（Requirement 2.6。30 秒は最初の断片を待つ時間であり、別の制限である）。締め切りに達したら OpenAI への呼び出しを中止し、受信済みの内容を assistant の Message として保存したうえで `error: deadline` を送る。あわせて OpenAI への `max_tokens`（`max_completion_tokens`）を、55 秒に収まる値に設定して、通常は締め切りに達しないようにする。

### アダプタ（`lib/`）

- `ConversationRepository`（インターフェース）: `list(ownerId)`、`get(ownerId, id)`、`put(conversation)`、`delete(ownerId, id)`。Postgres（Data API）実装とテスト用のインメモリ実装を用意する。`get` と `delete` は `ownerId` を必須引数にして、所有者を取り違えられない形にする。Postgres 実装は、ユーザーの JWT で呼ぶため、所有者の確認は最終的に RLS が強制する。
- `LlmClient`（インターフェース）: `streamCompletion(messages, signal): AsyncIterable<string>`。OpenAI 実装とテスト用のフェイクを用意する。
- `AuthBackendClient`（インターフェース）: Amplify `/auth` の呼び出しを包む。`signUp`、`signInEmail`、`sendOtp`、`verifyOtp`、`resendVerificationEmail`、`signOut`、`changePassword`、`getToken`。各呼び出しに公開可能キー（`apikey`）と、バックエンド自身のオリジンの `Origin` を付ける。応答の `Set-Cookie` を、名前のまま取り出して返す（Cookie 名は固定で書かない）。テスト用のフェイクを用意する。
- `RateLimitRepository`: `rate_limits` テーブルに `RateLimitState` を保存する。バージョン列を使った条件付き更新で競合を防ぐ。
- `LoginAttemptRepository`: `login_attempts` テーブルに `LoginAttemptState` を保存する。
- `SecondStepSendRepository`: `second_step_sends` テーブルに、確認コードの最終送信時刻を保存する。
- `UserSecurityRepository`: `user_security` テーブルの `second_step_enrolled` を `service_role` で書く。

### 認証（Auth_Service）

#### 要件の数値とプラットフォームの対応

Amplify Gen 3 のドキュメント（Two-step verification、Email and password、User sessions）で確認した結果を、要件の数値ごとにまとめる。

| 要件の数値と挙動                                                    | プラットフォーム                                                                                                                   | 判定                       | 設計での扱い                                                                                                                      |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 確認コードの有効期間 3 分（8.12）                                   | メールコードは 3 分で失効する。設定項目は `enabled` と `otp.enabled` だけで、変更できない                                          | 一致（要件を合わせた）     | UI は 3 分で失効する前提の文言にする。コードは `VERIFICATION_CODE_TTL_SECONDS = 180` を表示にだけ使い、失効の判定は Auth_Service |
| 誤入力 5 回で無効（8.14）                                           | コードごとに 5 回まで。超えると、そのコードを拒否する。新しいコードは `sendOtp` で取得できる                                      | 標準で満たす               | 拒否後、UI はサインインの最初に戻す。再送の導線を出さない                                                                         |
| 使い捨て（8.13）                                                    | 使用済みのコードは `OTP_HAS_EXPIRED`                                                                                               | 標準で満たす               | ―                                                                                                                                 |
| 再送間隔 60 秒（8.15, 8.16）                                        | 再送間隔は文書に記載がない。メールは 1 受信者あたり 1 分に 5 件まで。直前のコードを無効にするかも記載がない                        | 標準では満たさない         | アプリの経路でだけ強制する（`evaluateResend` と `second_step_sends`）。直接呼び出しは対象外（受容する残存リスク）。無効化は未確定事項 2 |
| サインイン失敗 5 回 / 10 分で 15 分拒否（8.23）                     | パスワードサインインにアカウント単位の失敗ロックはない。2 段階認証コードの失敗は 10 回でユーザーを最大 15 分ロックする（別の仕組み） | 標準では満たさない         | アプリの経路でだけ強制する（`recordLoginAttempt` と `login_attempts`）。直接呼び出しは対象外（受容する残存リスク）                 |
| セッションは発行から 24 時間（8.20）                                | `session.expiresIn`（秒）で設定でき、使うと `updateAge` ごとに延長される                                                           | 設定で満たす（要確認）     | `expiresIn: 86400`、`updateAge: 31536000`。動作は `local run` で確認し確定する（未確定事項 1）                                    |
| 2 段階認証は初回サインインで登録し、未完了の Session は拒否（8.7, 8.8, 8.10） | 2 段階認証はユーザーごとの任意設定である。有効にしたユーザーのパスワードサインインは、セッションなしで `twoFactorRedirect` を返す | 要件を合わせた             | 初回はサーバー側ルートが、セッションをブラウザに渡さず、コード検証の成功で登録を完了する。未完了の Session は RLS と Chat_API が拒否する |
| サインアップ時のメールアドレス確認はリンク、600 秒（8.1, 8.2, 8.3）| `requireEmailVerification` による確認はリンク方式（`emailVerification.expiresIn` で 300〜86400 秒）                               | 一致（要件を合わせた）     | `expiresIn: 600`。確認コードはサインアップに使わない                                                                              |
| サインアップは登録の有無によらず「確認メール送信」のみ表示（8.5）   | `requireEmailVerification: true` では、登録済みアドレスのサインアップが新規と同一の `200` になる                                   | 一致（要件を合わせた）     | `publicNotice` で固定の文言にする                                                                                                 |
| 未登録アドレスの再送が登録済みと同一の応答（8.18）                  | 確認メール再送は常に同一の応答を返す。確認コードの再送は ticket に紐づき、メールアドレスを入力に取らない                           | 設計で満たす               | `publicNotice`                                                                                                                    |

#### amplify.jsonc の設定

`backend.auth` を書くと既定の設定が置き換わるため、`emailAndPassword` を必ず含める。`magicLink` と `emailOtp` のプラグインは有効にしない（メールコードのサインインで 2 段階認証を迂回できなくするため）。

```jsonc
// amplify.jsonc（抜粋）
{
  "name": "ai-chatbot",
  "backend": {
    "auth": {
      "appName": "AI Chatbot",
      "emailAndPassword": {
        "enabled": true,
        "minPasswordLength": 8,
        "requireEmailVerification": true,
      },
      "emailVerification": {
        "expiresIn": 600, // メールアドレス確認リンクの有効期間（600 秒）
      },
      "session": {
        "expiresIn": 86400, // 24 時間（Requirement 8.20）
        "updateAge": 31536000, // 使っても延長しない
      },
      "plugins": {
        "twoFactor": {
          "enabled": true,
          "otp": { "enabled": true }, // メールで送るコードを第 2 段階にする
        },
      },
      // trustedOrigins: Amplify がホストしないオリジン（自分で起動した開発サーバーなど）だけを列挙する。"*" は使わない
    },
  },
}
```

#### サインアップとメールアドレス確認（Requirement 8.1-8.6）

- `POST /api/auth/sign-up` は、`validateSignUp`（メールアドレス形式と 8 文字以上のパスワード）で検査し、`POST {backend}/auth/sign-up/email` を呼ぶ。`name` はメールアドレスのローカル部から補い、`callbackURL` にはアプリの `/login?verified=1` を渡す（アプリの Amplify ドメインは信頼済みである。自分で起動した開発サーバーは `trustedOrigins` に追加する）。`requireEmailVerification` により、アカウントは未確認で作られ、セッションは発行されず、確認メールが送られる。応答は、メールアドレスが登録済みかどうかにかかわらず同一にし、確認メールを送信した旨のみを表示する（Requirement 8.5、`publicNotice`）。`requireEmailVerification: true` では登録済みアドレスのサインアップもプラットフォームが新規と同一の `200` で返すため、アプリが差を作らない限り登録の有無を区別できない。「このメールアドレスは使用できません」のような表示は行わない。
- ユーザーが確認メールのリンクを開くと、アドレスが確認済みになり、アプリの `/login?verified=1` に遷移する。Auth_Page は、確認が完了した旨を表示してサインインを促す（Requirement 8.2）。リンクを開いてもサインインはされない。リンクの有効期間は 600 秒で、期限を過ぎたリンクは無効になり、Auth_Page は有効期限が切れた旨と確認メールの再送の操作を表示する（Requirement 8.3）。期限切れのときの遷移先とパラメータは `local run` で確認する（未確定事項 6）。
- 未確認のアドレスで正しいパスワードを使ってサインインすると、プラットフォームは `EMAIL_NOT_VERIFIED`（`403`）を返し、確認メールを再送する。サーバー側ルートはセッションを発行せず、Auth_Page は確認が必要な旨を表示する（Requirement 8.4）。確認メールの再送は `POST /api/auth/verification-email` で行い、プラットフォームが約 1 分に 1 通までに抑える。このルートは、登録の有無にかかわらず同一の応答を返す。
- `minPasswordLength` と `validateSignUp` の両方で 8 文字にする（Requirement 8.6）。プラットフォームの `PASSWORD_TOO_SHORT` も、同じ文言に写す。

#### サインインと 2 段階認証（Requirement 8.4, 8.7-8.18, 8.23）

2 段階認証は、初回サインイン時に利用者が確認コードによる登録を完了する方式である（Requirement 8.7）。プラットフォームの設定で全ユーザーに必須にしているわけではなく、2 段階認証を完了していない Session による Conversation の読み書きを、RLS と Chat_API の両方で拒否する（Requirement 8.10）。確認コードは、サインイン時の 2 段階認証にだけ使い、サインアップ時のメールアドレス確認には使わない。再送間隔とロックアウトの強制は、本アプリケーションの画面と `/api/auth/*` ルートを通る経路に限る。

Chat_UI は必ず `POST /api/auth/sign-in` を通す。ルートは次の順に処理する。

1. メールアドレスのハッシュで `login_attempts` を読み、`recordLoginAttempt` でロック中かを判定する。ロック中は Amplify に問い合わせずに拒否し、ロックされた旨だけを表示する（Requirement 8.23）。
2. `POST {backend}/auth/sign-in/email` を、`apikey` に公開可能キー、`origin` にバックエンド自身のオリジンを付けて呼ぶ。パスワードの失敗（`INVALID_EMAIL_OR_PASSWORD`）は `recordLoginAttempt` に失敗として渡し、`mapAuthError` で、誤りがメールアドレスかパスワードかを示さない同一の文言にする（Requirement 8.17）。パスワードの手順が通った場合は成功として記録し、失敗の連続を解消する。確認コードの誤入力は、この失敗回数に含めない（プラットフォームが別に 10 回でロックする）。
3. 応答が `twoFactorRedirect: true`（2 段階認証が登録済みのユーザー）の場合は、応答の `Set-Cookie` のうち、2 段階認証の途中を示す Cookie 一式を `ticket`（`kind: "second_step"`）に封入する。Cookie の名前と値は応答から取り、固定で書かない。続けて、その Cookie を付けて `POST /auth/two-factor/send-otp` を呼び、確認コードを送る。`trustDevice` は渡さない（常にコードを要求するため。Requirement 8.8）。
4. 応答がセッションを返した場合（2 段階認証が未登録の初回）は、そのセッション Cookie（`session_token` のうち値のあるもの）を、ブラウザに設定せず、`ticket`（`kind: "enrollment"`）に暗号化して封入する。続けて、そのセッションで `POST /auth/two-factor/send-otp` を呼ぶ。これは、メールコードによる 2 段階認証を登録する手順である（Requirement 8.7）。
5. どちらの場合も、`ticket` を HttpOnly、`Secure`、`SameSite=Lax`、`Path=/api/auth`、有効期間 10 分の Cookie としてブラウザに設定し、確認コードの送信時刻を `second_step_sends` に記録する。応答は、2 段階認証が登録済みかどうかを区別しない同一の内容にする（`{ "step": "code", "resendAvailableAt": ... }`）。

`POST /api/auth/second-step/verify` は、`ticket` を `openTicket` で開く（改ざんまたは期限切れは「最初からやり直す」旨を返す）。`kind` に応じて次のように、`POST /auth/two-factor/verify-otp`（`{ code }`）を呼ぶ。

- `second_step`: 封入した 2 段階認証の Cookie を付けて呼ぶ。成功すると、応答がセッション Cookie を返す。
- `enrollment`: 封入したセッション Cookie を付けて呼ぶ。成功すると、そのユーザーのメールコードによる 2 段階認証が有効になる。

成功したら、`session_token` Cookie（値のあるもの）をデコードして HttpOnly、`Path=/`、`SameSite=Lax`、デプロイ時は `Secure` で設定し、`ticket` を消す。あわせて `user_security.second_step_enrolled` を `service_role` で真にする（すでに真でも冪等に更新する）。受理した確認コードは Auth_Service が無効にし、再度の入力を受理しない（Requirement 8.13）。失敗した場合は `mapSecondStepError` で表示を決める。

| プラットフォームのコード             | 状況                        | 表示（要件）                                                      |
| ------------------------------------ | --------------------------- | ----------------------------------------------------------------- |
| `INVALID_CODE`                       | コードが誤り                | 確認コードが正しくない旨（8.11）                                   |
| `OTP_HAS_EXPIRED`                    | 期限切れ、使用済み          | 有効期限が切れた旨と再送の操作（8.12）                             |
| `TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE` | 5 回誤入力した後の 6 回目   | サインインの最初からやり直す旨。UI はサインイン画面に戻す（8.14） |
| `ACCOUNT_TEMPORARILY_LOCKED`         | 10 回誤入力（ユーザー単位） | しばらく待つ旨。`retryAfter` があれば表示する                     |
| `INVALID_TWO_FACTOR_COOKIE`          | 途中状態が失効              | サインインの最初からやり直す旨                                    |

`POST /api/auth/second-step/resend` は、`ticket` を開き、`second_step_sends` の最終送信時刻と現在時刻を `evaluateResend` に渡す。許可されない場合は、送信せず残り秒数を返し、Chat_UI は残り秒数を表示する（Requirement 8.16）。許可された場合の再送は 8.15 に対応する。再送間隔は、本アプリケーションの認証経路だけで強制する。許可された場合は、`kind` に応じた Cookie（2 段階認証の Cookie、または封入したセッション）を付けて `POST /auth/two-factor/send-otp` を呼び、送信時刻を更新する。新しいコードの送信で直前のコードが無効になること（Requirement 8.15）は、`local run` で確認する（未確定事項 2）。

#### サインアウト、パスワード変更、セッション（Requirement 8.19-8.22, 10.2-10.6）

- **サインアウト**: `POST /api/auth/sign-out` は、セッション Cookie を付けて `POST {backend}/auth/sign-out`（信頼できる `Origin` 付き）を呼び、アプリのセッション Cookie を消す。Chat_UI は保持しているすべての状態を破棄して Auth_Page を表示する（Requirement 4.12、8.19、10.2）。
- **パスワード変更**: `POST /api/auth/password` は、`validatePasswordChange` で検査し、セッション Cookie を付けて `POST {backend}/auth/change-password`（`currentPassword`、`newPassword`）を呼ぶ。現在のパスワードの誤りは、パスワードを変更せず、その旨を返す（Requirement 10.4）。成功したら、変更が完了した旨を返す（Requirement 10.3）。他の Session の無効化と確認コードは要求しない（`revokeOtherSessions` は渡さない）。エラーコードの正確な名前は `local run` で確認する。
- **セッション**: `createServerAuth(...).getUser()` でユーザーが取れなければ、サインイン画面を表示する（Requirement 8.21, 8.22）。24 時間（Requirement 8.20）は、前述の設定で満たす。ローカル検証で確認してから確定する（未確定事項 1）。
- **プラットフォームのサインイン制限**: `/auth` の各エンドポイントには、クライアントのアドレスごと、60 秒ごとの上限（サインインは 600 回、メールを送るものは 100 回）があり、`429` を返す。サーバー側ルートからの呼び出しはすべて関数のアドレスから出るため、全ユーザーで 1 つのカウントを共有する。`429`（`over_request_rate_limit`）のときは、`retryAfter` を表示し、ループで再試行しない。

#### 2 段階認証を経ずにセッションに到達できないか（直接呼び出しの分析）

公開可能キーは公開鍵であり、攻撃者は、サーバー側ルートを迂回して `/auth/sign-in/email` などを直接呼べる。次のとおり、プラットフォームだけでは強制しきれない部分がある。

| 経路                                                                                               | 結果                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 登録済みユーザーのパスワードで `/auth/sign-in/email` を直接呼ぶ                                    | プラットフォームが `twoFactorRedirect` を返し、セッションを発行しない。コードの検証が済むまで、セッションに到達できない。                                                                                                        |
| 登録済みユーザーの確認コードを推測する                                                             | コードごとに 5 回、ユーザーごとに 10 回で、プラットフォームが拒否する。                                                                                                                                                          |
| 2 段階認証が未登録のユーザー（初回サインイン前、または登録を完了しなかった）のパスワードで直接呼ぶ | プラットフォームは、そのユーザーにセッションを発行する。2 段階認証を完了していないセッションが存在する。ただし `user_security.second_step_enrolled` が偽のため、RLS が会話データへのアクセスを拒否し、Chat_API が `401` を返す。 |
| メールコードや無パスワードのリンクによるサインイン                                                 | `magicLink` と `emailOtp` のプラグインを有効にしないため、これらの経路は存在しない。                                                                                                                                             |
| 登録済みユーザーが、自分で `twoFactor.disable` を呼ぶ                                              | 呼ぶにはセッション、すなわち 2 段階認証の完了が必要。ただし、完了した本人がこれを呼ぶと、その後は 2 段階認証なしでサインインできる。サーバー側ルートの外のため、アプリは検知できない。                                           |
| 直接呼び出しで `trustDevice: true` を指定する                                                      | 要件にない「この端末では第 2 段階を省略」を、本人が有効にできる。サーバー側ルートでは常に指定しない。                                                                                                                            |

したがって、本設計の保証は次のとおりである。(1) 登録済みユーザーは、確認コードなしにはセッションを得られない。(2) 登録を完了していないアカウントのセッションは、データを読み書きできず、アプリのページにも入れない。(3) 完了した本人による 2 段階認証の無効化と `trustDevice` は防げない。(3) は、Gen 3 では強制できない。「受容する残存リスク」に記録した。

### web（Chat_UI）

#### ページ構成

| ページ（Glossary） | ルート                                    | 目的                                                                            | 主なコンポーネント                                                                                | 状態                                                                                                   | 対応要件                                                  |
| ------------------ | ----------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| Auth_Page          | `/login`                                  | サインアップ、メールアドレス確認の案内、サインイン、確認コードの入力と再送      | `SignUpForm`、`SignInForm`、`VerificationCodeForm`（入力欄、再送ボタンと残り秒数）、`AuthMessage` | 表示するフォーム（`sign_up` / `sign_in` / `code`）、残り秒数、エラー。ticket Cookie は JS から見えない | 8.1-8.18, 8.23, 9.1, 9.2, 9.5, 9.6, 7.1 |
| Chat_Page          | `/chat`（新規）、`/chat/{conversationId}` | AI との対話。Message の表示と入力、ストリーミング、再送信                       | `MessageList`、`Composer`、`StreamClient`、`AiDisclaimer`、`AppNav`                               | 表示中の Conversation、送信中フラグ、受信中の断片、エラー                                              | 1.1-1.6, 2.1-2.6, 3.1-3.5, 5.1-5.5, 6.4-6.6, 7.2-7.6, 9.3 |
| Session_List_Page  | `/conversations`                          | 保存済みの Conversation の一覧、開く、削除（サインイン状態の Session ではない） | `ConversationList`、`DeleteConfirmDialog`、`AppNav`                                               | 会話一覧（更新日時の降順）、削除確認中の対象                                                           | 4.2, 4.3, 4.5, 4.12, 9.3, 7.1                             |
| Settings_Page      | `/settings`                               | メールアドレスの表示、サインアウト、パスワード変更                              | `AccountInfo`（メールアドレス）、`SignOutButton`、`ChangePasswordForm`（伏せ字入力）、`AppNav`    | 変更フォームの入力と結果。パスワードの値は送信後に破棄する                                             | 10.1-10.6, 8.19, 9.3, 7.1 |

`/` は `decideRoute` に従い、認証済みなら `/chat`、そうでなければ `/login` にリダイレクトする。`Chat_Page` と `Session_List_Page` と `Settings_Page` は、共通のレイアウト `(app)/layout` に置く。

#### ルート保護とナビゲーション

- **ガードの二重化**: 次の 2 箇所で `decideRoute` を使う。(1) Next.js ミドルウェアで、セッション Cookie の有無（`getSessionCookie`、検証なし）から `anonymous` または `authenticated` を決め、`/login` 以外を `/login` へ、サインイン済みの `/login` を `/chat` へ即時にリダイレクトする。ミドルウェアは約 10 秒の制限があるため、Cookie の有無の判定だけにする。(2) `(app)/layout` と `(public)/login` のサーバーコンポーネントで、`createServerAuth(...).getUser()` と、`user_security.second_step_enrolled` の読み取り（ユーザーの JWT、RLS）の両方が真の場合だけ `authenticated` として `decideRoute` を再評価する。セッションがあっても 2 段階認証が完了していないユーザーは `anonymous` として扱い、セッションを破棄して `/login` を表示する。保護されたページの本文は、`render` の決定が出る前に生成しない（Requirement 8.22）。
- **未認証**: `/login` だけに到達できる（Requirement 9.5）。ほかのページと `/api/conversations` 系のパスは、リダイレクトまたは `401` になり、Conversation を返さない。
- **認証済み**: `/login` を開くと `/chat` にリダイレクトする（Requirement 9.6）。2 段階認証に成功した直後も `/chat` に遷移する（Requirement 8.9, 9.2）。
- **ナビゲーション**: `AppNav` を Chat_Page、Session_List_Page、Settings_Page のレイアウトに常に表示し、他の 2 ページへのリンクを置く（Requirement 9.3, 9.4）。Session_List_Page の一覧の行を選ぶと `/chat/{conversationId}` に遷移し、Chat_Page がその Conversation の全 Message を送信日時の順に表示する（Requirement 4.3）。Chat_Page の「新しい会話」は `/chat` を開く（Requirement 3.4）。サインアウト後は `/login` に遷移する。

#### ページからの API 呼び出し

| ページ            | 操作                                 | 呼び出す API                                                                         |
| ----------------- | ------------------------------------ | ------------------------------------------------------------------------------------ |
| Auth_Page         | サインアップ                         | `POST /api/auth/sign-up`                                                             |
| Auth_Page         | 確認メールの再送                     | `POST /api/auth/verification-email`                                                  |
| Auth_Page         | サインイン                           | `POST /api/auth/sign-in`                                                             |
| Auth_Page         | 確認コードの送信、再送               | `POST /api/auth/second-step/verify`、`POST /api/auth/second-step/resend`             |
| Chat_Page         | 会話の取得、新規作成、Message の送信 | `GET /api/conversations/{id}`、`POST /api/conversations`、`POST .../messages`（SSE） |
| Session_List_Page | 一覧、削除                           | `GET /api/conversations`、`DELETE /api/conversations/{id}`                           |
| Settings_Page     | メールアドレスの表示                 | サーバーコンポーネントが `createServerAuth(...).getUser()` で取得する                |
| Settings_Page     | サインアウト、パスワード変更         | `POST /api/auth/sign-out`、`POST /api/auth/password`                                 |

Markdown を描画する場合は、生の HTML を無効にし、`dangerouslySetInnerHTML` は使わない。React の標準のエスケープに任せる（Requirement 6.4）。レイアウトは CSS の flex と `min-width: 0` で、360px から 1920px で 4 ページとも横スクロールが出ないようにする（Requirement 7.1）。

### セキュリティヘッダーとログ

- ホスティングの前段は、HTTPS 配信時に `Strict-Transport-Security` と `X-Content-Type-Options` を付ける。`Content-Security-Policy` と `X-Frame-Options` は付かないため、Next.js の設定（`headers()`）で設定する。`Strict-Transport-Security` もアプリ側で明示する（Requirement 6.3）。
- ブラウザは Amplify のバックエンドを直接呼ばないため、CSP の `connect-src` は `'self'` だけにする。`X-Frame-Options: DENY`（または CSP の `frame-ancestors 'none'`）を設定する。
- アクセスログを有効にする。ログに Message 本文、パスワード、Verification_Code、Session_Token、`ticket` Cookie、公開可能キー以外のキーを含めない（Requirement 5.6）。Verification_Code、Verification_Link のトークン、2 段階認証の状態を保持する Cookie（`ticket` を含む）も、Requirement 5.6 に従ってログに含めない。サーバー側ルートは、リクエストボディ、`Set-Cookie`、`Cookie` ヘッダーをログに出さない。

## Data Models

### Postgres テーブル（`public` スキーマ）

スキーマの変更は、`migrations/` に新しいファイルを追加して行う。既存のマイグレーションは書き換えない。所有者の列は `text`（`auth.uid()` は text を返す）で、`default auth.uid()` を付け、インデックスを張る。

**conversations**

| 列           | 型          | 説明                                                  |
| ------------ | ----------- | ----------------------------------------------------- |
| `id`         | uuid        | 主キー。`default gen_random_uuid()`                   |
| `owner_id`   | text        | `not null default auth.uid()`。ユーザーの識別子       |
| `title`      | text        | 先頭の user Message の冒頭 40 文字                    |
| `created_at` | timestamptz | `default now()`                                       |
| `updated_at` | timestamptz | `default now()`。メッセージ追加時のトリガーで更新する |

**messages**

| 列                  | 型          | 説明                                                                                                  |
| ------------------- | ----------- | ----------------------------------------------------------------------------------------------------- |
| `id`                | uuid        | 主キー。`default gen_random_uuid()`                                                                   |
| `conversation_id`   | uuid        | `references conversations(id) on delete cascade`                                                      |
| `owner_id`          | text        | `not null default auth.uid()`                                                                         |
| `role`              | text        | `check (role in ('user','assistant'))`                                                                |
| `content`           | text        | 本文                                                                                                  |
| `client_message_id` | text        | 再送信を冪等にするための、クライアントが生成する識別子。`unique (conversation_id, client_message_id)` |
| `created_at`        | timestamptz | `default now()`                                                                                       |

1 会話あたりの Message 数には、初期値 200 件の上限を設ける。超えた場合は、新しい会話の作成を案内する。この判定は、保存前にサーバー側で行う。

**user_security**（利用者は自分の行の読み取りだけ。書き込みはサーバー専用）

| 列                     | 型          | 説明                                                                       |
| ---------------------- | ----------- | -------------------------------------------------------------------------- |
| `user_id`              | text        | 主キー。`auth.uid()` と同じ値                                              |
| `second_step_enrolled` | boolean     | `not null default false`。確認コードの検証に成功したら、サーバーが真にする |
| `updated_at`           | timestamptz | `default now()`                                                            |

**rate_limits**（サーバー専用）

| 列           | 型       | 説明                               |
| ------------ | -------- | ---------------------------------- |
| `user_id`    | text     | 主キー                             |
| `timestamps` | bigint[] | 直近 60 秒の受理時刻（最大 20 件） |
| `version`    | bigint   | 条件付き更新用                     |

**login_attempts**（サーバー専用）

| 列             | 型       | 説明                                     |
| -------------- | -------- | ---------------------------------------- |
| `email_hash`   | text     | 主キー。メールアドレスの小文字の SHA-256 |
| `failures`     | bigint[] | 直近 10 分の失敗時刻                     |
| `locked_until` | bigint   | ロック解除時刻（ms）                     |
| `version`      | bigint   | 条件付き更新用                           |

**second_step_sends**（サーバー専用）

| 列             | 型     | 説明                                     |
| -------------- | ------ | ---------------------------------------- |
| `email_hash`   | text   | 主キー。メールアドレスの小文字の SHA-256 |
| `last_sent_at` | bigint | 確認コードの最終送信時刻（ms）           |

メールアドレスはハッシュ化して保存し、平文では残さない。古い行は、同じキーの次回の更新時に捨てる（Cron がないため）。確認コードの値、パスワード、セッションは、どのテーブルにも保存しない。

### マイグレーションの規則

各テーブルのマイグレーションに、次を同じファイルで書く。

- ユーザーのデータを持つテーブル（`conversations`、`messages`）: `authenticated` へのグラント、`alter table ... enable row level security`、操作ごとのオーナー専用ポリシー。ポリシーでは `(select auth.uid())` を使う。UPDATE には `USING` と `WITH CHECK` を付け、SELECT ポリシーも用意する。`anon` には何も付与しない。すべてのポリシーに、2 段階認証の完了を求める条件を加える（下記）。
- `user_security`: `authenticated` には SELECT だけをグラントし、自分の行だけを読めるポリシー（`(select auth.uid()) = user_id`）を付ける。INSERT、UPDATE、DELETE はグラントせず、`service_role`（`createServerAdmin`）だけが書く。`anon` には何も付与しない。
- サーバー専用テーブル（`rate_limits`、`login_attempts`、`second_step_sends`）: `enable row level security` を書く。`anon` と `authenticated` にはグラントも、ポリシーも付けない。`service_role` だけが触れる。これは、利用者の行が存在しない（`login_attempts` はサインイン前の記録である）ため、オーナー専用ポリシーが成立しないことによる。
- RLS を無効にしない。ユーザーのデータに `USING (true)` を使わない。`SECURITY DEFINER` を使わない。ビューを作る場合は `security_invoker = true` にする。

```sql
-- migrations/0001_conversations.sql（抜粋）
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default auth.uid(),
  title text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index conversations_owner_updated_idx on public.conversations (owner_id, updated_at desc);

-- migrations/0002_user_security.sql（抜粋。conversations より前に作る）
create table public.user_security (
  user_id text primary key,
  second_step_enrolled boolean not null default false,
  updated_at timestamptz not null default now()
);
grant select on public.user_security to authenticated;
alter table public.user_security enable row level security;
create policy "owner_select" on public.user_security for select to authenticated
  using ((select auth.uid()) = user_id);

-- conversations のポリシー（2 段階認証の完了を条件に含める）
grant select, insert, update, delete on public.conversations to authenticated;
alter table public.conversations enable row level security;
create policy "owner_select" on public.conversations for select to authenticated
  using (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.user_security s
                where s.user_id = (select auth.uid()) and s.second_step_enrolled)
  );
create policy "owner_insert" on public.conversations for insert to authenticated
  with check (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.user_security s
                where s.user_id = (select auth.uid()) and s.second_step_enrolled)
  );
create policy "owner_update" on public.conversations for update to authenticated
  using (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.user_security s
                where s.user_id = (select auth.uid()) and s.second_step_enrolled)
  )
  with check ((select auth.uid()) = owner_id);
create policy "owner_delete" on public.conversations for delete to authenticated
  using (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.user_security s
                where s.user_id = (select auth.uid()) and s.second_step_enrolled)
  );
```

`messages` も同じ形で、`owner_id` と 2 段階認証の完了に加えて、挿入時に、参照先の会話が自分のものであることを `with check` で確かめる（`exists (select 1 from public.conversations c where c.id = conversation_id)`。`conversations` の RLS が自分の行だけに絞る）。`updated_at` の更新は、`messages` への INSERT 後のトリガー（`SECURITY INVOKER`）で行う。user と assistant の Message は、Data API への 1 回の配列 INSERT で保存し、まとめて成功または失敗させる。

### 保存用 JSON スキーマ（API の応答と会話エクスポート）

Postgres には正規化したテーブルで保存し、JSON はサーバーとブラウザの間の受け渡しと、エクスポートに使う。`serializeConversation` と `parseConversation` が、この形式を扱う。

```json
{
  "schemaVersion": 1,
  "id": "string",
  "ownerId": "string",
  "title": "string",
  "createdAt": "2025-01-01T00:00:00.000Z",
  "updatedAt": "2025-01-01T00:00:00.000Z",
  "messages": [
    {
      "id": "string",
      "role": "user | assistant",
      "content": "string",
      "createdAt": "ISO 8601"
    }
  ]
}
```

`parseConversation` は zod でスキーマを検証し、違反箇所のパス（例: `messages[2].role`）をエラーに含める。パーサーは入力を読むだけで、保存済みデータを変更しない（Requirement 4.10）。

### ticket Cookie

`sealTicket` が作る文字列で、AES-256-GCM で暗号化・認証した、発行時刻と有効期限付きのペイロードである（`TicketPayload`）。ブラウザには HttpOnly の Cookie としてだけ渡し、ページの JavaScript には見えない。有効期間は 10 分である。これはサインインの途中状態の有効期間であり、Verification_Code の有効期間（プラットフォーム固定の 3 分）ではない。ticket のほうが長いため、コードが期限切れになっても、再送で同じ ticket のまま新しいコードを取得できる。`kind: "enrollment"` の ticket は、2 段階認証を完了していないセッションを含むため、ログと応答に出さない。

### System_Prompt

「あなたは親切で簡潔な AI アシスタントです。ユーザーが日本語で質問した場合は日本語で、英語の場合は英語で答えてください。わからないことは推測せず、わからないと伝えてください。」を既定とし、環境変数で差し替え可能にする。利用者には表示しない。

### シークレットと環境変数

- `OPENAI_API_KEY`: `aws amplifygen3 var set OPENAI_API_KEY --secret` で登録する。サーバー側ルートが実行時に読む。`NEXT_PUBLIC_*` に置かない。`amplify.jsonc` に値を書かない。ローカルのシークレットは `.secrets/` に置き、git に含めない（`.gitignore` に追加する）。
- `TICKET_SEAL_KEY`: ticket Cookie の暗号鍵（32 バイト）。`OPENAI_API_KEY` と同じ方法でシークレットとして登録する。
- 公開可能キーとバックエンド URL（`AMPLIFY_BACKEND_PUBLISHABLE_KEY`、`AMPLIFY_BACKEND_URL`）は、サーバー側の環境変数として読む。ブラウザには渡さない。

## Correctness Properties

_A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees._

プロパティリフレクションの結果、次の統合を行った。

- 1.4 と 1.5 は同じ `validateMessage` の性質のため、1 つにまとめた。
- 2.2、2.5、5.5 は `accumulateChunks` を共有し、「任意の接頭辞の連結」としてまとめた。
- 3.1、3.2、3.3、3.5、4.4 は `buildContext` の不変条件としてまとめた。
- 8.1 と 8.6（サインアップの入力検証）は `validateSignUp` の 1 つのプロパティにまとめた。パスワード変更の入力検証（10.3 と 10.5）は別の関数のため、別のプロパティにした。
- 8.15 と 8.16（再送間隔）は、同じ `evaluateResend` の境界の性質のため、1 つにまとめた。
- 8.22、9.5、9.6 は、同じ `decideRoute` の性質のため、1 つにまとめた。
- 4.1、4.2、4.5、4.11 のうち、一覧と削除はリポジトリ層、拒否は認可の性質として 3 つに分けた。
- Amplify 化により、4.11 の最終的な強制は RLS が担う。Property 10 は、インメモリのリポジトリに対するプロパティテストと、`local run` に対する RLS の統合テストの両方で検証する（後者は例示で、プロパティテストではない）。
- 確認コードの有効期間 3 分（8.12）、誤入力の上限（8.14）、使い捨て（8.13）、2 段階認証でセッションを発行しないこと（8.7, 8.8）は、Auth_Service の挙動であり、自作コードの性質ではない。プロパティにせず、統合テストと例示で検証する。
- ticket の封入（Property 20）は、8.7 と 8.8 の途中状態をブラウザに安全に渡すための設計上の性質であり、要件の文言を直接のせたものではない。要件との対応は、8.7 と 8.8 の「サーバー側ルートで途中状態を扱うこと」とした。
- 非開示応答（Property 22）は、サインアップ（8.5）と再送（8.18）の応答が、メールアドレスの登録有無によって変わらないことを 1 つにまとめた性質である。

### Property 1: メッセージ検証

_For any_ 文字列 `s`、`validateMessage(s)` は、`s` を空白除去した結果が空なら `empty` で拒否し、文字数が 4,000 を超えるなら `too_long` で拒否して実際の文字数を結果に含め、それ以外なら受理する。

**Validates: Requirements 1.4, 1.5**

### Property 2: ストリーミング断片の連結

_For any_ 文字列の断片列と、_for any_ 中断位置 `k`（0 以上、断片数以下）、先頭 `k` 個の断片を受信して中断した時点の表示内容は、その `k` 個の断片を順に連結した文字列と等しく、完全に受信した場合は全断片の連結と等しい。

**Validates: Requirements 2.2, 2.5, 2.6, 5.5**

### Property 3: 文脈の組み立て

_For any_ System_Prompt、履歴、入力上限について、`buildContext` の結果は次をすべて満たす。先頭が System_Prompt である。残りは履歴の連続した末尾部分（新しい側）である。合計トークン数が上限以下である。履歴の最新の Message が上限内に収まるなら、それを必ず含む。1 件でも追加で含められるなら、含めた結果が上限以下となる最大の末尾部分である。入力に含まれない会話の Message は結果に現れない。

**Validates: Requirements 3.1, 3.2, 3.3, 3.5, 4.4**

### Property 4: 新規会話の識別子と内容

_For any_ 既存の識別子の集合、`newConversationId` は集合に含まれない識別子を返し、その識別子で作成した会話の Message 数は 0 である。

**Validates: Requirements 3.4**

### Property 5: 一覧の所有者分離と並び順

_For any_ 複数ユーザーが所有する会話の集合と、_for any_ ユーザー `u`、`list(u)` は `u` が所有する会話のみを返し、`updatedAt` の降順に並ぶ。所有するすべての会話が含まれる。

**Validates: Requirements 4.1, 4.2**

### Property 6: Message の表示順

_For any_ Message の集合、`sortMessagesForDisplay` の結果は `createdAt` の昇順であり、元の集合と同じ要素を過不足なく含む。

**Validates: Requirements 4.3**

### Property 7: 会話の削除

_For any_ 会話の集合と、その中の任意の会話、削除後はその会話は取得できず、他の会話は変更されない。

**Validates: Requirements 4.5**

### Property 8: シリアライズのラウンドトリップ

_For any_ 有効な Conversation、`parseConversation(serializeConversation(c))` は成功し、`c` と等価な値を返す。

**Validates: Requirements 4.7, 4.8, 4.9**

### Property 9: 不正な JSON の拒否

_For any_ 不正な形式の文字列、またはスキーマに違反する JSON（必須項目の欠落、`role` の不正値、型の不一致を含む）、`parseConversation` は例外を投げずに失敗を返し、エラーには違反箇所を示す `path` が含まれる。また、パーサーの呼び出しの前後で保存済みの Conversation は変化しない。

**Validates: Requirements 4.10**

### Property 10: 他ユーザーの会話へのアクセス拒否

_For any_ 2 人の異なるユーザー `a`、`b` と、`a` が所有する会話、`b` による閲覧、送信、削除の要求はすべて拒否され、応答には会話の内容が含まれず、会話は変更されない。存在しない会話と他人の会話は区別できない応答になる。

**Validates: Requirements 4.11**

### Property 11: ログに機微情報を含めない

_For any_ エラー情報と、_for any_ Message 本文、パスワード、Verification_Code、Verification_Link のトークン、2 段階認証の Cookie、Session_Token の値を含む `context`、`formatErrorLog` の出力にはそれらの値が含まれず、発生日時、エラー種別、リクエスト識別子は含まれる。

**Validates: Requirements 5.6**

### Property 12: HTML のエスケープ

_For any_ 文字列（`<script>` や属性を含む HTML 断片を含む）、assistant の Message の表示結果には、DOM 上に実行可能なタグや属性として現れる要素が生成されず、元の文字列がテキストとして表示される。

**Validates: Requirements 6.4**

### Property 13: レート制限

_For any_ ユーザーのリクエスト時刻の列（昇順）に対し、`checkRate` を順に適用したとき、受理されたリクエストは、_any_ 長さ 60 秒の時間窓に 20 件以下である。また、拒否されたリクエストの直前 60 秒間には、受理済みのリクエストがちょうど 20 件ある。ユーザーが異なれば状態は独立している。

**Validates: Requirements 6.7**

### Property 14: Enter キーの判定

_For any_ キーイベント `(key, shiftKey, isComposing)`、`decideEnterKey` は、`isComposing` が真なら `none`、`key` が Enter で Shift なしなら `send`、`key` が Enter で Shift ありなら `newline`、それ以外のキーなら `none` を返す。

**Validates: Requirements 7.2, 7.3, 7.4**

### Property 15: サインアップ入力の検証

_For any_ メールアドレスとパスワードの組、`validateSignUp` は、メールアドレスが形式として有効で、パスワードが 8 文字以上のときに限り受理する。パスワードが 8 文字未満の場合は `password_too_short` を含み、メールアドレスが無効な場合は `invalid_email` を含む。

**Validates: Requirements 8.1, 8.6**

### Property 16: 認証エラーの文言

_For any_ 資格情報の失敗を示すエラーコード（ユーザー不在、パスワード誤りを含む）、`mapAuthError` が返す文言は同一であり、メールアドレスとパスワードのどちらが誤りかを示さない。

**Validates: Requirements 8.17**

### Property 17: ログイン失敗によるロックアウト

_For any_ パスワード手順の試行（成否と時刻）の列に対し、`recordLoginAttempt` を順に適用したとき、同一のメールアドレスについて、10 分間に 5 回連続で失敗した時点から 15 分間は、正しいパスワードの試行も含めてすべて拒否される。15 分の経過後は、成功した試行が受理される。4 回以下の失敗、または成功を挟んだ失敗ではロックされない。

この性質は純粋関数についてのものである。実際の強制は本アプリケーションの画面と `/api/auth/*` ルートを通る経路に限られ、`/auth/sign-in/email` の直接呼び出しには及ばない（「受容する残存リスク」）。

**Validates: Requirements 8.23**

### Property 18: ルートガード

_For any_ パス名と認証状態、`decideRoute` は次のとおり返す。認証状態が `anonymous` で、パスが `/login` 以外なら `/login` へのリダイレクトを返す。認証状態が `authenticated` で、パスが `/login` なら `/chat` へのリダイレクトを返す。それ以外は `render` を返す。ただし、`anonymous` のときに `render` となるパスは `/login` だけである。

**Validates: Requirements 8.22, 9.5, 9.6**

### Property 19: 確認コードの再送間隔

_For any_ 最終送信時刻 `t`（未送信を含む）と現在時刻 `now`、`evaluateResend` は、`t` が未送信、または `now - t` が 60,000 ミリ秒以上なら `allowed: true` を返す。`now - t` が 60,000 ミリ秒未満なら `allowed: false` を返し、`remainingSeconds` は `ceil((60000 - (now - t)) / 1000)` に等しく、1 以上 60 以下である。

**Validates: Requirements 8.15, 8.16**

### Property 20: ticket の封入と開封

_For any_ `TicketPayload`、鍵、発行時刻、有効期間、`openTicket(sealTicket(...), key, now)` は、`now` が有効期間内なら成功して元のペイロードと等価な値を返し、有効期間を過ぎていれば `expired` で失敗する。_for any_ 封入した文字列の 1 バイト以上の改変、または異なる鍵での開封は、`invalid` で失敗する。封入した文字列には、ペイロード中の `pendingSession.value` と `twoFactorCookies` の値が平文では含まれない。

**Validates: Requirements 8.7, 8.8**

### Property 21: パスワード変更の入力検証

_For any_ 現在のパスワードと新しいパスワードの組、`validatePasswordChange` は、現在のパスワードが空でなく、新しいパスワードが 8 文字以上のときに限り受理する。現在のパスワードが空なら `current_required` を含み、新しいパスワードが 8 文字未満なら `password_too_short` を含む。

**Validates: Requirements 10.3, 10.5**

### Property 22: 登録の有無を明かさない応答

_For any_ 応答の種別（サインアップ、確認メールの再送、確認コードの再送）と、_for any_ メールアドレスが登録済みかどうかの真偽値、`publicNotice` が返す状態コードと文言は、登録済みの場合と未登録の場合で同一である。サインアップの文言は、確認メールを送信した旨のみを含み、登録済みであること、またはメールアドレスが使用できないことを示さない。

**Validates: Requirements 8.5, 8.18**

## Error Handling

| 事象                                 | 検知場所                                          | 処理                                                                                                                                                       | 要件           |
| ------------------------------------ | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| 空、長さ超過の入力                   | Chat_UI（`validateMessage`）と Chat_API（再検証） | 送信せずに理由を表示。API は `400` を返す                                                                                                                  | 1.4, 1.5       |
| 無効、期限切れの Session             | Chat_API 共通処理                                 | `401`。Chat_UI は Auth_Page を表示し、会話を表示しない                                                                                                     | 8.21, 8.22 |
| 2 段階認証が未完了のセッション       | Chat_API 共通処理と RLS                           | 行が返らず、`401`（`second_step_required`）。Chat_UI は Auth_Page を表示する                                                                               | 8.10 |
| 他人の会話への要求                   | RLS と Chat_API                                   | 行が返らないため `404`、内容なし                                                                                                                           | 4.11           |
| 自前のレート制限超過                 | Chat_API                                          | `429`、`Retry-After` ヘッダー                                                                                                                              | 6.7            |
| サインインのロック中                 | `/api/auth/sign-in`                               | Amplify に問い合わせず拒否。ロックされた旨だけを表示                                                                                                       | 8.23 |
| 資格情報の誤り                       | `/api/auth/sign-in`                               | 誤りがどちらかを示さない同一の文言                                                                                                                         | 8.17 |
| 未確認のアドレスでのサインイン       | `/api/auth/sign-in`                               | セッションを発行せず、確認メールが再送された旨と確認が必要な旨を表示                                                                                       | 8.4 |
| 確認コードの誤り、期限切れ、回数超過 | `/api/auth/second-step/verify`                    | `mapSecondStepError` に従い表示。回数超過と途中状態の失効は、サインインの最初に戻す                                                                        | 8.11, 8.12, 8.14 |
| 確認コードの再送が間隔内             | `/api/auth/second-step/resend`                    | 送信せず、残り秒数を返す                                                                                                                                   | 8.16 |
| ticket の改ざん、期限切れ            | `/api/auth/second-step/*`                         | `openTicket` が失敗し、サインインの最初からやり直す旨を表示。ticket を消す                                                                                 | 8.7, 8.8 |
| プラットフォームの `429`             | `/api/auth/*`                                     | `retryAfter` を表示し、ループで再試行しない                                                                                                                | ― |
| 共有送信元の 1 日の上限              | `/api/auth/*`                                     | メールが届かない旨と、時間をおく案内を表示。開発中は許容し、公開前に SES へ切り替える（決定事項） | 8.7, 8.8 |
| パスワード変更の入力が不正           | Settings_Page と `/api/auth/password`             | 現在のパスワードの誤りは変更せずにその旨、8 文字未満は最小文字数の案内を表示                                                                               | 10.4, 10.5     |
| OpenAI のタイムアウト                | Chat_API                                          | 30 秒で中止し `error: timeout`                                                                                                                             | 5.1            |
| OpenAI のエラー、レート制限          | Chat_API                                          | `upstream_error` または `rate_limited` を SSE で返す                                                                                                       | 5.2, 5.4       |
| 安全性による拒否                     | Chat_API                                          | `refused` を返す                                                                                                                                           | 6.6            |
| ストリーム全体の締め切り             | Chat_API                                          | 55 秒で OpenAI を中止し、受信済みを保存して `error: deadline`                                                                                              | 2.6 |
| ストリームの途中切断                 | Chat_UI                                           | 受信済みの内容を残し、中断した旨を表示。再送信を提供                                                                                                       | 5.5            |
| 保存失敗                             | Chat_API                                          | `error: save_failed`。UI は画面上の会話を維持し、失敗を表示                                                                                                | 4.6            |
| 再送信                               | Chat_UI                                           | 直前に失敗した user Message を同じ会話に再度送る。同じ Message が二重に保存されないよう、クライアントが生成する `client_message_id` の一意制約で冪等にする | 5.3            |
| 予期しない例外                       | Chat_API                                          | 日時、エラー種別、リクエスト識別子のみをログに記録し、`500` を返す                                                                                         | 5.6            |

保存の順序は、ストリーミング完了後に user と assistant の Message を Data API への 1 回の配列 INSERT でまとめて書く。ストリーム中断時と締め切り時は、受信済みの内容を assistant の Message として保存する。

ログには Message 本文、パスワード、Verification_Code、Verification_Link のトークン、Session_Token、ticket Cookie（2 段階認証の状態を保持する Cookie）を含めない。

### デプロイと運用の安全規則

- デプロイの前に、ローカルで `npm run build` を実行して成功を確認する。
- デプロイは、非本番の環境（`preview`）に先に行う。本番へのデプロイ、データの削除、`local reset`、`--allow-destroy` は、ユーザーの明示的な承諾を得てから実行する。
- `.secrets/` をコミットしない。シークレットを、ブラウザから見える環境変数（`NEXT_PUBLIC_*`、`VITE_*`）に置かない。
- アクセスログを有効にする（前述）。
- ローカル開発では、`aws amplifygen3 local init --type fullstack` と `local run` を使う。いずれも Docker または Finch が必要である。メールアドレス確認のメールと確認コードのメールは、ローカルでは Mailpit に届く。

## Testing Strategy

### 方針

本機能は、純粋関数の `core` と、Postgres、OpenAI、Amplify `/auth` のアダプタ、Amplify の設定、UI からなる。`core` はプロパティベーステストの対象とする。`amplify.jsonc` やマイグレーションの検査、UI の描画、外部サービスとの結線には、プロパティベーステストを使わず、スナップショットテスト、例示テスト、統合テストを使う。

### プロパティベーステスト

- ライブラリ: **fast-check**（Vitest 上で実行）。プロパティベーステストの機構は自作しない。
- 各プロパティテストは最低 100 回の反復で実行する（`numRuns: 100` 以上）。
- 各プロパティは、1 つのプロパティテストで実装する。
- 各テストには次の形式のタグコメントを付ける。
  `Feature: ai-chatbot, Property {番号}: {プロパティ名}`
- ジェネレータには、日本語、絵文字（サロゲートペア）、全角空白、改行、HTML 断片、極端に長い文字列を含める。Property 18 は、任意のパス名（クエリ文字列、末尾のスラッシュ、`/login` に似たパスを含む）を生成する。Property 19 は、最終送信時刻と現在時刻を、境界値（差が 59,999、60,000、60,001 ミリ秒）を含めて生成する。Property 20 は、任意のペイロードと、1 バイトの改変を生成する。
- Property 3 と Property 5、7、10 は、`ConversationRepository` のインメモリ実装を使う。
- Property 13、17、19 は、現在時刻を引数で受け取り、状態もストアのインターフェースの外から渡される純粋関数のため、時計やデータベースなしでテストできる。
- Property 20 の IV は注入式のため、テストで固定できる。

### ユニットテスト（例示）

- Requirement 1.2、1.3、1.6: 送信中の表示、送信ボタンの無効化。
- Requirement 2.4: 受信中に中止操作が表示される。
- Requirement 4.6: 保存失敗時に会話表示が維持される。
- Requirement 4.12: サインアウト時にクライアント状態が空になる。
- Requirement 5.1: フェイクタイマーで 30 秒後に `timeout` が返る。
- Requirement 2.6: フェイクタイマーで、開始から 55 秒の締め切りに達すると `deadline` が返り、受信済みが保存され、Chat_UI が制限時間により応答が打ち切られた旨を表示する。最初の断片までの 30 秒（Requirement 5.1）とは別に検証する。
- Requirement 5.2、5.3、5.4、6.6: エラーコードごとの表示と再送信。
- Requirement 6.5: 免責表示が常に存在する。
- Requirement 7.5、7.6: 自動スクロールとコピー。
- Requirement 8.1、8.2、8.3、8.4、8.5: サインアップのルートが `signUp` を呼ぶ。登録済みと未登録のアドレスで応答が同一で、確認メールを送信した旨のみを表示する。`/login?verified=1` に確認完了の表示が出る。期限切れのリンクで、有効期限切れと再送の操作が表示される。`EMAIL_NOT_VERIFIED` でセッションを発行せず、確認メールを再送し、確認が必要な旨を表示する（`AuthBackendClient` のフェイクで検証）。
- Requirement 8.7、8.8、8.9: サインインのルートが、`twoFactorRedirect` のときも、セッションが返ったときも、セッション Cookie をブラウザに設定せず、ticket だけを設定する。確認コードの成功後にだけ、セッション Cookie を設定する。`trustDevice` を渡さない。
- Requirement 8.11、8.12、8.14: `mapSecondStepError` が `INVALID_CODE`、`OTP_HAS_EXPIRED`、`TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE`、`ACCOUNT_TEMPORARILY_LOCKED`、`INVALID_TWO_FACTOR_COOKIE` を、要件の表示に対応づける。回数超過は `restartSignIn` が真である。
- Requirement 8.15、8.16: 直前の送信から 60 秒以上で、再送のルートが `send-otp` を呼ぶ。60 秒未満では `send-otp` を呼ばず、残り秒数を返す（本アプリケーションの認証経路のみ。基盤の直接呼び出しは対象外）。
- Requirement 8.5、8.18: 登録済みと未登録のアドレスで、確認メール再送のルートの応答が同一である。ticket のない確認コード再送の要求も、登録の有無を明かさない同一の応答を返す。
- Requirement 8.19、10.2: サインアウトのルートが `/auth/sign-out` を呼び、Cookie を消す。
- Requirement 8.10、8.21、8.22: セッションなし、期限切れのセッションで `401`。2 段階認証が未完了のセッションで `401`（`second_step_required`）。
- Requirement 8.23: サインインのルートが、ロック中は Amplify を呼ばずに拒否する（バックエンドのフェイクで検証）。確認コードの失敗が失敗回数に数えられない。
- Requirement 9.2、9.3、9.4: サインイン成功後に Chat_Page を表示する。3 ページに他の 2 ページへのリンクがある。リンクの選択で対象ページが表示される。
- Requirement 10.1、10.3、10.4、10.6: Settings_Page がメールアドレスを表示する。パスワード変更の成功と、現在のパスワードの誤り（フェイク）で表示が変わる。入力欄が伏せ字（`type="password"`）である。

### 統合テスト（1〜3 例）

統合テストは、`aws amplifygen3 local run` で起動したローカルのスタックに対して実行する。

- OpenAI をフェイクサーバーに差し替え、SSE が順に配信され、`done` の後に Postgres に保存される（Requirement 1.1、2.1、4.1）。
- 2 人のユーザーでサインインし、Data API を通して、一方が他方の会話を取得、更新、削除できないこと、およびサインインしていない状態では取得できないことを確認する（Requirement 4.11、RLS）。`local db query` は `amplify_admin` で RLS を迂回するため、この検証には使わず、ユーザーの JWT を使った Data API の呼び出しで行う。
- サインアップからサインインまでの通し（Requirement 8.1-8.9）: Mailpit の確認メールのリンクを開いてアドレスを確認する。サインインして、Mailpit の確認コードを入力し、Chat_Page に到達する。
- 直接呼び出しの確認（Requirement 8.8、8.10）: 2 段階認証が登録済みのユーザーで `/auth/sign-in/email` を直接呼ぶと、セッションが返らず `twoFactorRedirect` になる。登録前のユーザーで直接呼んで得たセッションの JWT では、Data API が会話の行を返さず、Chat_API が `401` を返す。
- プラットフォームの数値の実測（Requirement 8.12、8.13、8.14）: 確認コードが 3 分で失効し、6 回目の入力が拒否され、使用済みのコードが再利用できず、10 回の誤入力でロックされること。`sendOtp` を続けて呼んだときに直前のコードが無効になるか（Requirement 8.15、未確定事項 2）。
- サインイン、セッション Cookie の設定、サインアウト、サインアウト後の拒否（Requirement 8.19）。
- パスワード変更: 正しい現在のパスワードで成功し、新しいパスワードでサインインできる。誤った現在のパスワードで拒否される（Requirement 10.3、10.4）。
- Postgres 実装のリポジトリが、インメモリ実装と同じ結果になる。
- セッションが `expiresIn` で設定した長さで失効し、`updateAge` を長くしても延長されない（Requirement 8.20、未確定事項 1）。失効の時刻は、確認用に短い値へ設定した環境で検証する。
- デプロイ後のスモーク計測で、最初の断片までの時間を測る。ウォーム時を目標（3 秒）との比較対象とし、コールドスタート時は参考として別に記録する（Requirement 2.3）。

### スモークテストと構成の検査

CDK のアサーションの代わりに、リポジトリ内のファイルを検査するテストを使う。

- `amplify.jsonc`: `backend.auth` に `emailAndPassword.enabled: true` と `requireEmailVerification: true` があること、`plugins.twoFactor.enabled` と `plugins.twoFactor.otp.enabled` が真であること、`plugins` に `magicLink` と `emailOtp` が有効な形で含まれないこと、`session.expiresIn` が 86400 で `session.updateAge` が `expiresIn` 以上であること、`trustedOrigins` に `"*"` がないこと（Requirement 8.1、8.20）。
- マイグレーション: `public` の各テーブルについて、次を確認する。
  - ユーザーのデータを持つテーブル（`conversations`、`messages`）: `authenticated` へのグラント、`enable row level security`、操作ごとのオーナー専用ポリシーがあり、ポリシーに `(select auth.uid())` と `user_security.second_step_enrolled` の条件が使われていること。
  - `user_security`: `authenticated` へのグラントが SELECT だけであること。
  - サーバー専用テーブル: `enable row level security` があり、`anon` と `authenticated` へのグラントがないこと。
  - どのテーブルにも `USING (true)`、`SECURITY DEFINER`、`disable row level security` がないこと。
  - `aws amplifygen3 local db lint --level error --fail-on error` が成功すること。
- バンドルの検査: `next build` の成果物（クライアントに配信される JS）に、OpenAI API キーとシール鍵に該当する文字列がないこと。`NEXT_PUBLIC_*` に `OPENAI` または `SEAL` を含む変数がないこと（Requirement 6.1、6.2）。ブラウザのコードに `/auth` への直接の呼び出しがないこと。
- セキュリティヘッダー: 応答に CSP（`connect-src` が `'self'` だけ）、`Strict-Transport-Security`、`X-Frame-Options` または `frame-ancestors` があること（Requirement 6.3）。
- ミドルウェアが `decideRoute` を使い、`/login` 以外の未認証アクセスを `/login` へ向けること（Requirement 8.22、9.5）。
- Lambda@Edge、StackSets、リージョン間の機能を使う記述がないこと。

### 要件とテスト種別の対応

| 要件                                                            | テスト種別                                              |
| --------------------------------------------------------------- | ------------------------------------------------------- |
| 1.1, 2.1                                                        | 統合                                                    |
| 2.3                                                             | 統合（デプロイ後のスモーク計測。ウォーム時のみ対象）    |
| 2.6                                                             | 例示（フェイクタイマー）、Property 2（打ち切り時点の内容） |
| 1.2, 1.3, 1.6, 2.4, 4.6, 4.12, 5.1-5.4, 6.5, 6.6, 7.1, 7.5, 7.6 | 例示                                                    |
| 1.4, 1.5                                                        | Property 1                                              |
| 2.2, 2.5, 5.5                                                   | Property 2                                              |
| 3.1-3.3, 3.5, 4.4                                               | Property 3                                              |
| 3.4                                                             | Property 4                                              |
| 4.1, 4.2                                                        | Property 5                                              |
| 4.3                                                             | Property 6                                              |
| 4.5                                                             | Property 7                                              |
| 4.7-4.9                                                         | Property 8                                              |
| 4.10                                                            | Property 9                                              |
| 4.11                                                            | Property 10、統合（RLS）                                |
| 5.6                                                             | Property 11                                             |
| 6.4                                                             | Property 12                                             |
| 6.7                                                             | Property 13                                             |
| 7.2-7.4                                                         | Property 14                                             |
| 8.1, 8.6                                                        | Property 15、例示                                       |
| 8.2, 8.3, 8.4                                                   | 例示、統合                                              |
| 8.5, 8.18                                                       | Property 22、例示                                       |
| 8.7, 8.8                                                        | Property 20、例示、統合                                 |
| 8.9                                                             | 例示、統合                                              |
| 8.10                                                            | 例示、統合（RLS と Chat_API）                           |
| 8.11, 8.12, 8.14                                                | 例示、統合（プラットフォームの実測）                    |
| 8.13                                                            | 統合（プラットフォームの実測）                          |
| 8.15, 8.16                                                      | Property 19、例示、統合（8.15 の直前コード無効化）      |
| 8.17                                                            | Property 16                                             |
| 8.19, 10.2                                                      | 例示、統合                                              |
| 8.20                                                            | スモーク、統合                                          |
| 8.21                                                            | 例示                                                    |
| 8.22, 9.5, 9.6                                                  | Property 18、例示                                       |
| 8.23                                                            | Property 17、例示                                       |
| 9.1                                                             | スモーク（ルートの一覧の検査）                          |
| 9.2, 9.3, 9.4                                                   | 例示、統合                                              |
| 10.1, 10.4, 10.6                                                | 例示                                                    |
| 10.3, 10.5                                                      | Property 21、例示、統合                                 |
| 6.1-6.3, 6.8, 6.9                                               | スモーク（構成の検査）                                  |

## 決定事項

承認済みの要件変更により、次の点は決定済みである。いずれも requirements.md の前提条件または受け入れ基準に反映されている。

| 項目                                   | 結果                                                                                                                                  | 要件         |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| 確認コードの有効期間                   | 3 分（プラットフォーム固定）に要件を合わせた。UI は 3 分で失効する前提の文言にする                                                    | 8.12         |
| サインアップ時のメールアドレス確認     | 確認コードではなくリンク方式、有効期間 600 秒                                                                                         | 8.1-8.4      |
| サインアップの応答                     | 登録の有無にかかわらず「確認メールを送信した」旨のみを表示する（「使用できない」旨は表示しない）                                      | 8.5, 8.18    |
| 再送間隔とサインインのロックアウト     | 本アプリケーションの画面と `/api/auth/*` ルートでだけ強制する。直接呼び出しは保証の対象外                                              | 8.15, 8.16, 8.23 |
| 2 段階認証                             | 全ユーザーに必須とはせず、初回サインイン時に利用者が登録を完了する。未完了の Session は RLS と Chat_API が Conversation の読み書きを拒否する | 8.7, 8.8, 8.10 |
| 最初の断片までの 3 秒                  | 起動済み（ウォーム）のインスタンスにだけ適用し、コールドスタートは対象外                                                              | 2.3          |
| 応答全体の長さ                         | 1 回の応答は開始から 55 秒で打ち切る。30 秒は最初の応答を待つ時間で別の制限                                                           | 2.6, 5.1     |
| ログに含めない値                       | Verification_Code、確認リンクのトークン、2 段階認証の状態を保持する Cookie も含めない                                                 | 5.6          |
| 認証メールの送信元                     | 開発中は共有送信元を許容する。公開リリース前に Amazon SES などと日本語テンプレートへ切り替える（前提であり、受け入れ基準ではない）     | ―            |
| Amplify のバージョン                   | Gen 3 を維持する（Gen 2 への切り替えは行わない）                                                                                      | ―            |

## 受容する残存リスク

次の 2 点は、Gen 3 では強制できないため、リスクとして受け入れる。

1. **基盤のサインイン API の直接呼び出しによる回避**: 公開可能キーは公開鍵であり、`/auth/sign-in/email` などを直接呼べる。この経路では、確認コードの再送間隔（60 秒）とサインインのロックアウトを回避できる。軽減策として、プラットフォームの制限（確認コードはコードごとに 5 回・ユーザーごとに 10 回、メールは 1 受信者あたり 1 分に 5 件、API はアドレスごとに 60 秒単位の上限）が適用される。登録済みユーザーは、確認コードなしにセッションを得られない。
2. **サインイン済みの利用者による 2 段階認証の無効化**: 2 段階認証を完了した本人が、SDK を直接呼んで `twoFactor.disable` を実行すると、その後は 2 段階認証なしでサインインできる。直接呼び出しで `trustDevice: true` を指定する場合も同様である。サーバー側ルートの外の操作であり、アプリは検知できない。

## 未確定事項

次の点は、実装時の確認またはユーザーの判断が残っている。

1. **セッションの絶対的な有効期間 24 時間（Requirement 8.20）**: `session.expiresIn: 86400` と、`expiresIn` より長い `updateAge`（31536000）で、延長されない設定にする想定である。ドキュメントには、`updateAge` が `expiresIn` より長い場合の動作の明記がない。`local run` で、24 時間（確認時は短い値）後に確実に失効することを確認し、要件を確定する。延長されてしまう場合は、サーバー側で Session の発行時刻を記録して強制する案がある。
2. **新しいコードで直前のコードが無効になるか（Requirement 8.15）**: `sendOtp` を続けて呼んだとき、直前の Verification_Code が無効になるかは、ドキュメントに記載がない。`local run` で確認する。無効にならない場合は、アプリ側で再送時に直前のコードを使えなくする手段を検討するか、要件を調整する。
3. **OpenAI のモデル名**: 公式ドキュメントでの確認が未実施である。実装時に確認して `OPENAI_MODEL` の既定値を決める。
4. **Region と利用プラン**: 利用者の Region は、AWS Settings の「View all projects > Overview > Additional Info > Region」で確認してもらう必要がある。Amplify Gen 3 と Aurora PostgreSQL の利用可否が、現在のプランに依存する場合は、デプロイ前に確認する。
5. **サーバー専用テーブルの扱い**: 「すべてのテーブルにグラント、RLS、オーナー専用ポリシーを付ける」という規則を、`rate_limits`、`login_attempts`、`second_step_sends` には適用していない（利用者の行を持たないため）。この 3 つは RLS を有効にし、`anon` と `authenticated` へのグラントなしで、`service_role` だけがアクセスする。`user_security` は、自分の行の SELECT だけを `authenticated` に許し、書き込みは `service_role` だけにしている。この例外で良いか確認したい。
6. **プラットフォームのメールコード系エンドポイントの挙動**: `twoFactor` の `send-otp` と `verify-otp`、`EMAIL_NOT_VERIFIED`、`twoFactorRedirect` と 2 段階認証の Cookie の受け渡し、期限切れの確認リンクの遷移先、パスワード変更のエラーコードが、ドキュメントどおりに動くかを `local run`（メールは Mailpit）で確認する。差があれば、`AuthBackendClient` とエラー対応表を修正する。
