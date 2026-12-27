# tools-pro デザイン・実装構造決定（2026-12-28）

## デザインシステム
- Tango pro風モノクローム：黒背景 `#050505`、サーフェス `#111/#171717/#1f1f1f`、
  境界 `#262626`、文字 `#f5f5f5`、補助 `#a3a3a3`。主ボタンは白地黒文字。
  色は録音の赤・マーカーの黄・状態色だけに限定。
- ライトテーマはセマンティックトークン切替（自動/ダーク/ライト）。トークン名が契約、値は変更可。
  全ページのヘッダーに切替ボタン（自動→ライト→ダーク循環、localStorage保存）。
  `theme-init.js` が初回描画前にテーマとtheme-colorを解決（ちらつき防止、CSP維持のため外部ファイル）。
  auto時はOS変更に追従し `tp-themechange` でCanvas等へ通知。切替時のみアニメーション。
- 幅の統一：コンテナ1120px（ホーム/メディア）/ ワイド1440px（エディタ）/ ナロー760px（情報系）、
  ガター `clamp(16px,4vw,32px)`、パネル320px・インスペクタ300px、コントロール高36/44/52px、
  アイコン18/20/26px、文字12/13/15/17px。すべてトークン経由で参照し直書きしない。
- 状態表現：ホバー（surface-hover＋境界強調）、フォーカスリング（outline＋ring影）、
  アクティブ縮小、空状態 `.empty-state`（破線枠）、ローディング `.skeleton`（シマー）、
  ダイアログ/トースト/メニューの出現アニメーション、reduced-motion対応。
- 参考指針：common-rules-document推奨のImpeccable / App Design Skills（WCAG・44pxタップ・
  フォーカス可視）とModern Web Guidance（dialog `closedby="any"`、color-scheme宣言、
  初回描画前テーマ解決）。ライトでは黒背景を混在させず、ダークでは白背景を残さない。
- 角丸 8/12/16/24px、4pxグリッド、タップ44px以上、フォーカスリング常時可視、
  reduced-motion対応、システムフォント（Webフォント不使用で軽量化）。
- アイコンはインラインSVG（stroke・currentColor）、使う分だけ同梱。

## シェル構造（全アプリ共通スロット）
ヘッダー（ロゴ・開く・メディア・書き出し）／左パネル（一覧・プリセット）／
中央ステージ（キャンバス・波形）／右インスペクタ（詳細・調整）／ステータスバー（保存状態）。
- PC（>1080px）：3カラム。タブレット：2カラム＋詳細は下段。
- スマホ（≤760px）：1カラム、ステージ最上部、ボトムナビ（ホーム/メディア/録音/情報）、
  録音ボタン84px、safe-area対応。エディタ系は下部ツールバー＋ボトムシートへ展開予定。

## ホーム
即ランチャー：巨大タイポグラフィ、検索（`/`・Ctrl+K、タスク名・別名対応）、
続きから（プロジェクト）、最近使ったアプリ、カテゴリ5つ、近日公開カード（フェーズ表示）、
お気に入り、ファイルドロップ振り分け、軽さバッジ、保存先明示の初回案内。

## 実装ベース構造
- pnpmモノレポ + Vite MPA（root=apps/、`/voice/`形式URL）。ホーム・フェーズ1は素TypeScript。
- `packages/catalog/catalog.json` が単一データ源。Viteエントリ・ホームカード・
  `_headers`・`_redirects`・sitemap・manifest・catalog-public.jsonを生成。
- 共通基盤：design-tokens / ui / core（IndexedDB台帳・メディアフォルダ・Capabilities・PWA）/
  worker-kit（OPFSストレージワーカーRPC）/ i18n（日英、段階拡張）。
- 保存：メタデータ=IndexedDB、実ファイル=OPFS（Worker内 createSyncAccessHandle 正規経路、
  不可環境はIndexedDBフォールバック）。置き場は「この端末／tools-proストレージ／
  プロジェクト専用置き場」、参照・複製・移動はプロジェクト型アプリで展開。
- PWA：単一manifest（id/scope固定）、SWプリキャッシュはビルド時dist走査生成、
  遅延エンジンはruntime cache、更新はトースト（作業中強制リロードなし）。
- サイズ予算CI（Brotli）：ホーム30KB、フェーズ1シェル80KB、エディタ120KB。
  実測（2026-12-28）：ホーム13.8KiB、メディア12.7KiB、ボイス22.3KiB。
- CSP厳格化・外部CDNゼロ・完全ローカル処理を技術的に裏付け。

## ボイスレコーダー
- PCMマスター方式：AudioWorkletで取得したInt16 PCMをOPFSへ逐次追記（自動保存・復旧可能）。
  非破壊トリム・マーカー・フェード・音量・ノーマライズはプロジェクトJSONに保持し書き出し時適用。
- 用途プリセット：会議（モノラル・抑制ON）/ボイスメモ/音楽・原音（ステレオ・抑制OFF）。
- 書き出し：WAV（自前、16/24/Float32、マーカーcue埋め込み）、AIFF（自前）、
  MP3/FLAC/M4A(AAC)/Ogg Opus/WebM（Mediabunny＋公式WASMエンコーダ遅延ロード）。
  マーカーは .cue サイドカーも出力可能。
- ライセンス：Mediabunny MPL-2.0、LAME/FFmpeg AAC はLGPLのため独立チャンク無改変配信、
  libFLACはBSD系。`/licenses/` に明記。
- スマホ完全対応：波形タップ/ドラッグでシーク・トリム、レベルメータ、Wake Lock、
  共有シート保存、区間ループ、再生速度、マイク切替。
