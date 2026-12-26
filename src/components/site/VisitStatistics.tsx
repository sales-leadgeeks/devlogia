import { ConsentBanner } from "@/components/site/ConsentBanner";
import { statisticsScript } from "@/lib/visit-statistics";

/** Nothing at all unless `ANALYTICS_PROVIDER` is set. The statistics of the site itself need no script. */
export function VisitStatistics() {
  const script = statisticsScript();
  return script ? <ConsentBanner script={script} /> : null;
}
