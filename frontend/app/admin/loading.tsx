"use client";

import { useContext } from "react";
import { AdminLanguageContext } from "../../components/admin-language";
import { SafeReturnLoader } from "../../components/safereturn-loader";

export default function Loading() {
  return <SafeReturnLoader variant="page" ur={useContext(AdminLanguageContext)}/>;
}
