"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  BadgeIndianRupee, ChartNoAxesCombined, Cpu, CreditCard, RefreshCw,
  RotateCcw, Users, ReceiptText, type LucideIcon,
} from "lucide-react";
import { adminApi, type AdminRevenueAnalytics } from "@/lib/api";
import { AdminStatCard } from "./admin-stat-card";
import { TrendPanel } from "./metric-charts";
import { Button } from "@/components/ui/button";

const money = new Intl.NumberFormat("en-IN", {style: "currency", currency:"INR", minimumFractionDigits: 2});
const inr = (value?: number) => value == null ? "—" : money.format(value);
const count = (value?: number) => value == null ? "—" : value.toLocaleString("en-IN");
const planNames: Record<string,string> = {PLAN_CORE_PASS:"Core", PLAN_AUTOPILOT_PASS:"AutoPilot", FREE:"Free"};
const palette = ["#008879","#eab56b","#6589cd","#a191b8"];

async function fetchReport(days: number, revenueOnly: boolean) {
  const [payments, customers, ai, health] = await Promise.allSettled([
    adminApi.getRevenueAnalytics(days),
    revenueOnly ? null : adminApi.getOverview(),
    revenueOnly ? null : adminApi.getAIDetailedAnalytics(days),
    revenueOnly ? null : adminApi.getSystemHealth(),
  ]);
  return {
    days,
    time: new Date().toLocaleTimeString("en-IN", {timeZone:"Asia/Kolkata", hour:"2-digit",minute:"2-digit"}),
    revenue: payments.status === "fulfilled" ? payments.value : null,
    overview: customers.status === "fulfilled" ? customers.value : null,
    costs: ai.status === "fulfilled" ? ai.value : null,
    services: health.status === "fulfilled" ? health.value : null,
    missing: [customers.status === "rejected" && "customers", payments.status === "rejected" && "payments",
      ai.status === "rejected" && "AI usage", health.status === "rejected" && "health"].filter(Boolean),
  };
}
type Report = Awaited<ReturnType<typeof fetchReport>>;

function Metric({title, value, detail, href, icon: Icon}: {
  title:string; value:string; detail:string; href:string; icon:LucideIcon
}) {
  return <Link className="report-metric" href={href}>
    <AdminStatCard title={title} value={value} subtitle={detail} icon={<Icon size={17}/>} />
  </Link>;
}

function PlanMix({revenue}: {revenue:AdminRevenueAnalytics}) {
  const rows = revenue.revenue_by_plan ?? [];
  const total = revenue.net_revenue_rupees ?? 0;
  const shares = rows.map(row => total ? row.revenue_rupees / total * 100 : 0);
  return <section className="report-panel plan-mix">
    <div className="report-heading"><h2>Sales by pass</h2><span>Net · INR</span></div>
    <div className="mix-ring">
      <svg viewBox="0 0 120 120" aria-hidden="true" fill="none" strokeWidth="11">
        <circle cx="60" cy="60" r="52" stroke="var(--muted)" />
        {rows.map(({plan}, i) => <circle key={plan} cx="60" cy="60" r="52" pathLength="100"
          stroke={palette[i%palette.length]} strokeDasharray={Math.max(0,shares[i]-(shares[i]===100?0:0.6))+" 100"}
          strokeDashoffset={-shares.slice(0,i).reduce((a,b)=>a+b,0)} transform="rotate(-90 60 60)"/>)}
      </svg>
      <div><strong>{count(revenue.captured_orders)}</strong><span>Captures</span></div>
    </div>
    <ul>{rows.map((row,i) => <li key={row.plan}>
      <i style={{background:palette[i%palette.length]}}/>
      <span>{planNames[row.plan] ?? row.plan}</span>
      <small>{total ? shares[i].toFixed(1)+"%" : "—"}</small><b>{inr(row.revenue_rupees)}</b>
    </li>)}</ul>
    {!rows.length && <p className="text-center text-sm text-muted-foreground">No sales recorded</p>}
  </section>;
}

function Operations({report}: {report:Report}) {
  const {overview, services, costs} = report;
  return <div className="report-bottom">
    <section className="report-panel">
      <div className="report-heading"><h2>Customer activity</h2><Link href="/admin/users">Users</Link></div>
      {overview ? [["Today",overview.active_users_daily],["Last 7 days",overview.active_users_weekly],["Last 30 days",overview.active_users_monthly]].map(([label,n])=>
        <div className="report-line" key={String(label)}><span>{String(label)}</span><b>{count(n as number)}</b></div>
      ) : <p>Activity unavailable</p>}
    </section>
    <section className="report-panel">
      <div className="report-heading"><h2>AI usage</h2><Link href="/admin/ai-analytics">View analytics</Link></div>
      <div className="report-line"><span>Tokens</span><b>{count(costs?.total_tokens_consumed)}</b></div>
      <div className="report-line"><span>Estimated cost</span><b>{inr(costs?.estimated_total_cost_inr)}</b></div>
      <div className="report-line"><span>Primary model</span><b>{costs?.active_primary_model || "—"}</b></div>
    </section>
    <section className="report-panel">
      <div className="report-heading"><h2>Operations</h2><Link href="/admin/system-health">System health</Link></div>
      <div className="report-line"><span>Database</span><b>{services?.database?.connected == null ? "—" : services.database.connected ? "Connected" : "Offline"}</b></div>
      <div className="report-line"><span>Active sessions</span><b>{count(services?.active_sessions_count)}</b></div>
      <div className="report-line"><span>Open tickets</span><b>{count(services?.unresolved_tickets_count)}</b></div>
    </section>
  </div>;
}

