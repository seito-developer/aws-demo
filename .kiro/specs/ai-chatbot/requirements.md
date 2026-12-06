# Requirements Document

## Introduction

本書は、ユーザーがブラウザ上で自然言語により AI と対話できる AI チャットボット（以下「本システム」）の要件を定義する。本システムは、認証ページ、設定ページ、AI とのチャットページ、セッション一覧ページの 4 ページで構成する。認証は、メールアドレスとパスワードによるサインインに加え、登録済みメールアドレスへ送信した確認コードによる 2 段階認証（メール 2 段階認証）で行う。詳細な指定がない部分は、以下の前提を置いて要件を作成した。前提の変更や追加があれば、本書を更新する。

### 前提条件

- 利用形態は Web アプリケーション（ブラウザから利用）とする。
- 画面は次の 4 ページのみとする。
  1. 認証ページ（Auth_Page）: サインアップ、メールアドレス確認、サインイン、2 段階認証を行う。
  2. 設定ページ（Settings_Page）: アカウントに関する最小限の設定を行う。
  3. チャットページ（Chat_Page）: AI と対話する。
  4. セッション一覧ページ（Session_List_Page）: 会話の一覧を表示し、開く、削除する。
- 「セッション一覧」は、AI とのチャットの会話（Conversation）の一覧を指すものと解釈する。サインイン状態を表す Session（ログインセッション）の一覧ではない。用語の衝突を避けるため、ページ名のみ「セッション一覧ページ」とし、他の用語は変更しない。
- 応答生成には OpenAI の API を利用する。モデルの自前学習は対象外とする。
- OpenAI API の API キーはサーバー側（Chat_API）のみで保持し、ブラウザには送信しない。
- 対応言語は日本語を主とし、英語の入力にも応答できるものとする。
- 初期リリースは単一ユーザー種別の一般利用者向けとし、ユーザー認証（サインアップ、メールアドレス確認、サインイン、2 段階認証、サインアウト、セッション管理）を含める。会話履歴はブラウザ単位ではなく、認証済みユーザー単位で保持する。
- 実行基盤は AWS Amplify Gen 3 とし、ユーザー認証は Amplify Gen 3 の認証機能を利用する。以降の認証に関する数値と挙動は、この基盤の仕様に合わせている。
- 確認コードに関する次の数値を置く。確認コードの有効期間は 3 分（基盤の固定値）、確認コードの誤入力の上限は 5 回（仮定）、確認コードの再送の間隔は 60 秒（仮定）とする。
- 確認コードはサインイン時の 2 段階認証（2 段階認証の初回登録を含む）にのみ用いる。サインアップ時のメールアドレス確認は、メールに記載した確認リンクのクリックで行う。確認リンクの有効期間は 600 秒とする。
- 確認コードの再送間隔 60 秒とサインインのロックアウトは、本アプリケーション自身の認証経路（画面と /api/auth/\* ルート）で強制する。基盤のサインイン API を直接呼び出す操作は、この保証の対象外とする。
- サインアップ時は、メールアドレスが登録済みかどうかにかかわらず、確認メールを送信した旨のみを表示する。メールアドレスの存在を明かさない要件は、サインアップ、サインイン、確認コードの再送に適用する。
- 2 段階認証は、初回サインイン時に利用者が、メールで送信された確認コードによる登録を完了する方式とする。2 段階認証を完了していない Session は、データ層と Chat_API の両方で Conversation の読み書きを拒否する。基盤のサインイン API の直接呼び出しによる 2 段階認証の回避が不可能であるとは主張しない。
- Session の絶対的な有効期間 24 時間は、ローカル検証で基盤の挙動を確認したうえで確定する。確認結果により、Requirement 8 の該当する受け入れ基準を更新する。
- メール送信について、開発中は基盤の共有送信元を利用してよい（1 日あたり最大 100 通、英語の本文のみ）。公開リリース前に、Amazon SES などの独自 SMTP サービスと日本語のメールテンプレートへ切り替える。この条件は前提として扱い、受け入れ基準にはしない。
- 受容する残存リスクとして、次の 2 点を記録する。
  1. 基盤のサインイン API を直接呼び出すと、確認コードの再送間隔とサインインのロックアウトを回避できる。
  2. サインイン済みの利用者が、自身の 2 段階認証を無効にできる可能性がある。
