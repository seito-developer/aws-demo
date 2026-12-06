# Implementation Plan: AI チャットボット

## Overview

design.md の構成（Amplify Gen 3、Next.js App Router、マネージド PostgreSQL と RLS、Amplify のサインインとメールコードの 2 段階認証、OpenAI を呼ぶサーバー側ルート）に沿って実装する。外部サービスに依存しない `packages/core` の純粋関数から始め、次に Postgres のマイグレーション（`user_security` と RLS を含む）、Amplify の設定とシークレット、`lib/` のアダプタ、`app/api` のサーバー側ルート（Chat_API と `/api/auth/*` の認証代行）、4 ページの UI とルートガード、セキュリティヘッダーとログ、ローカルでの 2 段階認証の確認、`preview` 向けのデプロイスクリプトと README の手順の順に結線する。各段階で前段の成果物を呼び出し、未使用のコードを残さない。

言語は TypeScript（Node.js 22）、テストは Vitest と fast-check とする。プロパティテストは `numRuns: 100` 以上とし、各テストに `Feature: ai-chatbot, Property {番号}: {プロパティ名}` のタグコメントを付ける。プロパティ番号は design.md の Correctness Properties（1〜22）に従う。AWS 上のリソースはプロジェクトに割り当てられた単一の Region に限り、Lambda@Edge、StackSets、リージョン間の機能は使わない。

認証に関する次の点は design.md で決定済みであり、本計画の前提とする。確認コードの有効期間は 3 分（プラットフォーム固定）、サインアップ時のメールアドレス確認はリンク方式（600 秒）、サインアップの応答は確認メールを送信した旨のみ、2 段階認証は初回サインイン時に登録する方式で、完了していない Session は RLS と Chat_API が Conversation の読み書きを拒否する、再送間隔とサインインのロックアウトは本アプリケーションの画面と `/api/auth/*` ルートだけで強制する、最初の断片までの 3 秒はウォームなインスタンスだけを対象にする、1 回の応答は 55 秒で打ち切る。

