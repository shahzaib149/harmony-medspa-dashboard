import DashboardLayout from "@/components/layout/DashboardLayout";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import d from "@/components/reactivation/dormant.module.css";

export default function Loading() {
  return (
    <DashboardLayout title="Dormant Patients" subtitle="Past patients who haven't been back." titleInPage>
      <LoadingRegion label="Loading patient directory" className={d.page}>
        <div className="grid gap-3"><Skeleton className="h-3 w-24 rounded-full" /><Skeleton className="h-9 w-72 rounded-xl" /><Skeleton className="h-3 w-96 max-w-full rounded-full" /></div>
        <div className={d.strip}>{[0, 1, 2, 3, 4].map((i) => <div key={i} className={d.cell}><Skeleton className="h-2.5 w-20 rounded-full" /><Skeleton className="mt-3 h-8 w-16 rounded-lg" /><Skeleton className="mt-3 h-2.5 w-28 rounded-full" /></div>)}</div>
        <Skeleton className="mb-5 h-9 w-full rounded-xl" />
        <div className={d.split}>
          <div className="grid content-start gap-2 p-4">{[0, 1, 2, 3, 4, 5, 6].map((i) => <Skeleton key={i} className="h-12 w-full rounded-xl" />)}</div>
          <div className="grid content-start gap-4 p-7"><Skeleton className="h-14 w-72 rounded-2xl" /><Skeleton className="h-9 w-2/3 rounded-xl" /><Skeleton className="h-28 w-full rounded-2xl" /></div>
        </div>
      </LoadingRegion>
    </DashboardLayout>
  );
}
