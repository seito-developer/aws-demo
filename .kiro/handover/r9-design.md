# R9: UI リデザイン（設計書 DESIGN-kiro-dev.md 準拠）

- ブランチ: `feature/ui-redesign`（`feature/ai-chatbot` の 9054f38 から作成）
- PR: https://github.com/seito-developer/aws-demo/pull/3（base `feature/ai-chatbot`、未マージ）。PR #2 には手を入れていない
- 変えたのは見た目とレイアウトだけ。ルート、API 呼び出し、状態管理、テストの中身は変えていない。パッケージの追加もない

## 設計書のどこを、どこに当てたか

| 設計書の項目 | 当てた場所 |
|---|---|
| カラートークン（primary `#8e48ff`、accent `#6432b3`、accent soft `#d9c2ff`、surface `#f2f1f4`、border `#c1bec6`、text `#352f3d` / muted `#5e5966` / dark `#0a090b`） | `components/ui.css` の `:root` に CSS 変数として定義し、全画面で利用 |
| Primary ボタン（`#8e48ff` の塗り、角丸 16px、padding 12px 24px、押下時 scale 0.97、disabled は opacity 0.5） | `.btn--primary`（送信、サインイン、サインアップ、確認する、パスワードを変更） |
| Secondary ボタン（透明背景 + `#c1bec6` の枠） | `.btn`（新しい会話、キャンセル、サインアウト、コードを再送） |
| Ghost ボタン（muted 色の文字、hover で濃く） | `.btn--ghost`（コピー、一覧の削除） |
| Card（角丸 16px、border、影 `0 1px 2px` / hover で `0 2px 8px` + primary の枠） | ログインカード、設定の 3 セクション、会話一覧の行 |
| Input（白背景、`#c1bec6` の枠、角丸 16px、focus 時に 2px primary の outline + offset 2px） | `.form-input`（全フォーム）。チャット入力は `.composer:focus-within` で枠ごとリングを表示 |
| Form label（14px / 500） | `.form-label` |
| Navigation（sticky、半透明の白 + `backdrop-filter: blur(8px)`、下罫線、active は primary 色 + 600） | `.app-header` / `.app-nav__link`。active は色に加えて下線バーも付け、色だけに頼らない |
| Modal（inset 1.5px の枠） | 削除確認ダイアログ `.dialog__box`、メッセージ一覧の枠 |
| 角丸スケール 4 / 8 / 16 / 50px | `--radius-*`。吹き出しの尾側だけ 4px |
| スペーシング 4px 刻み（4〜48） | 余白はすべてこの刻みに統一 |
| Motion（300ms `cubic-bezier(0,0,0.2,1)`、100ms ease-out） | hover/focus の transition、メッセージ表示時の fade + 4px 上昇、ダイアログの fade |
| Mono（Fragment Mono 14px） | 文字数カウンタ、日時、役割ラベル、メールアドレス、ロゴマーク（`--font-mono`） |
| H1/H2/H3 は line-height 1.2、weight 400 | `h1, h2, h3` 共通ルール |
| Responsive（640px 以下で余白を縮小、タッチターゲット 44px） | `@media (max-width: 640px)`、`@media (pointer: coarse)`、ナビリンクは min-height 44px |
| Don't: 青・緑を使わない | info/success の通知色を青・緑から accent `#6432b3` に変更（`AuthMessage.tsx`）。エラーと削除は赤のまま |

画面ごとの変更:
- ログイン: 薄い紫のグラデーションを敷いた surface 背景の中央に、ロゴマーク、見出し、白いカードを配置。サインイン/サインアップの切り替えは `aria-pressed` のままで、セグメント表示にした。確認コードと期限切れリンクのフォームもカードに入れた
- ヘッダー: 左にロゴ（装飾なので `aria-hidden`）と「AI チャット」、右にナビ。ロゴはリンクではなく、新しい遷移先は増やしていない
- チャット: メッセージ一覧を surface のパネルにした。吹き出しは、自分が薄紫、AI が白カード。入力欄は影付きのカード
- 会話一覧: 1 行ずつカードにして、hover/focus で紫の枠を表示。空のときは surface のボックスを表示
- 設定: アカウント、サインアウト、パスワード変更をそれぞれカードにした（最大幅 640px、左寄せ）

## 省いたもの・変えたものと理由

