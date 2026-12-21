import type { Metadata } from "next";
import SiteReview from "@/components/nidaan/SiteReview";
import raw from "@/data/troubleshoot.json";
import type { Troubleshoot } from "@/lib/nidaan/troubleshoot";
import { S } from "@/lib/nidaan/strings";

export const metadata: Metadata = { title: `${S.rev.nav} · ${S.app}`, robots: { index: false } };

export default function ReviewPage() {
  return <SiteReview data={raw as unknown as Troubleshoot} />;
}
