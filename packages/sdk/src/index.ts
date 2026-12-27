import { HttpClient, type DevlogiaSDKOptions } from "./client";
import { AIModule } from "./modules/ai";
import { AnalyticsModule } from "./modules/analytics";
import { PagesModule, PostsModule } from "./modules/content";
import { FederationModule } from "./modules/federation";
import { WebhooksModule } from "./modules/webhooks";

/** The API of a Devlogia site. Every method calls a route that accepts API keys. */
export class DevlogiaSDK {
  readonly posts: PostsModule;
  readonly pages: PagesModule;
  readonly analytics: AnalyticsModule;
  readonly ai: AIModule;
  readonly webhooks: WebhooksModule;
  readonly federation: FederationModule;

  constructor(options: DevlogiaSDKOptions) {
    const client = new HttpClient(options);
    this.posts = new PostsModule(client);
    this.pages = new PagesModule(client);
    this.analytics = new AnalyticsModule(client);
    this.ai = new AIModule(client);
    this.webhooks = new WebhooksModule(client);
    this.federation = new FederationModule(client, options.federationPrivateKey);
  }
}

export { DevlogiaError, type DevlogiaSDKOptions } from "./client";
export type { AIBudget, AIUsage, TranslateInput, WriteInput } from "./modules/ai";
export type { AnalyticsReport, Totals } from "./modules/analytics";
export type { PageOptions, PageSummary, Post, PostInput, PostSummary, SearchAnswer, SearchOptions, SearchResult, TextPart } from "./modules/content";
export type { FederationAnswer, FederationQuery } from "./modules/federation";
export { verifyWebhookSignature, type SignedWebhook } from "./modules/webhooks";
