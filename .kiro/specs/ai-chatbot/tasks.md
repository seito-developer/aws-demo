# Implementation Plan: AI チャットボット

## Overview

design.md の構成（Amplify Gen 3、Next.js App Router、マネージド PostgreSQL と RLS、Amplify のサインイン、OpenAI を呼ぶサーバー側ルート）に沿って実装する。外部サービスに依存しない `packages/core` の純粋関数から始め、次に Postgres のマイグレーション、Amplify の設定とシークレット、`lib/` のアダプタ、`app/api` のサーバー側ルート、React の UI、セキュリティヘッダーとログ、構成の検査の順に結線する。各段階で前段の成果物を呼び出し、未使用のコードを残さない。

言語は TypeScript（Node.js 22）、テストは Vitest と fast-check とする。プロパティテストは `numRuns: 100` 以上とし、各テストに `Feature: ai-chatbot, Property {番号}: {プロパティ名}` のタグコメントを付ける。AWS 上のリソースはプロジェクトに割り当てられた単一の Region に限り、Lambda@Edge、StackSets、リージョン間の機能は使わない。

## Tasks

- [ ] 1. プロジェクト構造とローカル環境の用意
  - [ ] 1.1 ローカル開発の前提確認と Amplify Gen 3 の初期化を行う
    - Docker または Finch が使えることを確認する `scripts/check-prereqs.sh` を作成し、README に前提条件として記載する
    - `aws amplifygen3 local init --type fullstack` で `amplify.jsonc`、`migrations/`、Next.js の雛形を生成する
    - `.gitignore` に `.secrets/` を追加する
    - _Requirements: 6.1, 6.2_

  - [ ] 1.2 モノレポと `core` の型定義を作成する
    - `packages/core` を作成し、TypeScript、Vitest、fast-check、zod を設定する
    - `core` に `Role`、`Message`、`Conversation` の型を定義する
    - _Requirements: 4.7, 4.8_

- [ ] 2. `core` の純粋ロジックを実装する
  - [ ] 2.1 `validateMessage` と `accumulateChunks` を実装する
    - 空白のみは `empty`、4,000 文字超は `too_long`（実際の文字数を含む）で拒否する
    - 先頭 `k` 個の断片を連結する関数を実装する
    - _Requirements: 1.4, 1.5, 2.2, 2.5, 5.5_

  - [ ]\* 2.2 `validateMessage` のプロパティテストを書く
    - **Property 1: メッセージ検証**
    - **Validates: Requirements 1.4, 1.5**

  - [ ]\* 2.3 `accumulateChunks` のプロパティテストを書く
    - **Property 2: ストリーミング断片の連結**
    - **Validates: Requirements 2.2, 2.5, 5.5**

  - [ ] 2.4 `buildContext` と `newConversationId` を実装する
    - 先頭に System_Prompt を置き、履歴の新しい側から入力上限に収まる範囲を取る（`countTokens` は注入式）
    - 既存の識別子の集合に含まれない識別子を返す
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 4.4_

  - [ ]\* 2.5 `buildContext` のプロパティテストを書く
    - **Property 3: 文脈の組み立て**
    - **Validates: Requirements 3.1, 3.2, 3.3, 3.5, 4.4**

  - [ ]\* 2.6 `newConversationId` のプロパティテストを書く
    - **Property 4: 新規会話の識別子と内容**
    - **Validates: Requirements 3.4**

  - [ ] 2.7 `sortConversationsForList` と `sortMessagesForDisplay` を実装する
    - 会話は `updatedAt` の降順、Message は `createdAt` の昇順に並べる
    - _Requirements: 4.2, 4.3_

  - [ ]\* 2.8 `sortMessagesForDisplay` のプロパティテストを書く
    - **Property 6: Message の表示順**
    - **Validates: Requirements 4.3**

  - [ ] 2.9 `serializeConversation` と `parseConversation` を実装する
    - `schemaVersion: 1` の JSON スキーマを zod で検証し、違反箇所の `path` をエラーに含める
    - 例外を投げず、入力を変更しない
    - _Requirements: 4.7, 4.8, 4.9, 4.10_

  - [ ]\* 2.10 シリアライズのラウンドトリップのプロパティテストを書く
    - **Property 8: シリアライズのラウンドトリップ**
    - **Validates: Requirements 4.7, 4.8, 4.9**

  - [ ]\* 2.11 不正な JSON 拒否のプロパティテストを書く
    - **Property 9: 不正な JSON の拒否**
    - **Validates: Requirements 4.10**

  - [ ] 2.12 `checkRate` と `recordLoginAttempt` を実装する
    - `checkRate` は 60 秒のスライディングウィンドウで 20 件まで受理する
    - `recordLoginAttempt` は 10 分間に 5 回連続の失敗で 15 分間拒否し、成功で失敗履歴をクリアする
    - 現在時刻は引数で受け取り、状態の読み書きは呼び出し側が行う
    - _Requirements: 6.7, 8.10_

  - [ ]\* 2.13 `checkRate` のプロパティテストを書く
    - **Property 13: レート制限**
    - **Validates: Requirements 6.7**

  - [ ]\* 2.14 `recordLoginAttempt` のプロパティテストを書く
    - **Property 17: ログイン失敗によるロックアウト**
    - **Validates: Requirements 8.10**

  - [ ] 2.15 `validateSignUp`、`mapAuthError`、`formatErrorLog`、`decideEnterKey` を実装する
    - `formatErrorLog` は `context` から、キーが `content`、`password`、`token`、`authorization`、`cookie`、`apikey` に一致する値を除去する
    - `mapAuthError` は、Amplify の `/auth` のエラーコードと独自の `LOCKED` を受け、ユーザー不在とパスワード誤りに同一の文言を返す
    - _Requirements: 5.6, 7.2, 7.3, 7.4, 8.1, 8.3, 8.5_

  - [ ]\* 2.16 `validateSignUp` のプロパティテストを書く
    - **Property 15: サインアップ入力の検証**
    - **Validates: Requirements 8.1, 8.3**

  - [ ]\* 2.17 `mapAuthError` のプロパティテストを書く
    - **Property 16: 認証エラーの文言**
    - **Validates: Requirements 8.5**

  - [ ]\* 2.18 `formatErrorLog` のプロパティテストを書く
    - **Property 11: ログに機微情報を含めない**
    - **Validates: Requirements 5.6**

  - [ ]\* 2.19 `decideEnterKey` のプロパティテストを書く
    - **Property 14: Enter キーの判定**
    - **Validates: Requirements 7.2, 7.3, 7.4**

