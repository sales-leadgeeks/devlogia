import { DeveloperPortalLayoutClient } from "@/components/devportal/PortalLayoutClient";

type DevelopersLayoutProps = {
  children: React.ReactNode;
};

export default function DevelopersLayout({ children }: DevelopersLayoutProps) {
  return <DeveloperPortalLayoutClient>{children}</DeveloperPortalLayoutClient>;
}
