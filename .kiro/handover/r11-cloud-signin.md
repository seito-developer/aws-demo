# R11 クラウドのサインイン 502（sign_in_no_session）修正 ハンドオーバー

## 結論
- 原因: クラウドの backend は、サインイン成功時に **有効な `__Host-amplifygen3.session_token` を出したあと、別名 `__Secure-amplifygen3.session_token=; Max-Age=0` で消去行を送る**。`lib/authCookies.ts` の `findSessionCookie()` は名前をまたいで「最後の行が勝つ」実装だったため、最後の消去行で `undefined` になり 502 になっていた。
- ローカルスタックではこの消去行が出ないため再現しなかった。
- 修正: `findSessionCookie()` を **名前ごと** に追跡し、まだ有効な名前のうち最後に set されたものを返すようにした。セキュリティ設計（メールコード前にセッションをブラウザへ渡さない）は変更なし。

## 証拠（preview backend を curl で直接呼び出し、値は伏せ字）
backend: `https://source-upload-cf7915--kiro-demo.backend.amplify.app`（`apikey` と `origin` ヘッダーは `lib/authBackendClient.ts` と同じ）

`POST /auth/sign-in/email` → 200。Set-Cookie は次の順（11 行）:

```
__Host-amplifygen3.session_token=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=None; Partitioned
__Secure-amplifygen3.session_token=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Lax
__Secure-amplifygen3.session_token=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=None; Partitioned
__Secure-amplifygen3.session_token=; Max-Age=0; Path=/; Domain=<source-upload…>; …（Lax / None+Partitioned）
__Secure-amplifygen3.session_token=; Max-Age=0; Path=/; Domain=<backend…>; …（同上）
__Secure-amplifygen3.session_token=; Max-Age=0; Path=/; Domain=<amplify…>; …（同上）
__Host-amplifygen3.session_token=<82 文字, %エンコードあり>; Path=/; Max-Age=86400; HttpOnly; Secure; SameSite=Lax   ← 有効
__Secure-amplifygen3.session_token=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax                            ← 最後の行（消去）
```

body: `{"redirect": false, "token": "<32 文字>", "user": {…, "emailVerified": true, "twoFactorEnabled": false, "id": "<32 文字>"}}`（`twoFactorRedirect` なし → enrollment 経路）

その後の流れ（`__Host-amplifygen3.session_token` を Cookie に付けて呼び出し）:

| 呼び出し | 結果 |
|---|---|
| `POST /auth/two-factor/send-otp` `{}` | 200 `{"status": true}` |
| `POST /auth/two-factor/verify-otp` `{"code":"000000"}` | 401 `{"code":"INVALID_CODE","message":"Invalid code"}` |
| `GET /auth/token` | 200 `{"token": "<674 文字 JWT>"}` |

→ 2 段階目の送信、誤コード時のエラー形、保護ルートが使う `/token` は、どれも `__Host-` cookie でそのまま動く。

### 未確認
- **正しい OTP での verify-otp 成功レスポンス**は未確認。テストユーザーは `@example.com` でメールを受け取れない。cloud DB からコードを読む案（`aws amplifygen3 backend seed` で SELECT）は、エージェント側の権限判定で拒否されたため実行していない。
- 成功時に verify-otp が同じ「有効行 + 別名の消去行」を返しても、今回の修正で正しく拾える（`handleSecondStepVerify` も同じ `findSessionCookie()` を使う）。cookie が返らない場合は ticket 内の pendingSession を使う既存の経路になる。
- ブラウザに渡る cookie は `__Host-amplifygen3.session_token=…; Path=/; HttpOnly; SameSite=Lax; Secure`（Domain なし）で、`__Host-` の条件を満たす。

## 修正内容
- `lib/authCookies.ts`: `findSessionCookie()` を名前ごとの Map で追跡。
- `tests/auth/signInSecondStep.test.ts`: テスト 2 件を追加。
  - クラウドの実レスポンスの形（`__Host-` 有効行の後に `__Secure-` 消去行）で、セッションが ticket（enrollment）に入り、ブラウザには出ず、send-otp に `__Host-` cookie が渡ること。修正前のコードでは失敗することを確認済み。
  - 同じ名前で後から消された session は使わない（502 のまま）こと。

## テスト結果
- `pnpm test`: core 78 件成功、root 239 件成功 / 11 件スキップ（ローカルスタック用）
- `pnpm typecheck`: 成功
- `pnpm check:bundle`: OK

## PR
- ブランチ: `fix/cloud-signin`（origin/main `cd82388` から作成）
- PR: https://github.com/seito-developer/aws-demo/pull/5（マージしていない）

## 削除してほしいテストユーザー
- `r11-signin-test-1796582508@example.com`（id `vFMXA10mi76guPrc1l6yYtqcwOqB7P6X`、env `preview`）

```
cd /Users/horiguchimasato/Documents/develop/kiro-demo
aws amplifygen3 backend user delete --env preview --email r11-signin-test-1796582508@example.com
```

## オーナーの再デプロイ手順
```
cd /Users/horiguchimasato/Documents/develop/kiro-demo
git fetch origin
git switch main && git pull     # PR をマージしたあと
aws amplifygen3 deploy --env preview
aws amplifygen3 logs get --env preview --since 30m   # 確認用
```
デプロイ後、https://preview-bfob--kiro-demo.amplify.app でサインインし、メールのコード入力画面に進めば修正は効いている。