「（暫定）」と書かれたタスクは、design.md の「未確定事項」に依存する。判断または検証の結果が出るまでは design.md の既定案で実装し、結果によっては見直す。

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
    - 先頭 `k` 個の断片を連結する関数を実装する。中断時と 55 秒の締め切り時の表示内容にも使う
    - _Requirements: 1.4, 1.5, 2.2, 2.5, 2.6, 5.5_

  - [ ]\* 2.2 `validateMessage` のプロパティテストを書く
    - **Property 1: メッセージ検証**
    - **Validates: Requirements 1.4, 1.5**

  - [ ]\* 2.3 `accumulateChunks` のプロパティテストを書く
    - 任意の断片列と任意の中断位置を生成する
    - **Property 2: ストリーミング断片の連結**
    - **Validates: Requirements 2.2, 2.5, 2.6, 5.5**

  - [ ] 2.4 `buildContext` と `newConversationId` を実装する
    - 先頭に System_Prompt を置き、履歴の新しい側から入力上限に収まる範囲を取る（`countTokens` は注入式。本番は `js-tiktoken`）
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
    - `recordLoginAttempt` は 10 分間に 5 回連続の失敗で 15 分間拒否し、成功で失敗履歴をクリアする。数えるのはパスワード手順だけで、確認コードの誤入力は含めない
    - 現在時刻は引数で受け取り、状態の読み書きは呼び出し側が行う。強制は本アプリケーションの認証経路に限る
    - _Requirements: 6.7, 8.23_

  - [ ]\* 2.13 `checkRate` のプロパティテストを書く
    - **Property 13: レート制限**
    - **Validates: Requirements 6.7**

  - [ ]\* 2.14 `recordLoginAttempt` のプロパティテストを書く
    - **Property 17: ログイン失敗によるロックアウト**
    - **Validates: Requirements 8.23**

  - [ ] 2.15 `validateSignUp` と `validatePasswordChange` を実装する
    - `validateSignUp` はメールアドレスの形式と 8 文字以上のパスワードを検査し、`invalid_email` と `password_too_short` を返す
    - `validatePasswordChange` は現在のパスワードが空でないことと、新しいパスワードが 8 文字以上であることを検査し、`current_required` と `password_too_short` を返す
    - _Requirements: 8.1, 8.6, 10.3, 10.5_

  - [ ]\* 2.16 `validateSignUp` のプロパティテストを書く
    - **Property 15: サインアップ入力の検証**
    - **Validates: Requirements 8.1, 8.6**

  - [ ]\* 2.17 `validatePasswordChange` のプロパティテストを書く
    - **Property 21: パスワード変更の入力検証**
    - **Validates: Requirements 10.3, 10.5**

  - [ ] 2.18 認証の定数と `evaluateResend` を実装する
    - `VERIFICATION_CODE_TTL_SECONDS = 180`、`VERIFICATION_LINK_TTL_SECONDS = 600`、`SECOND_STEP_MAX_WRONG_CODES = 5`、`RESEND_COOLDOWN_MS = 60000` を `core` の定数として定義する。有効期間と誤入力の上限の強制は Auth_Service が行い、定数は表示と判定にだけ使う
    - `evaluateResend` は、最終送信時刻が未送信、または 60,000 ミリ秒以上経過していれば `allowed: true` を返す。経過が 60,000 ミリ秒未満なら `allowed: false` と `remainingSeconds = ceil((60000 - 経過) / 1000)` を返す。現在時刻は引数で受け取る
    - _Requirements: 8.2, 8.3, 8.12, 8.14, 8.15, 8.16_

  - [ ]\* 2.19 `evaluateResend` のプロパティテストを書く
    - 境界値（差が 59,999、60,000、60,001 ミリ秒）と未送信を生成する
    - **Property 19: 確認コードの再送間隔**
    - **Validates: Requirements 8.15, 8.16**

  - [ ] 2.20 `mapAuthError` と `mapSecondStepError` を実装する（暫定）
    - `mapAuthError` は、ユーザー不在とパスワード誤りを含む資格情報の失敗に同一の文言を返し、`LOCKED` はロックされた旨だけを返す
    - `mapSecondStepError` は `INVALID_CODE`、`OTP_HAS_EXPIRED`、`TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE`、`ACCOUNT_TEMPORARILY_LOCKED`、`INVALID_TWO_FACTOR_COOKIE` を、`message`、`restartSignIn`、`canResend` に対応づける。有効期限切れの文言は 3 分を前提にする
    - 暫定: エラーコードの正確な名前は `local run` で確認する（未確定事項 6）
    - _Requirements: 8.11, 8.12, 8.14, 8.17_

  - [ ]\* 2.21 `mapAuthError` のプロパティテストを書く
    - **Property 16: 認証エラーの文言**
    - **Validates: Requirements 8.17**

  - [ ]\* 2.22 `mapSecondStepError` のユニットテストを書く
    - 5 つのコードごとに表示と `restartSignIn`、`canResend` を確認する。回数超過とクッキー失効は `restartSignIn` が真で `canResend` が偽である
    - _Requirements: 8.11, 8.12, 8.14_

  - [ ] 2.23 `formatErrorLog` と `decideEnterKey` を実装する
    - `formatErrorLog` は `context` から、キーが `content`、`password`、`token`、`authorization`、`cookie`、`apikey`、`code`、`otp`、`verificationcode`、`verificationlink`、`twofactor`、`ticket`、`session` に一致する値（大文字小文字を区別しない）を除去し、発生日時、エラー種別、リクエスト識別子を出力する
    - `decideEnterKey` は `isComposing` が真なら `none`、Enter のみなら `send`、Shift+Enter なら `newline`、それ以外は `none` を返す
    - _Requirements: 5.6, 7.2, 7.3, 7.4_

  - [ ]\* 2.24 `formatErrorLog` のプロパティテストを書く
    - Message 本文、パスワード、Verification_Code、Verification_Link のトークン、2 段階認証の Cookie、Session_Token の値を含む `context` を生成する
    - **Property 11: ログに機微情報を含めない**
    - **Validates: Requirements 5.6**

  - [ ]\* 2.25 `decideEnterKey` のプロパティテストを書く
    - **Property 14: Enter キーの判定**
    - **Validates: Requirements 7.2, 7.3, 7.4**

  - [ ] 2.26 `decideRoute` を実装する
    - `/login` を唯一の公開ルートとし、`anonymous` かつ `/login` 以外は `/login` へ、`authenticated` かつ `/login` は `/chat` へのリダイレクトを返す。それ以外は `render` を返す
    - `/` は認証済みなら `/chat`、そうでなければ `/login` へのリダイレクトになる
    - _Requirements: 8.22, 9.5, 9.6_

  - [ ]\* 2.27 `decideRoute` のプロパティテストを書く
    - 任意のパス名（クエリ文字列、末尾のスラッシュ、`/login` に似たパスを含む）を生成する
    - **Property 18: ルートガード**
    - **Validates: Requirements 8.22, 9.5, 9.6**

  - [ ] 2.28 `sealTicket` と `openTicket` を実装する
    - `node:crypto` の AES-256-GCM で `TicketPayload`（`kind`、`emailHash`、`pendingSession`、`twoFactorCookies`）を暗号化・認証する。IV は注入式、発行時刻と有効期限をペイロードに含める
    - 改ざんと鍵違いは `invalid`、期限切れは `expired` で拒否する
    - _Requirements: 8.7, 8.8_

  - [ ]\* 2.29 `sealTicket` と `openTicket` のプロパティテストを書く
    - ラウンドトリップ、期限切れ、1 バイト以上の改変、異なる鍵、封入文字列にセッション値と Cookie 値が平文で現れないことを確認する
    - **Property 20: ticket の封入と開封**
    - **Validates: Requirements 8.7, 8.8**

  - [ ] 2.30 `publicNotice` を実装する
    - 種別（`sign_up`、`verification_email_resend`、`second_step_resend`）ごとに、`registered` の値に依存しない同一の状態コード（200）と文言を返す
    - サインアップの文言は、確認メールを送信した旨のみとし、登録済みであること、またはメールアドレスが使用できないことを示さない
    - _Requirements: 8.5, 8.18_

  - [ ]\* 2.31 `publicNotice` のプロパティテストを書く
    - 登録済みと未登録の両方を生成し、状態コードと文言が同一であることを確認する
    - **Property 22: 登録の有無を明かさない応答**
    - **Validates: Requirements 8.5, 8.18**

  - [ ] 2.32 `packages/core/src/index.ts` でエクスポートをまとめる
    - 2.1〜2.30 の公開関数、型、定数を再エクスポートし、`app/` と `lib/` から `core` を参照できるようにする
    - _Requirements: 1.4, 4.7, 8.22_