- [ ] 3. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 4. Postgres のマイグレーションを作成する
  - [ ] 4.1 `migrations/0001_conversations.sql` を作成する
    - `conversations` テーブル（`id`、`owner_id text not null default auth.uid()`、`title`、`created_at`、`updated_at`）と `(owner_id, updated_at desc)` のインデックスを作成する
    - `authenticated` へのグラント、`enable row level security`、select、insert、update（`USING` と `WITH CHECK`）、delete のオーナー専用ポリシーを同じファイルに書く。ポリシーには `(select auth.uid())` を使い、`anon` には何も付与しない
    - _Requirements: 4.1, 4.2, 4.11_

  - [ ] 4.2 `migrations/0002_messages.sql` を作成する
    - `messages` テーブル（`conversation_id` の `on delete cascade`、`owner_id`、`role` の check、`content`、`client_message_id`、`created_at`、`unique (conversation_id, client_message_id)`）を作成する
    - グラント、RLS、操作ごとのオーナー専用ポリシー（`(select auth.uid())`）を書く。insert の `with check` で、参照先の会話が自分のものであることを `exists` で確かめる
    - INSERT 後に `conversations.updated_at` を更新する `SECURITY INVOKER` のトリガーを作成する
    - _Requirements: 4.1, 4.3, 4.4, 4.11, 5.3_

  - [ ] 4.3 `migrations/0003_server_tables.sql` を作成する
    - サーバー専用テーブル `rate_limits`（`user_id`、`timestamps bigint[]`、`version`）と `login_attempts`（`email_hash`、`failures bigint[]`、`locked_until`、`version`）を作成する
    - 両方に `enable row level security` を書き、`anon` と `authenticated` へのグラントとポリシーは付けない。`service_role` だけが触れる
    - _Requirements: 6.7, 8.10_

  - [ ]\* 4.4 マイグレーションの構成を検査するテストを書く
    - `public` の各テーブルで、ユーザーのデータを持つテーブルにはグラント、RLS、操作ごとのオーナー専用ポリシー、`(select auth.uid())` があることを確認する
    - サーバー専用テーブルには RLS があり、`anon` と `authenticated` へのグラントとポリシーがないことを確認する
    - どのファイルにも `USING (true)`、`SECURITY DEFINER`、`disable row level security` がないことを確認する
    - _Requirements: 4.11, 6.7, 8.10_

  - [ ] 4.5 マイグレーションの lint を実行する npm スクリプトを追加する
    - `aws amplifygen3 local db lint --level error --fail-on error` を実行する `check:migrations` スクリプトを `package.json` に追加する
    - _Requirements: 4.11_

