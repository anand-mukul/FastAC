import Link from "next/link";
import { ChartNoAxesColumn, Ticket } from "lucide-react";
import { PLAN_CORE_PASS, PLAN_FREE, type SubscriptionSummary } from "@/lib/api";
import { dailyQuota } from "@/lib/reporting";

export function AccountPanels({subscription: sub, loading, details = false}: {
  subscription: SubscriptionSummary | null;
  loading: boolean;
  details?: boolean;
}) {
  const quota = dailyQuota(sub);
  const paid = sub && sub.plan_id !== PLAN_FREE;
  const perPass = sub?.plan_id === PLAN_CORE_PASS;
  const expiry = paid && sub.current_period_end
    ? new Date(sub.current_period_end).toLocaleString("en-IN", {timeZone:"Asia/Kolkata",day:"numeric",month:"short",year:"numeric",hour:"numeric",minute:"2-digit"}) + " IST"
    : null;

  return <div className="account-panels">
    <section className="pass-panel">
      <svg viewBox="0 0 440 260" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
        {Array.from({length:30}, (_,index) => <path key={index}
          d={"M "+(455-index*7)+" -30 C "+(240+index*7)+" 72 "+(554-index*6)+" 167 "+(125+index*14)+" 300"} />)}
      </svg>
      <h2><Ticket size={20}/> Current plan</h2>
      <div>
        <p className="pass-name">{sub?.plan_name || (loading ? "Loading…" : "Unavailable")}</p>
        <p>{!sub ? " " : expiry ? (sub.cancel_at_period_end ? "Ends " : "Valid until ") + expiry :
          paid ? "One-time pass" : "Free access · No expiry"}</p>
      </div>
      <Link href="/dashboard/subscription">{paid ? "Manage plan" : "Compare plans"}</Link>
    </section>
    <section className="quota-panel">
      <h2><ChartNoAxesColumn size={19}/> AI requests</h2>
      {quota ? <>
        <div className="quota-count"><strong>{quota.remaining}</strong> of {quota.limit} remaining</div>
        <div className="meter" role="progressbar" aria-label="AI requests used" aria-valuenow={quota.percent}
          aria-valuetext={quota.used + " of " + quota.limit + " used"}>
          <div style={{width:quota.percent+"%"}}/>
        </div>
        <p>{quota.used} used {perPass ? "on this pass" : "today · Resets at midnight IST"}</p>
      </> : <p>{loading ? "Checking your usage…" : "Usage unavailable"}</p>}
      {details ? <p>{sub && sub.device_limit + " " + (sub.device_limit === 1 ? "device" : "devices") + " · " + sub.concurrent_session_limit + " simultaneous session" + (sub.concurrent_session_limit === 1 ? "" : "s")}</p>
        : <Link href="/dashboard/usage">Usage details</Link>}
    </section>
  </div>;
}