- [ ] 3. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 4. Postgres のマイグレーションを作成する
  - [ ] 4.1 `migrations/0001_user_security.sql` を作成する
    - `user_security`（`user_id text primary key`、`second_step_enrolled boolean not null default false`、`updated_at`）を作成し、`authenticated` には SELECT だけをグラントする
    - `enable row level security` と、自分の行だけを読める SELECT ポリシー（`(select auth.uid()) = user_id`）を書く。INSERT、UPDATE、DELETE はグラントせず、`service_role` だけが書く。`anon` には何も付与しない
    - _Requirements: 8.7, 8.10_

  - [ ] 4.2 `migrations/0002_conversations.sql` を作成する
    - `conversations` テーブル（`id`、`owner_id text not null default auth.uid()`、`title`、`created_at`、`updated_at`）と `(owner_id, updated_at desc)` のインデックスを作成する
    - `authenticated` へのグラント、`enable row level security`、select、insert、update（`USING` と `WITH CHECK`）、delete のオーナー専用ポリシーを同じファイルに書く。ポリシーは `(select auth.uid())` を使い、`update` の `with check` を除くすべてに `user_security.second_step_enrolled` が真であることを `exists` で求める。`anon` には何も付与しない
    - _Requirements: 4.1, 4.2, 4.11, 8.10_

  - [ ] 4.3 `migrations/0003_messages.sql` を作成する
    - `messages` テーブル（`conversation_id` の `on delete cascade`、`owner_id`、`role` の check、`content`、`client_message_id`、`created_at`、`unique (conversation_id, client_message_id)`）を作成する
    - グラント、RLS、操作ごとのオーナー専用ポリシー（`(select auth.uid())` と `second_step_enrolled` の条件）を書く。insert の `with check` で、参照先の会話が自分のものであることを `exists` で確かめる
    - INSERT 後に `conversations.updated_at` を更新する `SECURITY INVOKER` のトリガーを作成する
    - _Requirements: 4.1, 4.3, 4.4, 4.11, 5.3, 8.10_

  - [ ] 4.4 `migrations/0004_server_tables.sql` を作成する（暫定）
    - サーバー専用テーブル `rate_limits`（`user_id`、`timestamps bigint[]`、`version`）、`login_attempts`（`email_hash`、`failures bigint[]`、`locked_until`、`version`）、`second_step_sends`（`email_hash`、`last_sent_at`）を作成する
    - 3 つとも `enable row level security` を書き、`anon` と `authenticated` へのグラントとポリシーは付けない。`service_role` だけが触れる
    - 暫定: 「オーナー専用ポリシーを付けない」この例外でよいかは未確定事項 5
    - _Requirements: 6.7, 8.15, 8.16, 8.23_

  - [ ]\* 4.5 マイグレーションの構成を検査するテストを書く
    - `conversations` と `messages` にグラント、RLS、操作ごとのオーナー専用ポリシー、`(select auth.uid())`、`user_security.second_step_enrolled` の条件があることを確認する
    - `user_security` へのグラントが `authenticated` の SELECT だけであること、サーバー専用テーブルに `anon` と `authenticated` へのグラントとポリシーがないことを確認する
    - どのファイルにも `USING (true)`、`SECURITY DEFINER`、`disable row level security` がないことを確認する
    - _Requirements: 4.11, 6.7, 8.10, 8.23_

  - [ ] 4.6 マイグレーションの lint を実行する npm スクリプトを追加する
    - `aws amplifygen3 local db lint --level error --fail-on error` を実行する `check:migrations` スクリプトを `package.json` に追加する
    - _Requirements: 4.11_

- [ ] 5. Amplify の設定とシークレットを用意する
  - [ ] 5.1 `amplify.jsonc` に `backend.auth` を設定する（暫定）
    - `emailAndPassword` を `enabled: true`、`minPasswordLength: 8`、`requireEmailVerification: true` にし、`emailVerification.expiresIn` を 600 にする
    - `plugins.twoFactor` を `enabled: true`、`otp.enabled: true` にする。`magicLink` と `emailOtp` のプラグインは有効にしない
    - `session.expiresIn` を 86400、`session.updateAge` を 31536000 にする。`trustedOrigins` には、Amplify がホストしないオリジンだけを列挙し、`"*"` は使わない
    - 暫定: `updateAge` が `expiresIn` より長い場合にセッションが延長されないかは未確認（未確定事項 1。タスク 12.2 で検証する）
    - _Requirements: 8.1, 8.2, 8.3, 8.6, 8.7, 8.8, 8.20_

  - [ ] 5.2 サーバー側の設定モジュールとシークレットの手順を用意する（暫定）
    - `lib/config.ts` で、`OPENAI_API_KEY` と `TICKET_SEAL_KEY`（Amplify のシークレット）、`OPENAI_MODEL`、`System_Prompt`（環境変数で差し替え可能な既定値付き）、`AMPLIFY_BACKEND_URL`、`AMPLIFY_BACKEND_PUBLISHABLE_KEY` をサーバー側だけで読む。`NEXT_PUBLIC_*` には置かない
    - README に `aws amplifygen3 var set OPENAI_API_KEY --secret` と `TICKET_SEAL_KEY` の登録手順、ローカルでは `.secrets/` を使うことを記載する
    - 暫定: `OPENAI_MODEL` の既定値は、実装時に OpenAI の公式ドキュメントで確認して決める（未確定事項 3）
    - _Requirements: 6.1, 6.2_

  - [ ]\* 5.3 `amplify.jsonc` の構成を検査するテストを書く
    - `emailAndPassword.enabled` と `requireEmailVerification` が真、`emailVerification.expiresIn` が 600、`plugins.twoFactor.enabled` と `plugins.twoFactor.otp.enabled` が真、`plugins` に `magicLink` と `emailOtp` が有効な形で含まれないことを確認する
    - `session.expiresIn` が 86400 で `session.updateAge` が `expiresIn` 以上であること、`trustedOrigins` に `"*"` がないこと、リポジトリ内に Lambda@Edge、StackSets、リージョン間の機能を使う記述がないことを確認する
    - _Requirements: 8.1, 8.2, 8.20_

