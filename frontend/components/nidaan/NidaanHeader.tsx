"use client";
import type { Session } from "@/lib/nidaan/api";
import NidaanNav from "./NidaanNav";

/** The module pages' header: Nidaan's one navigation. */
export default function NidaanHeader({ session }: { session: Session | null }) {
  return <NidaanNav session={session} />;
}
