// Keep these aliases registered so older clients cannot execute snapshot billing.
export const retiredBillingPaths = [
  "/api/school/term-billing/preview",
  "/api/school/term-billing/generate",
  "/api/school/admission-fees/preview",
  "/api/school/admission-fees/generate",
] as const;

// Called only after the API has verified school membership and the required role.
export function retiredBillingResponse(pathname: string): Response | null {
  if (!retiredBillingPaths.some((path) => path === pathname)) return null;
  return Response.json(
    {
      code: "LEGACY_BILLING_RETIRED",
      error: "The previous term billing system has been retired. Existing financial records are preserved; new term billing is not available yet.",
    },
    { status: 410, headers: { "cache-control": "no-store" } },
  );
}