- **AWS Diatype / AWS Diatype Rounded Semi Mono / Fragment Mono の Web フォント**: 外部 CDN は禁止で、自前配信も許可されていない（ライセンスもない）ため使っていない。代わりにシステムフォントを当てた。見出しは `ui-rounded` → ヒラギノ丸ゴ、本文は `system-ui` / ヒラギノ角ゴ / Noto Sans JP、mono は `ui-monospace` / SF Mono / Menlo。`ui.css` 冒頭に shortcut コメントを残した
- **Display 60px / H2 25px / 本文 18px**: 60px はマーケティングページのヒーロー用なのでアプリには大きすぎる。ページ見出しは 25px（設計書の H2）、ログインの見出しは 36px（モバイルでは 28px）にした。本文は日本語の読みやすさを優先して 16px、line-height 1.6 とした。設計書の 1.2 は見出しだけに適用
- **Secondary ボタンの角丸 0px**: 角丸 16px の入力欄やカードと並べると浮くため、16px（小ボタンは 8px）にそろえた。どちらも設計書の角丸スケール内の値
- **ナビリンク 13px**: 日本語では小さすぎるため 14px / 500 にした
- **ナビの 768px 未満でのハンバーガー化**: リンクが 3 つしかなく、360px でも折り返して収まるため作っていない（JS 不要のまま）
- **12 カラムグリッド / 128px のセクション余白**: LP 向けの指定なので使っていない。本文幅は既存の 60rem（テストで固定）を維持した
- **Badges**: 設計書にも定義がない
- **マークアップのわずかな変更**: 設定ページの外枠を `<main>` から `<div>` に変更した（`app-main` の中で `<main>` が入れ子になっていたため）。サインアウトのカードに見出し「サインアウト」と説明文を 1 行追加した

## 動きとアクセシビリティ

- `prefers-reduced-motion: reduce` のとき、要素は消さない。メッセージは上昇をやめて 100ms のフェードだけにし、押下時の scale もなくす。transition は 100ms にそろえる
- アニメーションは CSS だけで、JS には依存しない。JS を無効にしてもログイン画面は見出し、入力欄 2 つ、カードがそのまま見える（`13-login-no-js.png`）
- コントラスト（WCAG 2.x の計算値）: 白地に primary `#8e48ff` の白文字は 4.65:1、`#352f3d` は約 12:1、surface 上の muted `#5e5966` は約 6.0:1、薄紫 `#f4edff` 上の accent `#6432b3` は約 6.9:1、`#b3261e` の白文字は約 6.5:1。いずれも AA を満たす
- フォーカス: `:focus-visible` に 2px primary の outline + offset 2px を付けた。入力欄も同じで、チャット入力はカード全体にリングを出す（`08-settings-focus.png`）
- ラベル、`aria-*`、`role` はすべて元のまま

## チェック結果（2026-12-07 01:13〜01:16 JST、このブランチで実行）

| チェック | 結果 |
|---|---|
| `pnpm typecheck` | exit 0 |
| `pnpm test` | 29 files passed / 3 skipped、237 tests passed / 11 skipped（skip はローカルスタック用の integration テストで、変更前と同じ） |
| `next build` | 成功。全 17 ルートを出力 |
| `pnpm check:bundle` | `check:bundle OK` |
| 横スクロール（実ブラウザ） | 360px で `/chat` `/conversations` `/settings` の `scrollWidth - innerWidth` がすべて 0。375px も 0 |
| reduced-motion（実ブラウザ） | `.message` の animation が `message-in` から `fade-in` に切り替わり、opacity 1、メッセージ 2 件とも表示 |

目視確認には、オーナーがすでに起動していた `next dev -p 3002`（この作業ツリーを配信中）と、ローカルバックエンド 3001 / Mailpit 8026 をそのまま使った。自分ではサーバーを起動も停止もしていない。テスト用にローカルユーザー `r9-design@example.test` を作り、アプリ経由でメッセージを 1 回送った（`.env` の OpenAI キーで 1 回分の呼び出しが発生）。

## スクリーンショット（`.kiro/handover/r9-screens/`）

| ファイル | 内容 |
|---|---|
| 01-login-desktop.png | ログイン（1280px） |
| 02-signup-sent.png | サインアップ送信後の通知 |
| 03-login-code.png | 確認コード入力 |
| 04-chat-empty.png | チャット（空） |
| 05-chat-conversation.png | チャット（やり取りあり） |
| 06-conversations.png | 会話一覧 |
| 07-delete-dialog.png | 削除確認ダイアログ |
| 08-settings-focus.png | 設定（入力欄のフォーカスリング） |
| 09-settings-mobile.png | 設定（375px） |
| 10-chat-mobile.png | チャット（375px） |
| 11-conversations-mobile.png | 会話一覧（375px） |
| 12-chat-mobile-reduced-motion.png | reduced-motion 時のチャット |
| 13-login-no-js.png | JS 無効時のログイン |

## 未確認・リスク

- ダークモードは設計書に定義がないため未対応
- Safari / Firefox での実機確認はしていない（確認は Playwright の Chromium だけ）
- 新しいロジックはないため、テストは追加していない