- 設定ページの内容は指定がないため、最小限として次の 3 機能のみとする。サインイン中のメールアドレスの表示、サインアウト、パスワードの変更。パスワード変更時に他の Session を無効にすることは要件としない。パスワード変更に確認コードは要求しない。
- 具体的な技術選定（フレームワーク、使用する OpenAI のモデル名、ホスティング先）は設計フェーズで決定する。
- AWS 上に構築する場合、リソースはプロジェクトに割り当てられた Region に作成する。この点は設計フェーズで扱う。

### 対象外（初期リリース）

- 管理者ロールおよび管理者によるユーザー管理機能
- ソーシャルログイン
- 設定ページにおけるアカウント削除、テーマ設定、言語設定、およびその他の設定項目
- 音声入出力、画像入力
- 独自ナレッジベースを用いた検索拡張生成（RAG）
- 複数ユーザー間での会話共有

## Glossary

- **Chatbot_System**: 本システム全体。Web 画面、バックエンド API、LLM 連携を含む。
- **Chat_UI**: ユーザーがメッセージを入力し、応答を閲覧するブラウザ上の画面全体を指す総称。Auth_Page、Settings_Page、Chat_Page、Session_List_Page を含む。
- **Auth_Page**: サインアップ、メールアドレス確認、サインイン、2 段階認証の確認コード入力を行う認証ページ。
- **Settings_Page**: サインイン中のメールアドレスの表示、サインアウト、パスワードの変更を行う設定ページ。
- **Chat_Page**: Conversation の Message を表示し、Message の入力と AI の応答の閲覧を行うチャットページ。
- **Session_List_Page**: Authenticated_User が所有する Conversation を一覧表示し、Conversation を開く操作と削除する操作を提供するセッション一覧ページ。一覧の対象は Conversation であり、サインイン状態を表す Session ではない。
- **Chat_API**: Chat_UI からのリクエストを受け付け、LLM_Service を呼び出すバックエンドの API。
- **LLM_Service**: 応答文を生成する外部の大規模言語モデルサービスであり、OpenAI の API を指す。
- **Message**: ユーザーまたは AI が送信した 1 件の発言。役割（user または assistant）、本文、送信日時を持つ。
- **Conversation**: 時系列に並んだ Message の集まり。一意の識別子を持つ。
- **Conversation_Store**: Conversation を、所有する Authenticated_User に紐づけて永続的に保存する記憶領域。
- **System_Prompt**: AI の振る舞いを定める、利用者には表示されない指示文。
- **Context_Window**: LLM_Service に一度に渡す Message の範囲。
- **Streaming_Response**: 応答文を生成途中から断片単位で順次配信する方式。
- **Authenticated_User**: 2 段階認証を含むサインインに成功し、有効な Session を持つ利用者。
- **Auth_Service**: サインアップ、メールアドレス確認、サインイン、2 段階認証、サインアウト、パスワード変更、Session の発行と検証を行う認証サービス。
- **Session**: Authenticated_User のサインイン状態を表す、有効期限付きの状態（ログインセッション）。Session_Token により識別される。Conversation とは別の概念である。
- **Session_Token**: Session を識別するために Chat_UI が Chat_API へ送る資格情報。
- **Verification_Code**: Auth_Service が登録済みメールアドレスへ送信する、サインイン時の 2 段階認証（第 2 段階）専用の使い捨ての数字コード。有効期間は 3 分。
- **Verification_Link**: サインアップ時に Auth_Service が送信する確認メールに記載された、メールアドレス確認用の使い捨てのリンク。有効期間は 600 秒。
- **Two_Step_Verification**: メールアドレスとパスワードの確認後に、Verification_Code の入力を求めて本人を確認する 2 段階認証。Verification_Code の確認が成功するまで Session を発行しない。初回サインイン時に利用者が登録を完了する。
- **Message_Serializer**: Conversation を保存用の JSON 形式に変換するコンポーネント。
- **Message_Parser**: 保存用の JSON 形式から Conversation を復元するコンポーネント。

## Requirements

### Requirement 1: メッセージの送信と AI 応答の取得

**User Story:** 利用者として、質問や指示を文章で送信して AI からの回答を受け取りたい。そうすることで、調べものや文章作成を対話形式で進められる。

#### Acceptance Criteria