export function ReportingDashboard({revenueOnly=false}:{revenueOnly?:boolean}) {
  const [days,setDays] = useState(30);
  const [revision, setRevision] = useState(0);
  const [result,setResult] = useState<{report: Report; revision:number}>();
  const report = result?.report.days === days ? result.report : undefined;
  const refreshing = !report || revision !== result?.revision;
  useEffect(()=>{
    let live=true;
    void fetchReport(days,revenueOnly).then(report=>{ if(live) setResult({report,revision}); });
    return ()=>{live=false;};
  },[days,revision,revenueOnly]);
  const revenue=report?.revenue;
  const rows=revenue?.daily_revenue_timeline ?? [];
  const period = rows.length ? [rows[0],rows[rows.length-1]].map(item=>
    new Date(item.date+"T00:00:00+05:30").toLocaleDateString("en-GB",{day:"numeric",month:"short",timeZone:"Asia/Kolkata"})
  ).join(" – ") : "Last "+days+" days";
  const dayData=rows.map(item=>({date:item.date,revenue:item.amount_rupees,payments:item.payment_count}));
  return <div className="report" aria-busy={refreshing}>
    <div className="report-top">
      <div><h1>{revenueOnly?"Revenue":"Overview"}</h1>
        <p>{period} · IST {report && " · Updated "+report.time}</p></div>
      <div className="flex items-center gap-2">
        <div className="date-switch" role="group" aria-label="Reporting period">
          {[7,30,90].map(n=><button key={n} aria-pressed={days===n} onClick={()=>setDays(n)}>{n} days</button>)}
        </div>
        <Button variant="outline" size="icon" aria-label="Refresh" title="Refresh" disabled={refreshing}
          onClick={()=>setRevision(v=>v+1)}><RefreshCw className={refreshing?"animate-spin":""}/></Button>
      </div>
    </div>
    {!!report?.missing.length && <p className="report-alert" role="alert">Unavailable: {report.missing.join(", ")}. Refresh to try again.</p>}
    {!report ? <div className="report-panel h-80 animate-pulse" role="status">Loading report…</div> : <>
      <div className="report-metrics">
        {revenueOnly ? <>
          <Metric title="Gross collections" href="/admin/payments" value={inr(revenue?.gross_collected_rupees)} detail="Before refunds" icon={BadgeIndianRupee}/>
          <Metric title="Refunds" href="/admin/refunds" value={inr(revenue?.total_refunds_rupees)} detail="Against these sales" icon={RotateCcw}/>
          <Metric title="Capture rate" href="/admin/payments" value={revenue?.payment_success_rate == null ? "—" : revenue.payment_success_rate+"%"} detail={count(revenue?.failed_orders)+" failed orders"} icon={ChartNoAxesCombined}/>
          <Metric title="Paying customers" href="/admin/users" value={count(revenue?.total_paying_customers)} detail="After full refunds" icon={Users}/>
        </> : <>
          <Metric title="Customers" href="/admin/users" value={count(report.overview?.total_users as number)} detail="Registered · all time" icon={Users}/>
          <Metric title="Active paid passes" href="/admin/payments" value={count(revenue?.active_paid_subscriptions)} detail="Current · excludes grants" icon={CreditCard}/>
          <Metric title="Captured orders" href="/admin/payments" value={count(revenue?.captured_orders)} detail={inr(revenue?.gross_collected_rupees)+" gross"} icon={ReceiptText}/>
          <Metric title="AI cost" href="/admin/ai-analytics" value={inr(report.costs?.estimated_total_cost_inr)} detail={"Estimated · "+days+" days"} icon={Cpu}/>
        </>}
      </div>
      {revenue && <div className="report-visuals">
        <section className="report-graph report-panel">
          <div className="report-heading"><h2>Net collections</h2>
            <Link href={revenueOnly?"/admin/payments":"/admin/revenue"}>{revenueOnly?"Payments":"Revenue"}</Link>
          </div>
          <div className="report-total">{inr(revenue.net_revenue_rupees)}</div>
          <p>{inr(revenue.gross_collected_rupees)} gross · {inr(revenue.total_refunds_rupees)} refunded</p>
          <div className="report-trend"><TrendPanel data={dayData} label="Net collections"/></div>
        </section>
        <PlanMix revenue={revenue}/>
      </div>}
      {revenueOnly && revenue && <section className="report-panel">
        <div className="report-heading"><h2>How to read this report</h2></div>
        <p className="text-sm leading-relaxed text-muted-foreground">Sales use the capture date in IST. Refunds adjust the original sale, including refunds issued later. Net collections exclude refunds and are before gateway fees and taxes. Capture rate counts captured orders divided by captured and failed orders. Failed orders use their creation date. Pending orders are excluded.</p>
      </section>}
      {!revenueOnly && <Operations report={report}/>}
    </>}
  </div>;
}
