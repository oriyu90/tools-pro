# tools-pro

studio-rizi の完全無料 Web ツール集。課金なし・広告なし・完全ローカル処理
（ファイルは端末から出ません）。

- 本番: https://tools-pro-rizi.pages.dev/
- 構造: pnpm モノレポ + Vite MPA（ホーム `/` + アプリ `/voice/` 等）
- アプリ台帳 `packages/catalog/catalog.json` が単一データ源
  （エントリ・ホームカード・`_headers`・sitemap・manifest を生成）
- 共通基盤: `packages/`（design-tokens / ui / core / worker-kit / i18n / catalog）
- 保存: メタデータ IndexedDB、実ファイル OPFS（ストレージワーカー経由）
- PWA: 単一 manifest、SW プリキャッシュはビルド時生成
- サイズ予算 CI: ホーム 30KB / フェーズ1シェル 80KB / エディタ 120KB（Brotli）

## 開発

```sh
pnpm install
pnpm dev      # 生成 + Vite dev server
pnpm check    # typecheck + test + build + サイズ予算
```

## アプリ

| アプリ | パス | 状態 |
|---|---|---|
| ボイスレコーダー | `/voice/` | 公開中（WAV/MP3/FLAC/M4A/Opus/WebM/AIFF 書き出し） |
| カメラ / 形式変換studio / ドキュメント | — | フェーズ1 |
| フォトプロ / シートプロ / イラストプロ | — | フェーズ2 |
| 動画編集スタジオ / スライドデッキ / 2D CAD / 3Dモデリング | — | フェーズ3 |
| 回路・基板設計 | `/pcb/` | 将来 |

設計・計画の詳細は `docs/DESIGN.md`。