- [ ] 5. Amplify の設定とシークレットを用意する
  - [ ] 5.1 `amplify.jsonc` に `backend.auth` を設定する
    - `emailAndPassword` を `enabled: true`、`minPasswordLength: 8` にする
    - `session.expiresIn` と `session.updateAge` を 86400 にする（失効の動作は `local run` で確認する）
    - `trustedOrigins` には、Amplify がホストしないオリジンだけを列挙し、`"*"` は使わない
    - _Requirements: 8.1, 8.7, 8.8_

  - [ ] 5.2 サーバー側の設定モジュールを作成する
    - `lib/config.ts` で、`OPENAI_API_KEY`（Amplify のシークレット）、`OPENAI_MODEL`、`System_Prompt`（環境変数で差し替え可能な既定値付き）、`AMPLIFY_BACKEND_URL` をサーバー側だけで読む。`NEXT_PUBLIC_*` には OpenAI 関連の値を置かない
    - README に `aws amplifygen3 var set OPENAI_API_KEY --secret` の手順と、ローカルでは `.secrets/` を使うことを記載する。モデル名は実装時に OpenAI の公式ドキュメントで確認する
    - _Requirements: 6.1, 6.2_

  - [ ]\* 5.3 `amplify.jsonc` の構成を検査するテストを書く
    - `emailAndPassword.enabled` が `true`、`session.expiresIn` が 86400、`trustedOrigins` に `"*"` がないことを確認する
    - リポジトリ内に Lambda@Edge、StackSets、リージョン間の機能を使う記述がないことを確認する
    - _Requirements: 8.1, 8.7_

- [ ] 6. `lib/` のアダプタを実装する
  - [ ] 6.1 `ConversationRepository` のインターフェースとインメモリ実装を作成する
    - `list(ownerId)`、`get(ownerId, id)`、`put(conversation)`、`delete(ownerId, id)` を定義する。`get` と `delete` は `ownerId` を必須にする
    - テスト用にインメモリ実装を用意する
    - _Requirements: 4.1, 4.2, 4.5, 4.11_

  - [ ]\* 6.2 一覧の所有者分離と並び順のプロパティテストを書く（インメモリ実装）
    - **Property 5: 一覧の所有者分離と並び順**
    - **Validates: Requirements 4.1, 4.2**

  - [ ]\* 6.3 会話削除のプロパティテストを書く（インメモリ実装）
    - **Property 7: 会話の削除**
    - **Validates: Requirements 4.5**

  - [ ] 6.4 Postgres（Data API）の `ConversationRepository` を実装する
    - ユーザーの JWT で Data API を呼び、所有者の確認は RLS に任せる
    - user と assistant の Message を 1 回の配列 INSERT で保存し、`client_message_id` の一意制約で再送信を冪等にする
    - 1 会話あたり 200 件の Message 上限を保存前に判定する
    - _Requirements: 4.1, 4.2, 4.5, 4.6, 4.11, 5.3_

  - [ ] 6.5 `RateLimitRepository` と `LoginAttemptRepository` を実装する
    - `service_role`（`createServerAdmin`）で `rate_limits` と `login_attempts` を読み書きし、`version` を使った条件付き更新で競合を防ぐ
    - メールアドレスは小文字化した SHA-256 で保存し、古い行は同じキーの次回の更新時に捨てる
    - _Requirements: 6.7, 8.10_

  - [ ] 6.6 `LlmClient` を実装する
    - OpenAI Chat Completions（`stream: true`）の実装とテスト用フェイクを作成する。`streamCompletion(messages, signal)` は `AsyncIterable<string>` を返し、`AbortSignal` に対応する
    - `finish_reason: content_filter` や拒否応答は、呼び出し側が `refused` として扱えるように区別する
    - _Requirements: 1.1, 2.1, 6.1, 6.6_

  - [ ]\* 6.7 Postgres 実装とインメモリ実装の一致を確認する統合テストを書く
    - `aws amplifygen3 local run` で起動したローカルのスタックに対して、`ConversationRepository` の同じ操作列が同じ結果になることを確認する
    - _Requirements: 4.1, 4.2, 4.5_

