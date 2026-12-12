"use client";

import { useContext } from "react";
import { AdminLanguageContext } from "./admin-language";
import { AdminEmptyState } from "./admin-ui";

export function AdminQuarantined() {
  return <AdminEmptyState kind="restricted" heading="h1" ur={useContext(AdminLanguageContext)}/>;
}
