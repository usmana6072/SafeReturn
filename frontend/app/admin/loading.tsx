"use client";

import { useContext } from "react";
import { AdminLanguageContext } from "../../components/admin-language";
import { AdminLoading } from "../../components/admin-ui";

export default function Loading() {
  return <AdminLoading ur={useContext(AdminLanguageContext)}/>;
}