- [ ] 7. サーバー側ルート（Chat_API）を実装する
  - [ ] 7.1 共通処理を実装する
    - `createServerAuth` でセッション Cookie からユーザーを読み、取れない場合は `401` を返す。JWT の期限切れ（`401`）は `GET /auth/token` で再取得して 1 回だけ再試行する
    - リクエスト識別子の採番と、`formatErrorLog` を使ったエラーログ（Message 本文、パスワード、Cookie を含めない）を実装する
    - _Requirements: 5.6, 8.8, 8.9_

  - [ ] 7.2 会話の CRUD ルートを実装する
    - `GET/POST /api/conversations`、`GET/DELETE /api/conversations/{id}` を実装する
    - 他人の会話と存在しない会話は、どちらも行が返らないため、内容を含まない同じ `404` を返す
    - _Requirements: 3.4, 4.2, 4.3, 4.5, 4.11_

  - [ ]\* 7.3 他ユーザーの会話へのアクセス拒否のプロパティテストを書く（インメモリ実装）
    - **Property 10: 他ユーザーの会話へのアクセス拒否**
    - **Validates: Requirements 4.11**

  - [ ]\* 7.4 RLS の統合テストを書く
    - ローカルのスタックで 2 人のユーザーとしてサインインし、ユーザーの JWT による Data API 呼び出しで、一方が他方の会話を取得、更新、削除できないこと、未サインインでは取得できないことを確認する。`local db query` は RLS を迂回するため使わない
    - _Requirements: 4.11_

  - [ ] 7.5 メッセージ送信の SSE ルートを実装する
    - `POST /api/conversations/{id}/messages` で、本文の再検証、`rate_limits` を使った `checkRate`（超過時は `429` と `Retry-After`）、`buildContext`、`LlmClient` の呼び出しを行う
    - SSE の `delta` / `done` / `error`（`timeout`、`upstream_error`、`rate_limited`、`refused`、`save_failed`、`deadline`）を配信する
    - 最初の断片までの 30 秒のタイムアウトと、ストリーム全体の 55 秒の締め切りを `AbortController` で実装し、締め切りでは受信済みの内容を assistant の Message として保存して `deadline` を送る。`max_completion_tokens` を 55 秒に収まる値に設定する
    - 完了後に user と assistant の Message を 1 回の INSERT で保存する。予期しない例外は `500` を返す
    - _Requirements: 1.1, 2.1, 2.3, 3.1, 3.3, 4.1, 4.4, 4.6, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 6.6, 6.7_

  - [ ]\* 7.6 送信ルートの例示テストを書く
    - フェイクタイマーで 30 秒後の `timeout` と 55 秒後の `deadline`（受信済みが保存されること）、エラーコードごとの SSE 出力、保存失敗時の `save_failed`、セッションなしと期限切れでの `401` を確認する
    - フェイクの OpenAI サーバーを使い、SSE が順に配信されて `done` の後に保存される統合テストを 1 件含める
    - _Requirements: 1.1, 2.1, 4.6, 5.1, 5.2, 5.5, 8.8_

  - [ ] 7.7 サインインを代行するルートを実装する
    - `POST /api/auth/sign-in` で、メールアドレスのハッシュから `login_attempts` を読み、`recordLoginAttempt` でロック中かを判定する。ロック中は Amplify に問い合わせずに拒否する
    - ロック中でなければ `POST {backend}/auth/sign-in/email` を、`apikey` に公開可能キー、`origin` にバックエンド自身のオリジンを付けて呼び、成否を `recordLoginAttempt` に渡して保存する
    - 成功時は、バックエンドが返す値のある `session_token` Cookie を、デコードして HttpOnly、`Path=/`、`SameSite=Lax`、デプロイ時は `Secure` で設定する。Cookie の名前は応答から取る
    - プラットフォームの `429` では `retryAfter` を返し、ループで再試行しない
    - _Requirements: 6.9, 8.4, 8.5, 8.10_

  - [ ]\* 7.8 サインインルートの例示テストを書く
    - バックエンドのフェイクを使い、ロック中は Amplify を呼ばずに拒否すること、誤ったメールアドレスと誤ったパスワードで同じ応答になること、成功時の Cookie 属性、プラットフォームの `429` の扱いを確認する
    - _Requirements: 8.4, 8.5, 8.10_

