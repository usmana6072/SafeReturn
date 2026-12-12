export const adminMessages = {
  en: {
    admin: "Administration", workspace: "Workspace", commerce: "Commerce", production: "Production",
    people: "People", administration: "Administration", navigation: "Staff navigation",
    skip: "Skip to content", menu: "Menu", closeMenu: "Close menu", expand: "Expand sidebar", collapse: "Collapse sidebar",
    breadcrumb: "Breadcrumb", security: "Account security", logout: "Log out", roles: "Assigned roles",
    staff: "Staff", account: "My account", overview: "Overview", retry: "Try again", loading: "Loading workspace…",
    confirm: "Confirm", cancel: "Cancel", working: "Working…", dismiss: "Dismiss notification", feedback: "Feedback",
    workspaceTitle: "Your staff workspace", availableModules: "Available administrative modules",
    summaryUnavailable: "Dashboard Summary unavailable", summaryRestricted: "Summary metrics are restricted by the current security policy.",
    trendsUnavailable: "Live Dashboard Trends disabled", trendsRestricted: "Trend data is pending release verification.",
    denied: "Your current role does not permit this page.", failed: "Please try again.",
    restricted: "This workspace is currently restricted under the security policy.",
    unavailable: "Access could not be verified. Please try again.",
    noRecords: "Records will appear here when available.", noMatches: "Try changing the search or filters.",
    details: "Details", orderDetails: "Order details", jobDetails: "Job details", productDetails: "Product details",
    editProduct: "Edit product", newProduct: "New product", newTemplate: "New template", shipmentDetails: "Shipment details",
    orderShipment: "Order shipment", paymentReview: "Payment review", paymentDetails: "Payment attempt",
    noModules: "No modules available", noModuleAccess: "Contact your security owner about workspace access.",
  },
  ur: {
    admin: "انتظامی پورٹل", workspace: "کام کی جگہ", commerce: "تجارت", production: "پیداوار",
    people: "صارفین", administration: "انتظامی امور", navigation: "عملے کی نیویگیشن",
    skip: "مواد پر جائیں", menu: "مینو", closeMenu: "مینو بند کریں", expand: "سائیڈ بار پھیلائیں", collapse: "سائیڈ بار سمیٹیں",
    breadcrumb: "صفحے کا راستہ", security: "اکاؤنٹ کی سکیورٹی", logout: "لاگ آؤٹ", roles: "تفویض کردہ کردار",
    staff: "عملہ", account: "میرا اکاؤنٹ", overview: "عملی جائزہ", retry: "دوبارہ کوشش کریں", loading: "کام کی جگہ لوڈ ہو رہی ہے…",
    confirm: "تصدیق کریں", cancel: "منسوخ کریں", working: "کارروائی جاری ہے…", dismiss: "اطلاع بند کریں", feedback: "اطلاعات",
    workspaceTitle: "عملے کی جائے کار", availableModules: "دستیاب انتظامی حصے",
    summaryUnavailable: "ڈیش بورڈ کا خلاصہ دستیاب نہیں", summaryRestricted: "موجودہ سکیورٹی پالیسی کے تحت خلاصے کے اعداد و شمار محدود ہیں۔",
    trendsUnavailable: "ڈیش بورڈ کے رجحانات غیر فعال ہیں", trendsRestricted: "رجحانات کے ڈیٹا کی دستیابی کے لیے تصدیق درکار ہے۔",
    denied: "آپ کے موجودہ کردار کو اس صفحے کی اجازت نہیں ہے۔", failed: "دوبارہ کوشش کریں۔",
    restricted: "موجودہ سکیورٹی پالیسی کے تحت یہ حصہ محدود ہے۔",
    unavailable: "رسائی کی تصدیق نہیں ہو سکی۔ دوبارہ کوشش کریں۔",
    noRecords: "دستیاب ہونے پر ریکارڈ یہاں نظر آئیں گے۔", noMatches: "تلاش یا فلٹر تبدیل کریں۔",
    details: "تفصیلات", orderDetails: "آرڈر کی تفصیلات", jobDetails: "پرنٹ کام کی تفصیلات", productDetails: "مصنوعات کی تفصیلات",
    editProduct: "مصنوعات میں ترمیم", newProduct: "نئی مصنوعات", newTemplate: "نیا سانچہ", shipmentDetails: "ترسیل کی تفصیلات",
    orderShipment: "آرڈر کی ترسیل", paymentReview: "ادائیگی کا جائزہ", paymentDetails: "ادائیگی کی کوشش",
    noModules: "کوئی کام کا حصہ دستیاب نہیں", noModuleAccess: "رسائی کے لیے اپنے سکیورٹی ذمہ دار سے رابطہ کریں۔",
  },
} as const;

export const adminStates = {
  noRecords: ["No records", "کوئی ریکارڈ نہیں", "file-text", "neutral"],
  noMatches: ["No matching results", "کوئی مماثل نتیجہ نہیں", "search", "neutral"],
  failed: ["Request failed", "درخواست ناکام رہی", "alert-circle", "danger"],
  denied: ["Access denied", "رسائی کی اجازت نہیں", "shield-alert", "warning"],
  restricted: ["Operation unavailable", "کارروائی دستیاب نہیں", "file-lock-2", "warning"],
  unavailable: ["Staff console unavailable", "عملے کا کنسول دستیاب نہیں", "activity", "info"],
} as const;

export const adminStatusLabels = {
  success: ["Successful", "کامیاب"],
  warning: ["Pending", "زیرِ التوا"],
  info: ["Processing", "کارروائی جاری ہے"],
  danger: ["Error", "خرابی"],
  neutral: ["Unknown status", "نامعلوم حالت"],
} as const;

const roleLabels: Record<string, readonly [string, string]> = {
  owner: ["Owner", "مالک"], operations: ["Operations", "عملیات"], finance: ["Finance", "مالیات"],
  support: ["Support", "معاونت"], security_admin: ["Security admin", "سکیورٹی منتظم"],
  superadmin: ["Superadmin", "اعلیٰ منتظم"], template_qa: ["Template QA", "سانچوں کی جانچ"],
};

export function adminRoleLabel(role: string, ur: boolean) {
  return roleLabels[role]?.[ur ? 1 : 0] ?? role;
}
