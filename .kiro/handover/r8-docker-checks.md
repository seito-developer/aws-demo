# R8 hand-over: Docker を使うチェック（6.9 / SQL lint / 12.1 / 12.2）

ブランチ `feature/ai-chatbot`。push していない。2026-12-06 に実施。

## 前提と環境

- Docker Desktop 28.0.1。サンドボックスでは `~/.docker` が見えないため、docker と aws amplifygen3 のコマンドには毎回次を付けた。
  `DOCKER_CONFIG=/tmp/dkcfg DOCKER_HOST=unix://$HOME/.docker/run/docker.sock`
- `aws amplifygen3 local run` は Docker に届いた。ローカルバックエンドのイメージは 1.2.1（`sha256:760a68b2…`）。
- 別プロジェクト（siid-learning）のコンテナが 5432 と 8025 を使っていたので、ポートは自動でずれた。DB は 5433、Mailpit は 8026、バックエンドは 3001。
- アプリ側は `pnpm exec next dev -p 3000` を手で起動した。`package.json` に `dev` スクリプトがないため。環境変数は次のとおり。
  `AMPLIFY_BACKEND_URL=http://localhost:3001`、`AMPLIFY_BACKEND_PUBLISHABLE_KEY=hpk_v1.local`、`OPENAI_API_KEY=sk-fake-r8-local`（偽物）、`TICKET_SEAL_KEY=$(openssl rand -base64 32)`、AWS の偽の資格情報（ローカルでは SigV4 に固定の仮の値を使うので、実際には参照されない）。

## 修正コミット

| sha | 内容 |
|---|---|
| `4fc5a70` | マイグレーションを、local run が求めるタイムスタンプ形式の名前に変更した（`0001_*.sql` → `20261206000001_*.sql` など。順番は同じ）。`tests/migrations.test.ts` も合わせた |
| `37f6e03` | `second-step/verify` の修正。プラットフォームのロックは HTTP 429 + `ACCOUNT_TEMPORARILY_LOCKED` で返る。これまでは汎用の `rate_limited` として返していたので、ロックのコードと文言を返すようにした。単体テストを 1 件追加。あわせて `tests/integration/*.local.test.ts` を追加した |

- `pnpm test`: core 78 件と root 237 件が成功。skip は 11 件で、統合テストは `LOCAL_STACK_URL` がないと skip する。
- `pnpm typecheck`: 成功（exit 0）。

## 1. タスク 6.9: Postgres 実装とインメモリ実装の一致 — 成功

- 最初の失敗: `aws amplifygen3 local run` → `migration_failed: Migration file '0001_user_security.sql' doesn't follow naming convention. Expected format: 20260624235000_description.sql`。上のコミット `4fc5a70` で直した。その後の `aws amplifygen3 local migration apply` の結果は `applied: 4`。
- コマンド: `LOCAL_STACK_URL=http://localhost:3001 LOCAL_MAIL_URL=http://localhost:8026 pnpm vitest run tests/integration/conversationRepository.local.test.ts`
- 結果: 2 件とも成功。
  - list、put、再送（重複なし）、get、他人の get/delete、存在しない id、delete 2 回、201 件の上限について、同じ操作列で両実装の結果が一致した。比べたのは id、title、messages、並び順。
  - RLS の確認: 別ユーザーが相手の ownerId を指定して get/list/delete しても、何も見えず消せない。put は `conversation put failed` で拒否された。
- テスト用ユーザーは、バックエンドへのサインアップ、Mailpit の確認リンク、直接サインインの順で作った。`user_security.second_step_enrolled` は `createServerAdmin`（ローカルの service_role）で立てた。

## 2. マイグレーションの SQL lint — 成功

- コマンド: `pnpm check:migrations`（`aws amplifygen3 local db lint --level error --fail-on error`）→ 出力は `[]`、exit 0。
- 参考に `aws amplifygen3 local db lint`（全レベル）も実行した。警告は 3 件で、内容は `no_api_grant` が `login_attempts`、`rate_limits`、`second_step_sends` に出たもの。これらはサーバー専用のテーブルで、grant がないのは設計どおり。

## 3. タスク 12.1: メールによる 2 段階認証の通し確認 — 成功（修正 1 件）

- コマンド: `LOCAL_STACK_URL=http://localhost:3001 LOCAL_MAIL_URL=http://localhost:8026 LOCAL_APP_URL=http://localhost:3000 pnpm vitest run tests/integration`（3 分の失効は `LOCAL_SLOW=1` を付けて別に実行した）
- 結果: 統合テストは全件成功（8 件、別実行の失効テスト 1 件を含む）。実測した値は次のとおり。