- [ ] 8. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 9. Chat_UI（Next.js、React）を実装する
  - [ ] 9.1 認証画面と `AuthGate` を実装する
    - `SignInForm`（`/api/auth/sign-in` を呼ぶ）と `SignUpForm`（Amplify バックエンドのクライアント SDK を公開可能キーで初期化して `/auth/sign-up/email` を呼ぶ）を作成し、`validateSignUp` と `mapAuthError` を使う
    - 登録済みメールアドレスの表示、サインアウト（`POST /auth/sign-out`）、未認証や期限切れ時のサインイン画面への遷移、サインアウト時の全状態の破棄を実装する
    - _Requirements: 4.12, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.8, 8.9_

  - [ ] 9.2 API クライアントと `StreamClient` を実装する
    - セッション Cookie を使った API 呼び出しと、SSE の受信、`AbortController` による中止、`accumulateChunks` による連結を実装する
    - 再送信のため、送信ごとに `client_message_id` を生成する
    - _Requirements: 2.2, 2.4, 2.5, 5.3, 5.5, 6.9_

  - [ ] 9.3 会話画面のコンポーネントを実装する
    - `ConversationList`（新規作成、削除の確認ダイアログ）、`MessageList`（自動スクロール、コピー、生の HTML を使わないエスケープ表示）、`Composer`（文字数表示、`decideEnterKey`、`validateMessage`、送信中の無効化）、`AiDisclaimer` を作成する
    - エラーコードごとの表示と再送信、保存失敗時に会話表示を維持する処理を含める
    - 360px から 1920px で横スクロールが出ないよう、flex と `min-width: 0` を使う
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6, 3.4, 4.2, 4.3, 4.5, 4.6, 5.2, 5.3, 5.4, 6.4, 6.5, 6.6, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6_

  - [ ]\* 9.4 HTML エスケープのプロパティテストを書く
    - **Property 12: HTML のエスケープ**
    - **Validates: Requirements 6.4**

  - [ ] 9.5 ページに各コンポーネントを結線する
    - `AuthGate` の内側に会話一覧、メッセージ表示、入力欄、`StreamClient` を接続する
    - _Requirements: 1.1, 2.1, 4.1, 8.9_

  - [ ]\* 9.6 UI の例示テストを書く
    - 送信中の表示と送信ボタンの無効化、中止操作、保存失敗時の表示維持、サインアウト時の状態の破棄、免責表示、自動スクロール、コピー操作を確認する
    - _Requirements: 1.2, 1.3, 1.6, 2.4, 4.6, 4.12, 6.5, 7.5, 7.6_

- [ ] 10. セキュリティヘッダー、アクセスログ、バンドルの検査
  - [ ] 10.1 セキュリティヘッダーを設定する
    - `next.config` の `headers()` で、`Content-Security-Policy`（`connect-src` に `'self'` と `AMPLIFY_BACKEND_URL` のオリジンを含める）、`Strict-Transport-Security`、`X-Frame-Options: DENY`（または `frame-ancestors 'none'`）、`X-Content-Type-Options` を設定する
    - ミドルウェアは Cookie の転記とヘッダー付与のような軽い処理に限り、OpenAI 呼び出しを置かない
    - _Requirements: 6.3_

  - [ ] 10.2 アクセスログを有効にする
    - リクエストごとに、日時、メソッド、パス、ステータス、リクエスト識別子を記録する `lib/access-log.ts` を作成し、共通処理に組み込む。Message 本文、パスワード、セッション Cookie、公開可能キー以外のキーは記録しない
    - _Requirements: 5.6_

  - [ ]\* 10.3 セキュリティヘッダーのテストを書く
    - 応答に CSP（`connect-src` にバックエンドの URL を含む）、`Strict-Transport-Security`、`X-Frame-Options` または `frame-ancestors` があることを確認する
    - _Requirements: 6.3_

  - [ ] 10.4 ビルド成果物の秘密情報検査を作成する
    - `next build` の成果物（クライアントに配信される JS）に OpenAI API キーに該当する文字列がないこと、`NEXT_PUBLIC_*` に `OPENAI` を含む変数がないことを検査する `check:bundle` スクリプトとテストを作成する
    - _Requirements: 6.1, 6.2_