- [ ] 6. `lib/` のアダプタを実装する
  - [ ] 6.1 `ConversationRepository` のインターフェースとインメモリ実装を作成する
    - `list(ownerId)`、`get(ownerId, id)`、`put(conversation)`、`delete(ownerId, id)` を定義する。`get` と `delete` は `ownerId` を必須にする
    - _Requirements: 4.1, 4.2, 4.5, 4.11_

  - [ ]\* 6.2 一覧の所有者分離と並び順のプロパティテストを書く（インメモリ実装）
    - **Property 5: 一覧の所有者分離と並び順**
    - **Validates: Requirements 4.1, 4.2**

  - [ ]\* 6.3 会話削除のプロパティテストを書く（インメモリ実装）
    - **Property 7: 会話の削除**
    - **Validates: Requirements 4.5**

  - [ ] 6.4 Postgres（Data API）の `ConversationRepository` を実装する
    - ユーザーの JWT で Data API を呼び、所有者と 2 段階認証の完了の確認は RLS に任せる
    - user と assistant の Message を 1 回の配列 INSERT で保存し、`client_message_id` の一意制約で再送信を冪等にする
    - 1 会話あたり 200 件の Message 上限を保存前に判定する
    - _Requirements: 4.1, 4.2, 4.5, 4.6, 4.11, 5.3, 8.10_

  - [ ] 6.5 `RateLimitRepository` と `LoginAttemptRepository` を実装する
    - `service_role`（`createServerAdmin`）で `rate_limits` と `login_attempts` を読み書きし、`version` を使った条件付き更新で競合を防ぐ
    - メールアドレスは小文字化した SHA-256 で保存し、古い行は同じキーの次回の更新時に捨てる
    - _Requirements: 6.7, 8.23_

  - [ ] 6.6 `SecondStepSendRepository` と `UserSecurityRepository` を実装する
    - `second_step_sends` に確認コードの最終送信時刻を、`user_security.second_step_enrolled` を `service_role` で冪等に書く
    - _Requirements: 8.7, 8.9, 8.15, 8.16_

  - [ ] 6.7 `LlmClient` を実装する
    - OpenAI Chat Completions（`stream: true`）の実装とテスト用フェイクを作成する。`streamCompletion(messages, signal)` は `AsyncIterable<string>` を返し、`AbortSignal` に対応する
    - `finish_reason: content_filter` や拒否応答を、呼び出し側が `refused` として扱えるように区別する
    - _Requirements: 1.1, 2.1, 6.1, 6.6_

  - [ ] 6.8 `AuthBackendClient` とテスト用フェイクを実装する
    - `signUp`、`signInEmail`、`sendOtp`、`verifyOtp`、`resendVerificationEmail`、`signOut`、`changePassword`、`getToken` を包む。各呼び出しに公開可能キー（`apikey`）とバックエンド自身のオリジンの `Origin` を付ける
    - 応答の `Set-Cookie` を名前のまま取り出して返す（Cookie 名は固定で書かない）。`trustDevice` と `revokeOtherSessions` は渡さない
    - _Requirements: 8.1, 8.7, 8.8, 10.3_

  - [ ]\* 6.9 Postgres 実装とインメモリ実装の一致を確認する統合テストを書く
    - `aws amplifygen3 local run` で起動したローカルのスタックに対して、`ConversationRepository` の同じ操作列が同じ結果になることを確認する
    - _Requirements: 4.1, 4.2, 4.5_

- [ ] 7. サーバー側ルート（Chat_API）を実装する
  - [ ] 7.1 保護パスの共通処理を実装する
    - `createServerAuth` でセッション Cookie からユーザーを読み、取れない場合は `401` を返す。JWT の期限切れは `GET /auth/token` で再取得して 1 回だけ再試行する
    - 2 段階認証が完了していないユーザー（`user_security` の行が返らない）は `401`（`second_step_required`）を返す
    - リクエスト識別子の採番と、`formatErrorLog` を使ったエラーログ（Message 本文、パスワード、Verification_Code、Verification_Link のトークン、2 段階認証の Cookie、`ticket`、Session_Token を含めない）を実装する
    - _Requirements: 5.6, 8.10, 8.21, 8.22_

  - [ ] 7.2 会話の CRUD ルートを実装する
    - `GET/POST /api/conversations`、`GET/DELETE /api/conversations/{id}` を実装する
    - 他人の会話と存在しない会話は、どちらも行が返らないため、内容を含まない同じ `404` を返す
    - _Requirements: 3.4, 4.2, 4.3, 4.5, 4.11_

  - [ ]\* 7.3 他ユーザーの会話へのアクセス拒否のプロパティテストを書く（インメモリ実装）
    - **Property 10: 他ユーザーの会話へのアクセス拒否**
    - **Validates: Requirements 4.11**

  - [ ] 7.4 メッセージ送信の SSE ルートを実装する
    - `POST /api/conversations/{id}/messages` で、本文の再検証、`rate_limits` を使った `checkRate`（超過時は `429` と `Retry-After`）、`buildContext`、`LlmClient` の呼び出しを行う
    - SSE の `delta` / `done` / `error`（`timeout`、`upstream_error`、`rate_limited`、`refused`、`save_failed`、`deadline`）を配信する
    - 最初の断片までの 30 秒のタイムアウトと、ストリーム全体の 55 秒の締め切りを `AbortController` で別々に実装する。締め切りでは受信済みの内容を assistant の Message として保存して `deadline` を送る。`max_completion_tokens` を 55 秒に収まる値に設定する
    - 完了後に user と assistant の Message を 1 回の INSERT で保存する。予期しない例外は `500` を返す
    - _Requirements: 1.1, 2.1, 2.3, 2.6, 3.1, 3.3, 4.1, 4.4, 4.6, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 6.6, 6.7_

  - [ ]\* 7.5 送信ルートの例示テストと統合テストを書く
    - フェイクタイマーで 30 秒後の `timeout` と、開始から 55 秒後の `deadline`（受信済みが保存されること）を別々に確認する
    - エラーコードごとの SSE 出力、保存失敗時の `save_failed`、セッションなしと期限切れでの `401`、2 段階認証が未完了のセッションでの `401`（`second_step_required`）を確認する
    - フェイクの OpenAI サーバーを使い、SSE が順に配信されて `done` の後に保存される統合テストを 1 件含める
    - _Requirements: 1.1, 2.1, 2.6, 4.6, 5.1, 5.2, 5.5, 8.10, 8.21_

