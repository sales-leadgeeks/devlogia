import type { Metadata } from "next";
import { WebhookTester } from "@/components/devportal/WebhookTester";

export const metadata: Metadata = { title: "Webhook tester", description: "Send a signed message to your own server." };

export default function WebhookTesterPage() {
  return <WebhookTester />;
}
