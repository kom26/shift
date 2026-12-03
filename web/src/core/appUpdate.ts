/** アップデートのお知らせの設定(Firestore の config/app)。ビルド番号で比べる(AppUpdate.swift) */
export interface UpdateConfig {
  /** 更新を勧めたいビルド */
  latestBuild: number;
  /** これより古いビルドは使えない(閉じられない画面を出す) */
  minBuild: number;
  /** 最新より古いときの出し方。ゆるい(閉じられる)・強制・なし */
  mode: "soft" | "force" | "none";
}

export type UpdateAction = "none" | "soft" | "force";

/** 自分のビルドと設定を比べて、何を出すか */
export function decideUpdate(build: number, config: UpdateConfig | null): UpdateAction {
  if (!config) return "none";
  // 最低限より古いなら、モードにかかわらず強制
  if (build < config.minBuild) return "force";
  if (build >= config.latestBuild) return "none";
  return config.mode;
}