- [ ] 8. 認証代行ルート（`/api/auth/*`）を実装する
  - [ ] 8.1 ticket Cookie とセッション Cookie のヘルパーを実装する
    - `sealTicket` と `openTicket` で、HttpOnly、`Secure`、`SameSite=Lax`、`Path=/api/auth`、有効期間 10 分の `ticket` Cookie を設定、読み取り、削除する関数を作成する
    - バックエンドが返す値のある `session_token` Cookie を、デコードして HttpOnly、`Path=/`、`SameSite=Lax`、デプロイ時は `Secure` で設定する関数を作成する。Cookie の名前は応答から取る
    - _Requirements: 6.9, 8.7, 8.8_

  - [ ] 8.2 サインアップと確認メール再送のルートを実装する（暫定）
    - `POST /api/auth/sign-up` は `validateSignUp` で検査し、`signUp` を呼ぶ。`name` はメールアドレスのローカル部から補い、`callbackURL` に `/login?verified=1` を渡す
    - 応答は `publicNotice` で、登録の有無にかかわらず確認メールを送信した旨のみを返す。`POST /api/auth/verification-email` も同様に同一の応答を返す
    - 暫定: 期限切れの確認リンクを開いたときの遷移先とパラメータは `local run` で確認する（未確定事項 6）
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6_

  - [ ] 8.3 サインインのルートを実装する（暫定）
    - `POST /api/auth/sign-in` は、メールアドレスのハッシュから `login_attempts` を読み、`recordLoginAttempt` でロック中を判定し、ロック中は Amplify に問い合わせずに拒否する
    - `signInEmail` を呼び、パスワードの失敗は失敗として、通過は成功として記録する。確認コードの誤入力は失敗回数に含めない。失敗は `mapAuthError` で同一の文言にする
    - 応答が `twoFactorRedirect` なら、2 段階認証の Cookie 一式を `ticket`（`kind: "second_step"`）に封入する。セッションが返った初回は、そのセッション Cookie をブラウザに設定せず `ticket`（`kind: "enrollment"`）に暗号化して封入する。どちらも `sendOtp` で確認コードを送り、送信時刻を `second_step_sends` に記録する。`trustDevice` は渡さない
    - 応答は 2 段階認証が登録済みかを区別しない同一の内容にする。プラットフォームの `429` は `retryAfter` を返し、ループで再試行しない。未確認のアドレスは `EMAIL_NOT_VERIFIED` として、セッションを発行せず確認メールの再送と確認が必要な旨を返す
    - 暫定: `twoFactorRedirect` と 2 段階認証の Cookie の受け渡し、`EMAIL_NOT_VERIFIED` の挙動は、ドキュメントどおりか `local run` で確認する（未確定事項 6）
    - _Requirements: 8.4, 8.7, 8.8, 8.17, 8.23_

  - [ ] 8.4 確認コード検証のルートを実装する（暫定）
    - `POST /api/auth/second-step/verify` は `ticket` を `openTicket` で開き、改ざんと期限切れは最初からやり直す旨を返して `ticket` を消す
    - `kind` に応じて、封入した 2 段階認証の Cookie またはセッション Cookie を付けて `verifyOtp` を呼ぶ。成功したらセッション Cookie を設定し、`ticket` を消し、`user_security.second_step_enrolled` を真にする
    - 失敗は `mapSecondStepError` で表示を決め、回数超過では `ticket` を消す
    - 暫定: `verify-otp` のエラーコードと挙動は `local run` で確認する（未確定事項 6）
    - _Requirements: 8.7, 8.8, 8.9, 8.10, 8.11, 8.12, 8.13, 8.14_

  - [ ] 8.5 確認コード再送のルートを実装する（暫定）
    - `POST /api/auth/second-step/resend` は `ticket` を開き、`second_step_sends` の最終送信時刻を `evaluateResend` に渡す。許可されない場合は送信せず、残り秒数を返す
    - 許可された場合は、`kind` に応じた Cookie を付けて `sendOtp` を呼び、送信時刻を更新する。`ticket` がない要求も、`publicNotice` で登録の有無を明かさない同一の応答にする
    - 暫定: 新しいコードの送信で直前のコードが無効になるかは未確認（未確定事項 2）。再送間隔は本アプリケーションの認証経路だけで強制する
    - _Requirements: 8.15, 8.16, 8.18_

  - [ ] 8.6 サインアウトとパスワード変更のルートを実装する（暫定）
    - `POST /api/auth/sign-out` は `signOut` を呼び、セッション Cookie を消す
    - `POST /api/auth/password` は `validatePasswordChange` で検査し、`changePassword` を呼ぶ。現在のパスワードの誤りは変更せずその旨を返す。成功は変更が完了した旨を返す。他の Session の無効化と確認コードは要求しない
    - 保護パスの共通処理（7.1）を使い、パスワードと Cookie をログに出さない
    - 暫定: パスワード変更のエラーコードの正確な名前は `local run` で確認する（未確定事項 6）
    - _Requirements: 8.19, 10.2, 10.3, 10.4, 10.5_

  - [ ]\* 8.7 サインインと確認コードのルートの例示テストを書く
    - `AuthBackendClient` のフェイクで、ロック中に Amplify を呼ばないこと、誤ったメールアドレスと誤ったパスワードで同じ応答になること、確認コードの失敗が失敗回数に数えられないことを確認する
    - `twoFactorRedirect` のときもセッションが返ったときも、セッション Cookie をブラウザに設定せず `ticket` だけを設定すること、成功後にだけセッション Cookie を設定すること、`trustDevice` を渡さないことを確認する
    - 直前の送信から 60 秒以上で `sendOtp` を呼び、60 秒未満では呼ばず残り秒数を返すこと、`ticket` の改ざんと期限切れで最初からやり直す旨を返すこと、プラットフォームの `429` の扱いを確認する
    - _Requirements: 8.7, 8.8, 8.9, 8.11, 8.12, 8.13, 8.14, 8.15, 8.16, 8.17, 8.23_

  - [ ]\* 8.8 サインアップ、サインアウト、パスワード変更のルートの例示テストを書く
    - サインアップのルートが `signUp` を呼ぶこと、登録済みと未登録のアドレスで応答が同一で確認メールを送信した旨のみを返すこと、確認メール再送と `ticket` のない確認コード再送の応答が同一であることを確認する
    - 未確認のアドレスのサインインでセッションを発行せず、確認メールを再送することを確認する
    - サインアウトで `signOut` が呼ばれ Cookie が消えること、パスワード変更の成功、現在のパスワードの誤り、8 文字未満の新しいパスワードで表示が変わることを確認する
    - _Requirements: 8.1, 8.4, 8.5, 8.18, 8.19, 10.2, 10.3, 10.4, 10.5_

