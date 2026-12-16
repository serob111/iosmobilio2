export const ROADMAP_IDS = ["android", "tv", "previewApp", "accountFreeTest", "smartPush", "deviceTools", "analytics", "ratingAndQuickActions", "monetization", "plans"] as const;
export type RoadmapId = typeof ROADMAP_IDS[number];
