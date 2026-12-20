// Mirror backend/app/services/rbac_service.py. API authorization remains server-side.
export function canManageUsers(role?: string) {
  return role === "ADMIN" || role === "SUPPORT_AGENT";
}

export function canManageBilling(role?: string) {
  return role === "ADMIN" || role === "FINANCE_OPS";
}

export function staffHome(role?: string) {
  if (role === "SUPPORT_AGENT") return "/admin/support";
  return canAccess(role, "/admin") ? "/admin" : null;
}

export function canAccess(role: string | undefined, path: string) {
  const analytics = canManageBilling(role) || role === "AUDITOR";
  if (/^\/admin\/users\/[^/]+$/.test(path))
    return analytics || canManageUsers(role);
  switch (path) {
    case "/admin/users":
    case "/admin/audit-logs":
      return analytics || canManageUsers(role);
    case "/admin/support":
      return canManageUsers(role);
    case "/admin/plans":
    case "/admin/coupons":
    case "/admin/subscriptions":
      return canManageBilling(role);
    case "/admin":
    case "/admin/payments":
    case "/admin/refunds":
    case "/admin/revenue":
    case "/admin/product-analytics":
    case "/admin/ai-analytics":
    case "/admin/jobs":
    case "/admin/system-health":
      return analytics;
    case "/admin/ai-providers":
    case "/admin/settings":
    case "/admin/feature-flags":
      return role === "ADMIN";
    default:
      return false;
  }
}