1. WHEN 利用者が 1 文字以上の本文を持つ Message を送信する, THE Chat_API SHALL その Message を LLM_Service に渡し、生成された応答を Chat_UI に返す。
2. WHEN 利用者が Message を送信する, THE Chat_UI SHALL 送信した Message を会話表示領域に即時に表示する。
3. WHEN Chat_API が LLM_Service から応答を受け取る, THE Chat_UI SHALL 応答を assistant の Message として会話表示領域に表示する。
4. IF 利用者が空文字または空白文字のみの本文を送信しようとする, THEN THE Chat_UI SHALL 送信を実行せず、本文の入力が必要である旨を表示する。
5. IF 利用者の Message の本文が 4,000 文字を超える, THEN THE Chat_UI SHALL 送信を実行せず、文字数の上限を超えている旨と現在の文字数を表示する。
6. WHILE Chat_API が応答を生成中である, THE Chat_UI SHALL 応答待機中であることを示す表示を行い、新たな Message の送信操作を無効にする。

### Requirement 2: ストリーミング表示

**User Story:** 利用者として、AI の回答が生成されるそばから読み進めたい。そうすることで、長い回答でも待ち時間を感じにくくなる。

#### Acceptance Criteria

1. WHEN LLM_Service が応答の断片を生成する, THE Chat_API SHALL その断片を Streaming_Response として Chat_UI に順次配信する。
2. WHEN Chat_UI が Streaming_Response の断片を受信する, THE Chat_UI SHALL 受信済みの断片を連結して assistant の Message として表示を更新する。
3. WHEN 利用者が Message を送信し、かつサーバーインスタンスが起動済み（ウォーム）である, THE Chat_API SHALL 送信から 3 秒以内に最初の断片の配信を開始する。ただし LLM_Service が正常に応答している場合に限る。コールドスタートを伴う送信は、この目標の対象外とする。
4. WHILE Streaming_Response を受信中である, THE Chat_UI SHALL 応答の生成を中止するための操作を利用者に提供する。
5. WHEN 利用者が応答の生成中止を操作する, THE Chat_UI SHALL Streaming_Response の受信を停止し、受信済みの内容を assistant の Message として残す。
6. WHEN 1 回の応答の生成が開始から 55 秒に達する, THE Chat_API SHALL その応答の配信を打ち切り、THE Chat_UI SHALL 受信済みの内容を assistant の Message として残し、制限時間により応答が途中で打ち切られた旨を表示する。この 55 秒は Streaming_Response 全体に適用する時間であり、Requirement 5.1 の 30 秒（最初の応答を待つ時間）とは別である。

### Requirement 3: 会話の文脈保持

**User Story:** 利用者として、前の発言を踏まえた返答をしてほしい。そうすることで、同じ説明を繰り返さずに会話を続けられる。

#### Acceptance Criteria

1. WHEN 利用者が Conversation 内で新しい Message を送信する, THE Chat_API SHALL その Conversation の過去の Message を Context_Window に含めて LLM_Service に渡す。
2. WHERE 過去の Message の合計が LLM_Service の入力上限を超える場合, THE Chat_API SHALL 古い Message から順に Context_Window から除外し、最新の Message を優先して含める。
3. THE Chat_API SHALL すべての LLM_Service 呼び出しに System_Prompt を含める。
4. WHEN 利用者が新しい会話の開始を操作する, THE Chat_UI SHALL 新しい識別子を持つ空の Conversation を作成して表示する。
5. WHEN 新しい Conversation が作成される, THE Chat_API SHALL 以前の Conversation の Message を Context_Window に含めない。

### Requirement 4: 会話履歴の保存と閲覧

**User Story:** 利用者として、過去の会話をセッション一覧ページから見返して再開したい。そうすることで、以前のやり取りを再利用できる。

#### Acceptance Criteria

