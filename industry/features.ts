// 可选模块。它们只对 AI 行业有意义：做别的行业时两项都设为 false，或者按 docs/customize.md 整块删掉。
// 关掉以后：导航里不再出现入口，对应的定时任务不再运行，页面与接口返回 404。

export const FEATURES = {
  /** 模型榜：汇总公开评测，按公开方法 v15 计算共识排名（/leaderboard）。做别的行业设为 false。 */
  leaderboard: false,
  /** Codex 重置监控：盯 OpenAI Codex 负责人在 X 上的额度重置公告（/codex-reset）。做别的行业设为 false。 */
  codexResetMonitor: false,
  /** 热点榜与事件归组（/hot）：关闭后移除前端热点入口并停止后台热度计算与事件聚类模型调用，节省 Token。 */
  hotBoard: false,
} as const;
