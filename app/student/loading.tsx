import { Skeleton } from '@/components/ui/skeleton';

/** Shown for a moment while a student page loads. Kept minimal so it never
 *  looks like a different page than the one that opens. */
export default function StudentLoading() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading page">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-24 w-full rounded-2xl" />
    </div>
  );
}