- [ ] 9. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 10. Chat_UI の 4 ページとルートガードを実装する
  - [ ] 10.1 Next.js ミドルウェアでルートガードを実装する
    - セッション Cookie の有無だけから `anonymous` または `authenticated` を決め、`decideRoute` で `/login` 以外を `/login` へ、サインイン済みの `/login` を `/chat` へ即時にリダイレクトする。`/` も同様に処理する
    - ミドルウェアは約 10 秒で打ち切られるため、Cookie の有無の判定だけにし、OpenAI 呼び出しを置かない
    - _Requirements: 8.22, 9.5, 9.6_

  - [ ] 10.2 API クライアントと `StreamClient` を実装する
    - セッション Cookie を使った API 呼び出しと、SSE の受信、`AbortController` による中止、`accumulateChunks` による連結を実装する
    - 再送信のため、送信ごとに `client_message_id` を生成する。`401` を受けたら Auth_Page へ遷移し、保持している状態を破棄する
    - _Requirements: 2.2, 2.4, 2.5, 2.6, 4.12, 5.3, 5.5, 6.9, 8.21_

  - [ ] 10.3 `(app)` の共通レイアウトとナビゲーションを実装する
    - `(app)/layout` のサーバーコンポーネントで、`getUser()` と `user_security.second_step_enrolled` の読み取りの両方が真の場合だけ `authenticated` として `decideRoute` を再評価する。2 段階認証が未完了なら `anonymous` として扱い、セッションを破棄して `/login` を表示する。保護されたページの本文は `render` の決定が出る前に生成しない
    - `AppNav` を作成し、Chat_Page、Session_List_Page、Settings_Page に他の 2 ページへのリンクを常に表示する
    - _Requirements: 8.10, 8.22, 9.3, 9.4_

  - [ ] 10.4 Auth_Page（`/login`）を実装する
    - `(public)/login` で、認証済みの場合は `decideRoute` により `/chat` へリダイレクトする
    - `SignUpForm`、`SignInForm`、`VerificationCodeForm`（入力欄、再送ボタンと残り秒数）、`AuthMessage` を作成し、`/api/auth/*` だけを呼ぶ。`validateSignUp`、`mapAuthError`、`mapSecondStepError`、`VERIFICATION_CODE_TTL_SECONDS` を使う
    - サインアップ後は確認メールを送信した旨のみを表示する。`/login?verified=1` に確認完了の表示を出し、期限切れのリンクでは有効期限切れと確認メールの再送の操作を表示する。コードの有効期間は 3 分であることを案内する
    - 成功後は `/chat` へ遷移し、回数超過と ticket の失効はサインインの最初に戻す。再送間隔内は残り秒数を表示する
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.11, 8.12, 8.14, 8.16, 8.17, 9.2, 9.5, 9.6_

  - [ ] 10.5 Chat_Page（`/chat`、`/chat/{conversationId}`）を実装する
    - `MessageList`（自動スクロール、コピー、生の HTML を使わないエスケープ表示）、`Composer`（文字数表示、`decideEnterKey`、`validateMessage`、送信中の無効化）、`AiDisclaimer` を作成し、`StreamClient` を接続する
    - 「新しい会話」で `/chat` を開き、既存の Conversation の全 Message を送信日時の順に表示する。エラーコードごとの表示（`deadline` では、制限時間により応答が途中で打ち切られた旨を表示し、受信済みを残す）と再送信、保存失敗時に会話表示を維持する処理を含める
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 2.1, 2.4, 2.6, 3.4, 4.3, 4.6, 5.2, 5.3, 5.4, 5.5, 6.4, 6.5, 6.6, 7.2, 7.3, 7.4, 7.5, 7.6_

  - [ ] 10.6 Session_List_Page（`/conversations`）を実装する
    - `ConversationList` で、認証ユーザーの Conversation を更新日時の降順に表示し、行を選ぶと `/chat/{conversationId}` へ遷移する
    - `DeleteConfirmDialog` で削除を確認し、削除後に一覧から除く。サインアウト時はクライアント状態を空にする
    - _Requirements: 4.2, 4.3, 4.5, 4.12, 9.3, 9.4_

  - [ ] 10.7 Settings_Page（`/settings`）を実装する
    - サーバーコンポーネントで `getUser()` から取得したメールアドレスを表示する
    - `SignOutButton`（`/api/auth/sign-out` を呼び、`/login` へ遷移）と `ChangePasswordForm`（現在のパスワードと新しいパスワードを `type="password"` で伏せ字入力し、`validatePasswordChange` で検査して `/api/auth/password` を呼ぶ）を作成する。パスワードの値は送信後に破棄する
    - _Requirements: 8.19, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6_

  - [ ]\* 10.8 HTML エスケープのプロパティテストを書く
    - **Property 12: HTML のエスケープ**
    - **Validates: Requirements 6.4**

  - [ ]\* 10.9 UI の例示テストを書く
    - 送信中の表示と送信ボタンの無効化、中止操作、保存失敗時の表示維持、`deadline` 時の表示、免責表示、自動スクロール、コピー操作を確認する
    - サインイン成功後に Chat_Page を表示すること、3 ページに他の 2 ページへのリンクがあること、未認証で `/login` 以外を開くと Auth_Page になること、Settings_Page のメールアドレス表示と伏せ字入力、サインアウト時の状態の破棄を確認する
    - 360px と 1920px の画面幅で、4 ページとも横スクロールが出ないことを確認する
    - _Requirements: 1.2, 1.3, 1.6, 2.4, 2.6, 4.6, 4.12, 6.5, 7.1, 7.5, 7.6, 8.19, 9.2, 9.3, 9.4, 9.5, 10.1, 10.6_

