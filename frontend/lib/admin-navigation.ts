import type { StaffSecurityState, Capability } from "./auth/staff-contract";
import type { AdminIconName } from "../components/admin-icons";
import { canReadArtifacts, canReadSync } from "./finance-storage-contract";
import { adminMessages } from "./admin-messages";
import { canReadUserDirectory } from "./users-contract";
import { reportGroups } from "./admin-single-qr-reports";

export const ADMIN_SECTIONS = ["workspace", "commerce", "production", "people", "administration"] as const;
type AdminSection = (typeof ADMIN_SECTIONS)[number];
type NavigationEntry = {
  path: string;
  section: AdminSection;
  label: readonly [string, string];
  icon: AdminIconName;
  capability?: Capability;
  roles?: readonly string[];
  permits?: (roles: readonly string[]) => boolean;
  permitsSession?: (state: StaffSecurityState) => boolean;
  placement?: "account" | "restricted";
};

const entries: NavigationEntry[] = [
  { path: "/admin", section: "workspace", label: ["Overview", "عملی جائزہ"], icon: "layout-dashboard" },
  { path: "/admin/reports", section: "workspace", label: ["Reports & Analytics", "رپورٹس اور تجزیات"], icon: "file-spreadsheet", permitsSession: state => reportGroups(state).length > 0 },
  { path: "/admin/orders", section: "commerce", label: ["Orders", "آرڈر"], icon: "shopping-cart", capability: "orders.read", roles: ["operations", "finance"] },
  { path: "/admin/payments", section: "commerce", label: ["Payments", "ادائیگیاں"], icon: "credit-card", capability: "payments.review", roles: ["finance"] },
  { path: "/admin/products", section: "commerce", label: ["Products", "مصنوعات"], icon: "package", capability: "catalog.manage" },
  { path: "/admin/print-jobs", section: "production", label: ["Print jobs", "پرنٹ کے کام"], icon: "file-text", capability: "printing.manage", roles: ["operations"] },
  { path: "/admin/templates", section: "production", label: ["Print templates", "پرنٹ سانچے"], icon: "printer", roles: ["operations", "security_admin", "superadmin"] },
  { path: "/admin/template-qa", section: "production", label: ["Template QA", "سانچوں کی جانچ"], icon: "check-circle-2", capability: "template_qa.review", roles: ["owner", "operations", "security_admin", "superadmin", "template_qa"] },
  { path: "/admin/shipments", section: "production", label: ["Shipment lookup", "ترسیل کی تلاش"], icon: "truck", capability: "fulfillment.manage", roles: ["operations"] },
  { path: "/admin/users", section: "people", label: ["User directory", "صارفین کی فہرست"], icon: "users", capability: "users.manage", permits: canReadUserDirectory },
  { path: "/admin/payment-instructions", section: "administration", label: ["Payment instructions", "ادائیگی کی ہدایات"], icon: "credit-card", capability: "payments.instructions.manage" },
  { path: "/admin/finance/sheet-sync", section: "administration", label: ["Finance Synchronization", "مالی ہم آہنگی"], icon: "refresh-cw", capability: "finance.mirror", permits: canReadSync },
  { path: "/admin/storage", section: "administration", label: ["Storage & retention", "ذخیرہ اور برقرار رکھنا"], icon: "hard-drive", capability: "storage.metadata", permits: canReadArtifacts },
  { path: "/admin/system", section: "administration", label: ["System Health", "نظام کی حالت"], icon: "activity", capability: "notifications.manage", roles: ["operations", "security_admin"] },
  { path: "/admin/settings", section: "administration", label: ["Settings", "ترتیبات"], icon: "file-text" },
  { path: "/admin/security/mfa", section: "administration", label: ["Account security", "اکاؤنٹ کی سکیورٹی"], icon: "shield-check", placement: "account" },
  { path: "/admin/security", section: "administration", label: ["My account", "میرا اکاؤنٹ"], icon: "shield-check", placement: "account" },
  { path: "/admin/inventory", section: "production", label: ["QR inventory", "کیو آر ذخیرہ"], icon: "boxes", placement: "restricted" },
  { path: "/admin/batches", section: "production", label: ["QR batches", "کیو آر بیچ"], icon: "qr-code", placement: "restricted" },
  { path: "/admin/qa", section: "production", label: ["Inventory QA", "ذخیرے کی جانچ"], icon: "check-circle-2", placement: "restricted" },
  { path: "/admin/ready-to-ship", section: "production", label: ["Ready to ship", "ترسیل کے لیے تیار"], icon: "truck", placement: "restricted" },
  { path: "/admin/finance/reconciliation", section: "administration", label: ["Reconciliation", "مالی مطابقت"], icon: "file-spreadsheet", placement: "restricted" },
  { path: "/admin/support", section: "people", label: ["Support cases", "معاونت کے معاملات"], icon: "life-buoy", placement: "restricted" },
  { path: "/admin/notifications", section: "administration", label: ["Notifications", "اطلاعات"], icon: "bell", placement: "restricted" },
  { path: "/admin/privacy/exports", section: "administration", label: ["Privacy requests", "رازداری کی درخواستیں"], icon: "file-lock-2", placement: "restricted" },
  { path: "/admin/audit", section: "administration", label: ["Audit logs", "آڈٹ ریکارڈ"], icon: "file-spreadsheet", placement: "restricted" },
  { path: "/admin/staff-permissions", section: "administration", label: ["Staff permissions", "عملے کی اجازتیں"], icon: "shield-check", placement: "restricted" },
];

export type AdminNavigationItem = Pick<NavigationEntry, "path" | "section" | "label" | "icon">;

export function adminNavigation(state: StaffSecurityState): AdminNavigationItem[] {
  if (!state.mfa_verified) return [];
  return entries.filter(item =>
    !item.placement &&
    (!item.capability || state.capabilities.includes(item.capability)) &&
    (!item.roles || item.roles.some(role => state.roles.includes(role))) &&
    (!item.permits || item.permits(state.roles)) &&
    (!item.permitsSession || item.permitsSession(state))
  ).map(({ path, section, label, icon }) => ({ path, section, label, icon }));
}

export function adminNavigationSearch(state: StaffSecurityState): AdminNavigationItem[] {
  if (!state.mfa_verified) return [];
  return [...adminNavigation(state), ...entries.filter(item => item.placement === "account")
    .map(({ path, section, label, icon }) => ({ path, section, label, icon }))];
}

export function adminRouteItem(path: string) {
  return entries.find(item => path === item.path || (item.path !== "/admin" && path.startsWith(item.path + "/")));
}

export function adminDetailLabel(modulePath: string, path: string, edit: boolean, ur: boolean) {
  const t = adminMessages[ur ? "ur" : "en"];
  const suffix = path.slice(modulePath.length);
  switch (modulePath) {
    case "/admin/orders": return suffix.endsWith("/shipment") ? t.orderShipment : t.orderDetails;
    case "/admin/print-jobs": return t.jobDetails;
    case "/admin/products": return suffix === "/new" ? t.newProduct : edit ? t.editProduct : t.productDetails;
    case "/admin/templates": return suffix === "/new" ? t.newTemplate : t.details;
    case "/admin/shipments": return t.shipmentDetails;
    case "/admin/payments": return suffix === "/review" ? t.paymentReview : t.paymentDetails;
    default: return t.details;
  }
}
