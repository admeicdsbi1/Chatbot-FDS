// The page is the same for every case (the browser fetches the case), so it is served ready-made, not built per visit.
export const dynamic = "force-static";
export const generateStaticParams = () => [];
export default function CaseLayout({ children }: { children: React.ReactNode }) { return children; }