1. WHEN Conversation に Message が追加される, THE Chat_API SHALL その Conversation を、送信した Authenticated_User に紐づけて Conversation_Store に保存する。
2. WHEN Authenticated_User が Session_List_Page を開く, THE Session_List_Page SHALL その Authenticated_User が所有する保存済みの Conversation のみを、新しい更新日時の順に一覧表示する。
3. WHEN 利用者が Session_List_Page の一覧から Conversation を選択する, THE Chat_UI SHALL Chat_Page を開き、その Conversation のすべての Message を送信日時の順に表示する。
4. WHEN 利用者が保存済みの Conversation を Chat_Page で開いて Message を送信する, THE Chat_API SHALL その Conversation の履歴を文脈として応答を生成する。
5. WHEN 利用者が Session_List_Page で Conversation の削除を操作して確認する, THE Chat_API SHALL その Conversation を Conversation_Store から削除し、THE Session_List_Page SHALL その Conversation を一覧から除く。
6. IF Conversation_Store への保存に失敗する, THEN THE Chat_UI SHALL 保存に失敗した旨を利用者に表示し、画面上の会話表示は維持する。
7. THE Message_Serializer SHALL Conversation を JSON 形式に変換する。
8. THE Message_Parser SHALL JSON 形式から Conversation を復元する。
9. FOR ALL 有効な Conversation, Message_Serializer で変換した JSON を Message_Parser で復元した結果 SHALL 元の Conversation と等価である（ラウンドトリップ特性）。
10. IF Message_Parser が不正な形式の JSON を受け取る, THEN THE Message_Parser SHALL 不正箇所を示すエラーを返し、他の保存済み Conversation を変更しない。
11. IF Authenticated_User が、自身が所有しない Conversation の閲覧、送信、または削除を要求する, THEN THE Chat_API SHALL その要求を拒否し、Conversation の内容を応答に含めない。
12. WHEN 別の Authenticated_User が同じブラウザでサインインする, THE Chat_UI SHALL 直前の Authenticated_User の Conversation を表示しない。

### Requirement 5: エラー処理と可用性

**User Story:** 利用者として、障害時に何が起きたかを知り、やり直したい。そうすることで、入力した内容を失わずに済む。

#### Acceptance Criteria

1. IF LLM_Service が、リクエスト送信から 30 秒以内に最初の応答（最初の断片）を返さない, THEN THE Chat_API SHALL タイムアウトエラーを Chat_UI に返す。この 30 秒は最初の応答を待つ時間に適用し、Streaming_Response 全体の上限 55 秒（Requirement 2.6）とは別である。
2. IF LLM_Service がエラーを返す, THEN THE Chat_UI SHALL 応答の取得に失敗した旨を表示し、再送信の操作を提供する。
3. WHEN 利用者が再送信を操作する, THE Chat_API SHALL 直前に失敗した Message を再度 LLM_Service に渡す。
4. IF LLM_Service がレート制限を示すエラーを返す, THEN THE Chat_UI SHALL 時間をおいて再試行するよう利用者に案内する。
5. IF Streaming_Response が途中で切断される, THEN THE Chat_UI SHALL 受信済みの内容を残し、応答が中断された旨を表示する。
6. WHEN Chat_API でエラーが発生する, THE Chat_API SHALL 発生日時、エラー種別、リクエスト識別子をログに記録する。ただし Message の本文、パスワード、Session_Token、Verification_Code、Verification_Link のトークン、2 段階認証の状態を保持する Cookie はログに含めない。

### Requirement 6: 安全性とプライバシー

**User Story:** 利用者として、安心して AI を利用したい。そうすることで、不適切な出力や情報の漏えいを心配せずに使える。

#### Acceptance Criteria

1. THE Chat_API SHALL LLM_Service の認証情報を環境変数またはシークレット管理サービスから取得する。
2. THE Chat_UI SHALL LLM_Service の認証情報をブラウザに送信しない。
3. THE Chat_UI SHALL 通信を HTTPS で行う。
4. WHEN Chat_UI が assistant の Message を表示する, THE Chat_UI SHALL 本文中の HTML をエスケープして表示する。
5. THE Chat_UI SHALL 回答が AI により生成されたものであり、誤りを含む可能性がある旨を Chat_Page に常時表示する。
6. IF LLM_Service が安全性ポリシーにより応答の生成を拒否する, THEN THE Chat_UI SHALL 応答を生成できなかった旨を表示する。
7. WHILE 同一の Authenticated_User から 1 分間に 20 件を超える Message が送信されている, THE Chat_API SHALL 超過分のリクエストを拒否し、レート制限エラーを返す。
8. THE Auth_Service SHALL パスワードを平文で保存しない。
9. THE Chat_UI SHALL Session_Token を Chat_API への送信と Auth_Service とのやり取りにのみ使用する。

### Requirement 7: 画面操作性

**User Story:** 利用者として、PC でもスマートフォンでも快適に各ページを操作したい。そうすることで、場所を選ばず利用できる。

#### Acceptance Criteria