- [ ] 11. プレビュー環境向けのデプロイ手順を用意する
  - [ ] 11.1 `preview` 環境へのデプロイスクリプトと手順を作成する
    - `npm run build` の成功を確認してから、非本番の `preview` 環境にだけデプロイする `deploy:preview` スクリプトを作成する。このタスクではデプロイを実行しない
    - README に、本番へのデプロイ、データの削除、`local reset`、`--allow-destroy` はユーザーの明示的な承諾（yes）を得てから行うことを記載する。本番へデプロイするスクリプトは作成しない
    - _Requirements: 6.1, 6.3_

- [ ] 12. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- `*` 付きのタスクは任意であり、MVP を優先する場合は省略できる
- 各タスクは、要件の番号を参照して追跡できるようにしている
- プロパティテストは fast-check で `numRuns: 100` 以上とし、Property 3、5、7、10 は `ConversationRepository` のインメモリ実装を使う。Property 10 の最終的な強制は RLS が担うため、タスク 7.4 の統合テストで補う
- IaC の代わりに、`amplify.jsonc` とマイグレーションの検査（タスク 4.4、4.5、5.3）と、バンドルの検査（タスク 10.4）で構成を確認する
- デプロイは本ワークフローの対象外であり、タスク 11.1 は `preview` 環境向けのスクリプトと手順の作成に限る。本番へのデプロイとデータの削除は、ユーザーの明示的な承諾を得てから行う
- design.md の「未確定事項」は未解決であり、本計画では決定していない。実装前または実装中にユーザーの判断が必要である
  - 2.3 の 3 秒以内の最初の断片は、コールドスタート時に保証できない（要件を緩めるか、計測結果で判断するか）
  - 8.10 のロックアウトは、`/auth/sign-in/email` の直接呼び出しを防げない（通常の経路のみの保護として受け入れるか、要件を緩めるか、Gen 2 に切り替えるか）
  - 8.7 の 24 時間のセッションは、`updateAge` の動作が未確認であり、`local run` で検証する。延長される場合は、サーバー側で発行時刻を記録して強制する案がある
  - 応答全体を 55 秒で打ち切る扱いでよいか
  - `OPENAI_MODEL` の既定値は、実装時に公式ドキュメントで確認して決める
  - 利用者の Region とプランで Amplify Gen 3 と Aurora PostgreSQL が使えるかを、デプロイ前に確認する。支出上限による Access Denied にも注意する
  - `rate_limits` と `login_attempts` は、オーナー専用ポリシーを付けず、RLS 有効かつグラントなしで `service_role` だけがアクセスする例外でよいか

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["2.1", "2.4", "2.7", "2.9", "2.12", "2.15"] },
    {
      "id": 3,
      "tasks": [
        "2.2",
        "2.3",
        "2.5",
        "2.6",
        "2.8",
        "2.10",
        "2.11",
        "2.13",
        "2.14",
        "2.16",
        "2.17",
        "2.18",
        "2.19"
      ]
    },
    { "id": 4, "tasks": ["3"] },
    { "id": 5, "tasks": ["4.1", "4.3", "5.1", "5.2", "6.1", "6.6"] },
    { "id": 6, "tasks": ["4.2", "5.3", "6.2", "6.3", "6.5"] },
    { "id": 7, "tasks": ["4.4", "4.5", "6.4"] },
    { "id": 8, "tasks": ["6.7", "7.1"] },
    { "id": 9, "tasks": ["7.2", "7.5", "7.7"] },
    { "id": 10, "tasks": ["7.3", "7.4", "7.6", "7.8"] },
    { "id": 11, "tasks": ["8"] },
    { "id": 12, "tasks": ["9.1", "9.2"] },
    { "id": 13, "tasks": ["9.3"] },
    { "id": 14, "tasks": ["9.4", "9.5"] },
    { "id": 15, "tasks": ["9.6"] },
    { "id": 16, "tasks": ["10.1", "10.2"] },
    { "id": 17, "tasks": ["10.3", "10.4"] },
    { "id": 18, "tasks": ["11.1"] },
    { "id": 19, "tasks": ["12"] }
  ]
}
```