- [ ] 11. セキュリティヘッダー、アクセスログ、バンドルの検査
  - [ ] 11.1 セキュリティヘッダーを設定する
    - `next.config` の `headers()` で、`Content-Security-Policy`（`connect-src` は `'self'` だけ。ブラウザは Amplify のバックエンドを直接呼ばない）、`Strict-Transport-Security`、`X-Frame-Options: DENY`（または `frame-ancestors 'none'`）、`X-Content-Type-Options` を設定する
    - _Requirements: 6.3_

  - [ ] 11.2 アクセスログを有効にする
    - リクエストごとに、日時、メソッド、パス、ステータス、リクエスト識別子を記録する `lib/access-log.ts` を作成し、7.1 の共通処理と `/api/auth/*` に組み込む。Message 本文、パスワード、Verification_Code、Verification_Link のトークン、2 段階認証の状態を保持する Cookie、`ticket` Cookie、Session_Token、リクエストボディ、`Set-Cookie` と `Cookie` ヘッダーは記録しない
    - _Requirements: 5.6_

  - [ ]\* 11.3 セキュリティヘッダーのテストを書く
    - 応答に CSP（`connect-src` が `'self'` だけ）、`Strict-Transport-Security`、`X-Frame-Options` または `frame-ancestors` があることを確認する
    - _Requirements: 6.3_

  - [ ] 11.4 ビルド成果物の秘密情報検査を作成する
    - `next build` の成果物（クライアントに配信される JS）に OpenAI API キーとシール鍵に該当する文字列がないこと、`NEXT_PUBLIC_*` に `OPENAI` または `SEAL` を含む変数がないこと、ブラウザのコードに `/auth` への直接の呼び出しがないことを検査する `check:bundle` スクリプトとテストを作成する
    - _Requirements: 6.1, 6.2, 6.9_

- [ ] 12. ローカルでの 2 段階認証とセッションの確認
  - [ ] 12.1 2 段階認証の迂回がないことと、プラットフォームの挙動を確認する統合テストを書く（暫定）
    - `aws amplifygen3 local run` と Mailpit の API を使い、サインアップからメールアドレス確認のリンク、サインイン、Mailpit の確認コードの入力、Chat_Page の会話取得までの通しを自動で確認する
    - 確認コードを入力せずにパスワードだけでサインインした場合に、使えるセッションが得られないことを確認する。登録済みのユーザーで `/auth/sign-in/email` を直接呼ぶと `twoFactorRedirect` になりセッションが返らないこと、登録前のユーザーで直接呼んで得たセッションの JWT では Data API が会話の行を返さず、Chat_API が `401`（`second_step_required`）を返すことを確認する
    - 確認コードの 3 分失効、6 回目の入力の拒否、使用済みコードの再利用拒否、10 回の誤入力でのロックを実測し、結果をテストの出力に記録する。`sendOtp` を続けて呼んだときに直前のコードが無効になるか（未確定事項 2）、`send-otp` と `verify-otp`、`EMAIL_NOT_VERIFIED`、期限切れ確認リンクの遷移先、パスワード変更のエラーコードの実際の挙動（未確定事項 6）も記録する。差があれば `AuthBackendClient` とエラー対応表を修正する
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.7, 8.8, 8.9, 8.10, 8.11, 8.12, 8.13, 8.14, 8.15_

  - [ ] 12.2 24 時間のセッション設定の動作を確認する統合テストを書く（暫定）
    - 確認用に `session.expiresIn` を短い値（例: 60 秒）にしたローカル専用の設定で `local run` を起動し、`updateAge` を `expiresIn` より長くしても、発行から `expiresIn` で失効し、使い続けても延長されないことを確認する。本番用の `amplify.jsonc` は変更しない
    - 失効後は Chat_API が `401` を返し、Chat_UI が Auth_Page を表示することを確認する。サインアウト後に同じセッションが拒否されることも確認する
    - 暫定: `updateAge` が `expiresIn` より長い場合の動作はドキュメントに明記がない（未確定事項 1）。延長される場合は、サーバー側でセッションの発行時刻を記録して強制する案を、結果とともに記録する
    - _Requirements: 8.19, 8.20, 8.21_

- [ ] 13. `preview` 環境向けのデプロイ手順と公開前の手順を文書化する
  - [ ] 13.1 `preview` 環境へのデプロイスクリプトと手順を作成する（暫定）
    - `npm run build` と `check:migrations`、`check:bundle` の成功を確認してから、非本番の `preview` 環境にだけデプロイする `deploy:preview` スクリプトを作成する。このタスクではデプロイを実行しない
    - README に、本番へのデプロイとデータの削除は、このワークフローの対象外であり、ユーザーの明示的な承諾を得てから別途行うことを記載する。本番へデプロイするスクリプトと、データの削除、`local reset`、`--allow-destroy` を行うスクリプトは作成しない
    - README に、Region の確認方法（AWS Settings の View all projects > Overview > Additional Info > Region）と、操作が突然 Access Denied になった場合に支出上限を確認する手順を記載する
    - 暫定: Amplify Gen 3 と Aurora PostgreSQL が現在の Region とプランで使えるかは、デプロイ前に確認する（未確定事項 4）
    - _Requirements: 6.1, 6.3_

  - [ ]\* 13.2 公開リリース前の SES と日本語メールテンプレートの手順を README に記載する
    - 開発中は Amplify の共有送信元（1 日あたり最大 100 通、英語の本文のみ）を使ってよいこと、公開リリース前に Amazon SES の SMTP と日本語のメールテンプレートへ切り替えることを記載する
    - `amplify.jsonc` の `platform.customEmail.smtp` で SMTP を設定する手順と、`templates scaffold` で日本語のテンプレートの雛形を作る手順を、手順書として記載する。SES の送信元の確認と、シークレットの扱い（値を `amplify.jsonc` に書かない）も含める
    - README の記載だけを行う。設定の変更、SES の操作、デプロイは行わない。これは前提であり、受け入れ基準ではない
    - _Requirements: 8.1, 8.7_

