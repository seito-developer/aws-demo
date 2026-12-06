# R10: Amplify クラウドビルド失敗の修正

- ブランチ: `fix/amplify-pnpm-build`（origin/main 84551a2 から）
- PR: https://github.com/seito-developer/aws-demo/pull/4 （未マージ）
- 修正コミット: d2dfc07

## 原因

`aws amplifygen3 deploy --env preview`（deployment `xf4tded757`、ap-southeast-2）のビルドログで、`next build` 自体は成功し、そのあと adapter の `onBuildComplete` で失敗していた。

```
Error: [nextjs] middleware asset "node_modules/.pnpm/next@16.5.0_@types+node@26.6.11_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/@swc/helpers" is a directory link the middleware compute cannot package: the package sits in a nested node_modules or a pnpm store (it resolves to "node_modules/.pnpm/@swc+helpers@0.5.24/node_modules/@swc/helpers").
```

- `proxy.ts`（Next 16 の middleware）の compute を作るとき、adapter（`@aws-amplifygen3/adapter-nextjs@1.1.0`）はトレースされた資産をコピーする。
- pnpm の既定（isolated）では、`next` が使う `@swc/helpers` が pnpm ストアへのシンボリックリンクになる。
- adapter の `materializeMiddlewareDirAsset` は、ストア内やネストした `node_modules` を指すリンクを受け付けず、例外を投げる。
- 実ディレクトリ（flat な `node_modules`）なら、トレース済みファイルとして通る。

クラウドの pnpm は v10.32.1（`packageManager` と同じ）。

## 修正

`.npmrc` を 1 行で追加した。

```
node-linker=hoisted
```

- 根拠: Amplify ドキュメント「Configuring monorepo build settings」（https://docs.aws.amazon.com/amplify/hosting/userguide/monorepo-configuration.html）。pnpm workspace では、ルートの `.npmrc` に `node-linker=hoisted` を置くよう求めている。
- `pnpm-lock.yaml` は変わらない。`pnpm install --frozen-lockfile` はそのまま通る。
- パッケージ追加なし。`next.config.ts`、`proxy.ts`、`amplify.jsonc` は変更なし。

## ローカル再現（別 worktree `../kiro-demo-r10` でクリーンインストール）

持ち主の `next dev`（3002）と 3001 / 8026 のスタックを止めないよう、本体の checkout の `node_modules` には触れていない。

| 手順 | 修正前 | 修正後 |
|---|---|---|
| `pnpm install --frozen-lockfile` | 成功（isolated） | 成功（hoisted、`node_modules/@swc/helpers` が実ディレクトリ） |
| `pnpm dlx @aws-amplifygen3/adapter-nextjs` | クラウドと同じエラーで exit 1 | exit 0。`Middleware compute generated.` `Amplify deployment artifacts ready at .amplify` |

## チェック結果（修正後、hoisted の `node_modules` で実行）

| コマンド | 結果 |
|---|---|
| `pnpm test` | 成功。core 15 ファイル 78 件、ルート 29 ファイル 237 件成功・11 件 skip（従来どおり） |
| `pnpm typecheck` | 成功（exit 0） |
| `pnpm check:bundle` | `check:bundle OK` |

デプロイはしていない。

## 持ち主が行う再デプロイ手順

1. PR #4 をマージする。
2. 3002 の `next dev` を止める（`node_modules` を作り直すため）。
3. 本体の checkout で次を実行する。

```bash
cd /Users/horiguchimasato/Documents/develop/kiro-demo
rm .kiro/handover/r10-amplify-build.md   # 作業者が置いた未追跡コピー。pull と衝突するため先に消す
git checkout main && git pull
pnpm install --frozen-lockfile
pnpm deploy:preview
```

4. 失敗したら次でログを見る。

```bash
aws amplifygen3 logs get --env preview --deployment-id <新しい ID> --log-type build
```

5. 必要なら `next dev` を再起動する。

## 未確認・リスク

- クラウドでの実ビルドは未確認（デプロイ禁止のため）。ローカルの adapter 実行で同じ失敗の再現と解消を確認した。
- 作業用 worktree `../kiro-demo-r10` が残っている。不要なら `git worktree remove ../kiro-demo-r10` で消せる。
