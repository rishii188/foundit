import { Suspense } from "react";
import ProjectView from "./ProjectView";

export default function ProjectPage() {
  return (
    <Suspense fallback={<p className="p-6 text-stone-500">Loading…</p>}>
      <ProjectView />
    </Suspense>
  );
}