1. THE Chat_UI SHALL 画面幅 360px から 1920px の範囲で、Auth_Page、Settings_Page、Chat_Page、Session_List_Page のそれぞれを横スクロールなしに表示する。
2. WHEN 利用者が Chat_Page の入力欄で Enter キーを押す, THE Chat_UI SHALL Message を送信する。
3. WHEN 利用者が Chat_Page の入力欄で Shift キーを押しながら Enter キーを押す, THE Chat_UI SHALL 入力欄に改行を挿入する。
4. WHILE 日本語入力の変換を確定していない, THE Chat_UI SHALL Enter キーによる送信を実行しない。
5. WHEN 新しい Message または断片が Chat_Page の会話表示領域に追加される, THE Chat_UI SHALL 会話表示領域を最新の Message が見える位置までスクロールする。
6. WHEN assistant の Message が表示される, THE Chat_UI SHALL その本文をクリップボードにコピーする操作を提供する。

### Requirement 8: ユーザー認証（メール 2 段階認証）

**User Story:** 利用者として、メールアドレスとパスワードに加え、メールで届く確認コードでサインインしたい。そうすることで、自分の会話履歴を他人に見られることなく、別の端末からも安全に利用できる。

#### Acceptance Criteria

1. WHEN 利用者が Auth_Page で有効なメールアドレスと 8 文字以上のパスワードでサインアップを操作する, THE Auth_Service SHALL そのメールアドレスが未登録の場合は未確認状態のアカウントを作成し、確認メールに Verification_Link を記載して送信する。
2. WHEN 利用者が、送信から 600 秒以内に確認メールの Verification_Link をクリックする, THE Auth_Service SHALL そのアカウントのメールアドレスを確認済みにする。
3. IF 利用者が、送信から 600 秒を超えた Verification_Link をクリックする, THEN THE Auth_Service SHALL その Verification_Link を無効として扱い、THE Auth_Page SHALL 有効期限が切れた旨と確認メールの再送の操作を表示する。
4. IF 利用者が、メールアドレスが未確認のアカウントで正しいパスワードを用いてサインインを操作する, THEN THE Auth_Service SHALL Session を発行せず、そのメールアドレスへ Verification_Link を記載した確認メールを再送し、THE Auth_Page SHALL メールアドレスの確認が必要である旨を表示する。
5. WHEN 利用者がサインアップを操作する, THE Chat_UI SHALL 指定されたメールアドレスが登録済みかどうかにかかわらず、確認メールを送信した旨のみを表示する。
6. IF サインアップに指定されたパスワードが 8 文字未満である, THEN THE Auth_Page SHALL パスワードの最小文字数を満たしていない旨を表示する。
7. WHEN 利用者が確認済みのメールアドレスと正しいパスワードで初めてサインインを操作する, THE Auth_Page SHALL 2 段階認証の登録を要求し、THE Auth_Service SHALL そのメールアドレスへ Verification_Code を送信する。この時点で Auth_Service は Session を発行しない。
8. WHEN 2 段階認証を登録済みの利用者が確認済みのメールアドレスと正しいパスワードでサインインを操作する, THE Auth_Service SHALL そのメールアドレスへ Verification_Code を送信し、THE Auth_Page SHALL Verification_Code の入力欄を表示する。この時点で Auth_Service は Session を発行しない。
9. WHEN 利用者が、送信された有効な Verification_Code を正しく入力する, THE Auth_Service SHALL Session を発行し、THE Chat_UI SHALL 利用者を Authenticated_User として Chat_Page に遷移させる。
10. WHILE Session が 2 段階認証の第 2 段階を完了していない, THE Chat_API SHALL その Session による Conversation の読み取りと書き込みを拒否し、データ層も同じ拒否を強制する。
11. IF 利用者が誤った Verification_Code を入力する, THEN THE Auth_Service SHALL Session を発行せず、THE Auth_Page SHALL Verification_Code が正しくない旨を表示する。
12. IF Verification_Code の送信から 3 分が経過する, THEN THE Auth_Service SHALL その Verification_Code を無効にし、THE Auth_Page SHALL 有効期限が切れた旨と再送の操作を表示する。
13. WHEN Verification_Code の入力が受理される, THE Auth_Service SHALL その Verification_Code を無効にし、再度の入力を受理しない。
14. IF 同一の Verification_Code に対して誤った入力が 5 回に達する, THEN THE Auth_Service SHALL その Verification_Code を無効にし、THE Auth_Page SHALL サインインの最初からやり直す必要がある旨を表示する。
15. WHEN 利用者が本アプリケーションの認証経路（画面と /api/auth/\* ルート）で Verification_Code の再送を操作し、直前の送信から 60 秒以上が経過している, THE Auth_Service SHALL 新しい Verification_Code を送信し、直前の Verification_Code を無効にする。
16. IF 利用者が本アプリケーションの認証経路（画面と /api/auth/\* ルート）で Verification_Code の再送を操作し、直前の送信から 60 秒が経過していない, THEN THE Auth_Service SHALL 再送を実行せず、THE Auth_Page SHALL 再送できるまでの残り秒数を表示する。基盤のサインイン API の直接呼び出しは、この基準の保証対象外とする。
17. IF 利用者が誤ったメールアドレスまたはパスワードでサインインを操作する, THEN THE Auth_Service SHALL サインインを拒否し、THE Auth_Page SHALL メールアドレスまたはパスワードが正しくない旨を、どちらが誤りか、またはそのメールアドレスが登録済みかを示さずに表示する。
18. WHEN 利用者が未登録のメールアドレスについて Verification_Code の再送を操作する, THE Auth_Service SHALL 登録済みのメールアドレスの場合と同一の応答を返し、そのメールアドレスが登録済みかを明かさない。
19. WHEN Authenticated_User がサインアウトを操作する, THE Auth_Service SHALL その Session を無効にし、THE Chat_UI SHALL Auth_Page を表示する。
20. WHEN Session の発行から 24 時間が経過する, THE Auth_Service SHALL その Session を無効にする。この基準はローカル検証の結果により確定する（前提条件を参照）。
21. IF Session が無効または期限切れの状態で Chat_UI が Chat_API にリクエストを送る, THEN THE Chat_API SHALL 認証エラーを返し、THE Chat_UI SHALL Auth_Page を表示する。
22. IF 認証されていない利用者が Chat_Page、Session_List_Page、または Settings_Page を開こうとする, THEN THE Chat_UI SHALL Auth_Page を表示し、Conversation を表示しない。
23. IF 本アプリケーションの認証経路（画面と /api/auth/\* ルート）を通る、同一のメールアドレスに対するパスワードでのサインインが 10 分間に 5 回連続で失敗する, THEN THE Auth_Service SHALL そのメールアドレスのサインインを 15 分間拒否する。

