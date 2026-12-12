"use client";

import { useContext } from "react";
import { AdminLanguageContext } from "../../components/admin-language";
import { AdminButton, AdminEmptyState } from "../../components/admin-ui";
import { adminMessages } from "../../lib/admin-messages";

export default function ErrorState({ reset }: { reset: () => void }) {
  const ur = useContext(AdminLanguageContext);
  return <AdminEmptyState kind="failed" ur={ur} heading="h1"
    action={<AdminButton onClick={reset}>{adminMessages[ur ? "ur" : "en"].retry}</AdminButton>}/>;
}
