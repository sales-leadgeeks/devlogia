import type { HttpClient } from "../client";

export type Totals = {
  views: number;
  /** Different people per day, added up. */
  visitors: number;
  articleViews: number;
  finishedRate: number | null;
  averageSeconds: number | null;
};

export type AnalyticsReport = {
  days: number;
  totals: Totals;
  previous: Totals;
  hasPrevious: boolean;
  byDay: Array<{ day: string; views: number; visitors: number }>;
  pages: Array<Totals & { path: string; postId: string | null; title: string | null }>;
  referrers: Array<{ referrer: string; views: number }>;
};

export class AnalyticsModule {
  constructor(private readonly client: HttpClient) {}

  /** Visits, reading and referrers. Needs the scope `analytics:read`. */
  report(options: { days?: 7 | 30 | 90 | 365 } = {}) {
    return this.client.request<AnalyticsReport>("GET", "/api/analytics", { query: options });
  }
}