### Requirement 9: ページ構成とナビゲーション

**User Story:** 利用者として、認証、設定、チャット、会話の一覧の 4 ページを迷わず行き来したい。そうすることで、目的の操作にすぐ到達できる。

#### Acceptance Criteria

1. THE Chat_UI SHALL Auth_Page、Settings_Page、Chat_Page、Session_List_Page の 4 ページで構成される。
2. WHEN 利用者が 2 段階認証を完了して Session が発行される, THE Chat_UI SHALL Chat_Page を表示する。
3. WHILE 利用者が Authenticated_User である, THE Chat_UI SHALL Chat_Page、Session_List_Page、Settings_Page のそれぞれに、他の 2 ページへ移動する操作を表示する。
4. WHEN Authenticated_User がナビゲーションで移動先のページを選択する, THE Chat_UI SHALL 選択されたページを表示する。
5. WHILE 利用者が認証されていない, THE Chat_UI SHALL Auth_Page のみを表示可能にする。
6. WHEN Authenticated_User が Auth_Page を開こうとする, THE Chat_UI SHALL Chat_Page を表示する。

### Requirement 10: 設定ページ

**User Story:** 利用者として、サインイン中のアカウントを確認し、サインアウトとパスワードの変更を行いたい。そうすることで、アカウントを安全に管理できる。

#### Acceptance Criteria

1. WHEN Authenticated_User が Settings_Page を開く, THE Settings_Page SHALL サインイン中のメールアドレスを表示する。
2. WHEN Authenticated_User が Settings_Page でサインアウトを操作する, THE Auth_Service SHALL その Session を無効にし、THE Chat_UI SHALL Auth_Page を表示する。
3. WHEN Authenticated_User が Settings_Page で、現在のパスワードと 8 文字以上の新しいパスワードを入力してパスワードの変更を操作する, THE Auth_Service SHALL パスワードを新しいパスワードに更新し、THE Settings_Page SHALL 変更が完了した旨を表示する。
4. IF Authenticated_User が入力した現在のパスワードが正しくない, THEN THE Auth_Service SHALL パスワードを変更せず、THE Settings_Page SHALL 現在のパスワードが正しくない旨を表示する。
5. IF Authenticated_User が入力した新しいパスワードが 8 文字未満である, THEN THE Settings_Page SHALL パスワードの最小文字数を満たしていない旨を表示し、パスワードを変更しない。
6. THE Settings_Page SHALL 現在のパスワードと新しいパスワードを、入力中に画面上で伏せ字として表示する。