| 項目 | 実測 |
|---|---|
| 通しの流れ | アプリの sign-up（200）→ 確認リンク（302 で `http://localhost:3000/login?verified=1` へ）→ sign-in（200、`step:"code"`、ticket Cookie の Max-Age は 600）→ Mailpit の「Your sign-in code」→ verify（200、`amplifygen3.session_token` の Max-Age は 86400）→ `GET /api/conversations` は 200、`/chat` も 200 |
| コード入力前 | `GET /api/conversations` は 401 |
| 確認前のサインイン | 403 `EMAIL_NOT_VERIFIED`、セッションなし |
| 登録済みユーザーが `/auth/sign-in/email` を直接呼ぶ | 200 `{"twoFactorRedirect":true}`。Cookie は付くが、`/auth/token` は 401、アプリも 401 |
| 登録前のユーザーが直接サインイン | セッションの JWT で Data API を読むと `[]`、insert は 409 で拒否。Chat_API は 401 `second_step_required` |
| 使用済みコードの再利用 | 400 `INVALID_CODE` |
| `sendOtp` を続けて呼ぶ（未確定事項 2） | 前のコードは無効になる（401 `INVALID_CODE`） |
| 誤入力 | 4 回目まで `INVALID_CODE`。5 回目は `TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE` で、アプリは ticket を消して `restartSignIn:true` を返す。6 回目の入力は `ticket_invalid` で拒否 |
| ロック | プラットフォームに送った失敗の累計が 11 回目で 429 `ACCOUNT_TEMPORARILY_LOCKED`。`retry-after` はなし |
| 3 分の失効 | 185 秒後のコードは 400 `OTP_HAS_EXPIRED`（文言は「有効期限（3分）」） |
| パスワード変更で現在のパスワードが誤り（未確定事項 6） | 400 `current_password_incorrect` |
| サインアウト | 200。その後、同じ Cookie は 401 |

- 見つけた不具合: ロックのとき、アプリは「リクエストが多すぎます」を返していた（コミット `37f6e03` で修正済み）。

## 4. タスク 12.2: セッションの期限 — 成功

- `session.expiresIn` の最小値は 300 だった。60 を入れると `local run` が `session.expiresIn: must be at least 300, found 60` で止まる。そのため 300 で確認した。
- 本番用の `amplify.jsonc` は変えていない。ローカル専用の設定は `/tmp/r8/sess/amplify.jsonc` に作った（`"session": { "expiresIn": 300, "updateAge": 3600 }`、migrations はコピー）。そこで `local run` を起動し、`next dev -p 3100` を向けた。
- コマンド: `LOCAL_STACK_URL=http://localhost:3001 LOCAL_MAIL_URL=http://localhost:8026 LOCAL_APP_URL=http://localhost:3100 LOCAL_SESSION_SECONDS=300 pnpm vitest run tests/integration/session.local.test.ts`
- 結果: 2 件とも成功。
  - 20 秒ごとに使い続けた結果: 0〜281 秒は 200、301 秒と 321 秒は 401。`updateAge` を `expiresIn` より長くしても延長されず、発行から `expiresIn` で切れた（未確定事項 1。サーバー側で発行時刻を強制する必要はない）。
  - 失効後の `/chat` は 307 で `/login?reset=1` へ移動した。
  - サインアウト後、同じセッションは 401 で拒否された。

## 片付け

- `next dev` の 3000 と 3100 は停止した。
- 本体のスタック `amplify_kiro-demo-8709b0` は `local stop` で止めた。データのボリュームは残している（`local run` で再開できる）。
- 一時スタック `kiro-demo-sess-8f8989`（/tmp、テスト用ユーザーだけ）は `local destroy --yes` で消した。
- `next dev` が勝手に作った `AGENTS.md` は消した（コミットしていない）。

## 確認していないこと

- 本物の OpenAI キーでのチャット応答（SSE）。今回は偽のキーだったので、会話の一覧と取得まで確認した。
- 期限切れの確認リンクの移動先（未確定事項 6）。リンクの寿命が 600 秒なので待たなかった。
- ロックが何分続くか、ロック中のサインイン 1 段目の挙動、解除後の挙動。
- `aws amplifygen3 local run` に dev サーバーまで任せる流れ。`package.json` に `dev` スクリプトがないので、手で `next dev` を起動した。`"dev": "next dev"` を足すかは別に判断が必要。
- ブラウザの画面操作（UI）。確認は HTTP レベルで行った。
- 統合テストのロックの件で、`lockedAtFailure` の数え方はテスト側の推定。`TOO_MANY_ATTEMPTS` も 1 回と数えている。
