"use client";

import { createContext, type ReactNode } from "react";

export const AdminLanguageContext = createContext(false);

export function AdminLanguageProvider({ ur, children }: { ur: boolean; children: ReactNode }) {
  return <AdminLanguageContext.Provider value={ur}>{children}</AdminLanguageContext.Provider>;
}