- [ ] 14. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- `*` 付きのタスクは任意であり、MVP を優先する場合は省略できる。タスク 12.1 と 12.2 は、2 段階認証とセッションの動作を確認するため、任意にしていない
- 各タスクは、要件の番号を参照して追跡できるようにしている。プロパティ番号は design.md の Correctness Properties（1〜22）に従う
- Property 3、5、7、10 は `ConversationRepository` のインメモリ実装を使う。Property 10 の最終的な強制は RLS が担うため、タスク 6.9 と 12.1 の統合テストで補う
- IaC の代わりに、`amplify.jsonc` とマイグレーションの検査（タスク 4.5、4.6、5.3）と、バンドルの検査（タスク 11.4）で構成を確認する
- デプロイは本ワークフローの対象外であり、タスク 13.1 は `preview` 環境向けのスクリプトと手順の作成に限る。本番へのデプロイとデータの削除は、ユーザーの明示的な承諾を得てから行う
- 決定済みの事項（design.md の「決定事項」）: 確認コードの有効期間は 3 分、サインアップ時のメールアドレス確認はリンク方式（600 秒）、サインアップの応答は確認メールを送信した旨のみ、再送間隔とサインインのロックアウトは本アプリケーションの画面と `/api/auth/*` ルートだけで強制、2 段階認証は初回サインインで登録し未完了の Session は RLS と Chat_API が拒否、最初の断片までの 3 秒はウォーム時のみ、応答は 55 秒で打ち切り、ログに Verification_Code、確認リンクのトークン、2 段階認証の Cookie を含めない、認証メールは開発中に共有送信元を許容し公開前に SES へ切り替える、Amplify は Gen 3 を維持する
- 受容する残存リスク: (1) 基盤のサインイン API の直接呼び出しで、確認コードの再送間隔とサインインのロックアウトを回避できる。(2) 2 段階認証を完了した本人が、`twoFactor.disable` や `trustDevice` を直接呼んで 2 段階認証を無効にできる
- 未確定事項（design.md の「未確定事項」。「（暫定）」のタスクが依存する）
  - 未確定事項 1: セッションの絶対的な有効期間 24 時間。`updateAge` を `expiresIn` より長くしたときに延長されないかを `local run` で確認する（タスク 5.1、12.2）
  - 未確定事項 2: 新しいコードの送信で直前のコードが無効になるか（Requirement 8.15）。`local run` で確認し、無効にならない場合は手段を検討するか要件を調整する（タスク 8.5、12.1）
  - 未確定事項 3: OpenAI のモデル名。実装時に公式ドキュメントで確認して `OPENAI_MODEL` の既定値を決める（タスク 5.2）
  - 未確定事項 4: Region と利用プラン。Amplify Gen 3 と Aurora PostgreSQL の利用可否を、デプロイ前に確認する（タスク 13.1）
  - 未確定事項 5: サーバー専用テーブル（`rate_limits`、`login_attempts`、`second_step_sends`）に、オーナー専用ポリシーを付けず、RLS 有効かつグラントなしで `service_role` だけがアクセスする例外でよいか。`user_security` の書き込みも `service_role` だけである（タスク 4.4）
  - 未確定事項 6: プラットフォームのメールコード系エンドポイントの挙動（`send-otp`、`verify-otp`、`EMAIL_NOT_VERIFIED`、`twoFactorRedirect` と 2 段階認証の Cookie の受け渡し、期限切れ確認リンクの遷移先、パスワード変更のエラーコード）を、`local run`（メールは Mailpit）で確認する（タスク 2.20、8.2、8.3、8.4、8.6、12.1）
- Task Dependency Graph は、同じファイルを変更するタスクを別のウェーブに置いている（`package.json`: 1.2、4.6、11.4、13.1。README: 1.1、5.2、13.1、13.2。`lib/` の共通処理: 7.1、11.2）

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    {
      "id": 2,
      "tasks": [
        "2.1",
        "2.4",
        "2.7",
        "2.9",
        "2.12",
        "2.15",
        "2.18",
        "2.20",
        "2.23",
        "2.26",
        "2.28",
        "2.30"
      ]
    },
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
        "2.19",
        "2.21",
        "2.22",
        "2.24",
        "2.25",
        "2.27",
        "2.29",
        "2.31",
        "2.32"
      ]
    },
    { "id": 4, "tasks": ["3"] },
    { "id": 5, "tasks": ["4.1", "4.4", "5.1", "5.2", "6.1", "6.7", "6.8"] },
    { "id": 6, "tasks": ["4.2", "5.3", "6.2", "6.3", "6.5", "6.6"] },
    { "id": 7, "tasks": ["4.3", "6.4"] },
    { "id": 8, "tasks": ["4.5", "4.6", "7.1"] },
    { "id": 9, "tasks": ["6.9", "7.2", "7.4", "8.1"] },
    { "id": 10, "tasks": ["7.3", "7.5", "8.2", "8.3"] },
    { "id": 11, "tasks": ["8.4", "8.5", "8.6"] },
    { "id": 12, "tasks": ["8.7", "8.8"] },
    { "id": 13, "tasks": ["9"] },
    { "id": 14, "tasks": ["10.1", "10.2"] },
    { "id": 15, "tasks": ["10.3", "10.4"] },
    { "id": 16, "tasks": ["10.5", "10.6", "10.7"] },
    { "id": 17, "tasks": ["10.8", "10.9"] },
    { "id": 18, "tasks": ["11.1", "11.2"] },
    { "id": 19, "tasks": ["11.3", "11.4"] },
    { "id": 20, "tasks": ["12.1"] },
    { "id": 21, "tasks": ["12.2"] },
    { "id": 22, "tasks": ["13.1"] },
    { "id": 23, "tasks": ["13.2"] },
    { "id": 24, "tasks": ["14"] }
  ]
}
```
