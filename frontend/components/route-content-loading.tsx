import { headers } from "next/headers";
import { Suspense, type ComponentProps, type ReactNode } from "react";
import { SafeReturnLoader } from "./safereturn-loader";

export async function RouteContentLoading({ children, ...loader }: ComponentProps<typeof SafeReturnLoader> & { children: ReactNode }) {
  // Keep document responses readable when script-driven swaps are unavailable.
  if ((await headers()).get("sec-fetch-dest") !== "empty") return children;
  return <Suspense fallback={<SafeReturnLoader {...loader}/>}>{children}</Suspense>;
}
