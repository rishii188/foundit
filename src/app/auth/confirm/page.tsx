import { Suspense } from "react";
import Confirm from "./Confirm";

export const metadata = { title: "Signing in — FoundIt!" };

export default function ConfirmPage() {
  return (
    <Suspense fallback={null}>
      <Confirm />
    </Suspense>
  );
}
