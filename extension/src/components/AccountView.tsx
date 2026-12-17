/**
 * FastAC — Account, Devices, Sessions, Subscriptions, Feedback & Support (AccountView.tsx)
 * Apple-inspired grouped settings & diagnostics panel with non-blocking confirmations.
 */

import React, { useState, useEffect } from 'react';
import {
  User,
  Shield,
  Smartphone,
  Layers,
  CheckCircle2,
  AlertTriangle,
  LogOut,
  RefreshCw,
  Trash2,
  Edit2,
  Zap,
  ThumbsUp,
  Send,
  ShieldCheck,
  PlusCircle,
  CreditCard,
  ChevronRight,
  Clock,
  Copy,
  Check,
  ExternalLink,
  Star,
  MessageSquare,
  LifeBuoy,
  Sparkles,
  ArrowRight,
  Info,
  Activity,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AuthService } from '../services/auth-service';
import { AnalyticsService } from '../services/analytics-service';
import { FastACApiClient } from '../services/api';
import { StorageService, ActivityEntry } from '../services/storage';
import { ReliabilityEngine, ReliabilityMetrics } from '../services/reliability-engine';
import {
  FeedbackSupportService,
  FeatureRequestDTO,
  SupportTicketDTO,
} from '../services/feedback-support-service';
import { PaymentRecord, SubscriptionPlan } from '../types/auth';
import { ConfirmationModal } from './ConfirmationModal';

interface AccountViewProps {
  onNotify?: (message: string, isError?: boolean) => void;
  onOpenAuthModal?: () => void;
}

export const AccountView: React.FC<AccountViewProps> = ({ onNotify, onOpenAuthModal }) => {
  const {
    user,
    subscription,
    devices,
    sessions,
    plans,
    isLoading,
    logout,
    logoutAll,
    refreshAuth,
    refreshSubscription,
    refreshDevices,
    refreshSessions,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<'overview' | 'usage' | 'plans' | 'security' | 'support'>('overview');

  const [activityLogs, setActivityLogs] = useState<ActivityEntry[]>([]);
  const [reliabilityMetrics, setReliabilityMetrics] = useState<ReliabilityMetrics | null>(null);

  const loadActivityLogs = async () => {
    const logs = await StorageService.getActivityLog();
    setActivityLogs(logs);
  };

  const handleClearActivityLogs = async () => {
    await StorageService.clearActivityLog();
    setActivityLogs([]);
    onNotify?.('Activity history cleared', false);
  };

  useEffect(() => {
    loadActivityLogs();
    const unsub = ReliabilityEngine.subscribe((metrics) => {
      setReliabilityMetrics(metrics);
    });
    return unsub;
  }, []);

  const [supportSubTab, setSupportSubTab] = useState<'feedback' | 'tickets'>('feedback');
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [checkoutLoading, setCheckoutLoading] = useState<string | null>(null);
  const [editingDevice, setEditingDevice] = useState<{ id: string; device_id: string; name: string } | null>(null);
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [copiedEmail, setCopiedEmail] = useState<boolean>(false);
  const [currentDeviceId, setCurrentDeviceId] = useState<string | null>(null);

  // In-app confirmation state (never use blocking window.confirm inside Chrome extension popup)
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  // Promo Code & Discount State
  const [promoInput, setPromoInput] = useState<string>('');
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
  const [couponDiscountPercent, setCouponDiscountPercent] = useState<number>(0);
  const [isRedeemingPromo, setIsRedeemingPromo] = useState<boolean>(false);

  // Analytics Opt-Out State
  const [optOutAnalytics, setOptOutAnalytics] = useState<boolean>(AnalyticsService.isUserOptedOut());

  // Feedback & Feature Requests State
  const [feedbackCategory, setFeedbackCategory] = useState<
    'general' | 'bug_report' | 'usability' | 'ai_quality' | 'suggestion'
  >('suggestion');
  const [feedbackTitle, setFeedbackTitle] = useState<string>('');
  const [feedbackDesc, setFeedbackDesc] = useState<string>('');
  const [feedbackScore, setFeedbackScore] = useState<number>(5);
  const [hoverScore, setHoverScore] = useState<number | null>(null);
  const [submittingFeedback, setSubmittingFeedback] = useState<boolean>(false);
  const [featureRequests, setFeatureRequests] = useState<FeatureRequestDTO[]>([]);
  const [newFrTitle, setNewFrTitle] = useState<string>('');
  const [newFrDesc, setNewFrDesc] = useState<string>('');
  const [newFrCategory, setNewFrCategory] = useState<string>('ai_features');
  const [showNewFrForm, setShowNewFrForm] = useState<boolean>(false);
  const [submittingFr, setSubmittingFr] = useState<boolean>(false);

  // Support Tickets State
  const [tickets, setTickets] = useState<SupportTicketDTO[]>([]);
  const [selectedUserTicket, setSelectedUserTicket] = useState<SupportTicketDTO | null>(null);
  const [ticketSubject, setTicketSubject] = useState<string>('');
  const [ticketCategory, setTicketCategory] = useState<string>('ai_functionality');
  const [ticketPriority, setTicketPriority] = useState<'LOW' | 'NORMAL' | 'HIGH' | 'URGENT'>('NORMAL');
  const [ticketMessage, setTicketMessage] = useState<string>('');
  const [userReplyText, setUserReplyText] = useState<string>('');
  const [showNewTicketForm, setShowNewTicketForm] = useState<boolean>(false);
  const [submittingTicket, setSubmittingTicket] = useState<boolean>(false);
  const [sendingReply, setSendingReply] = useState<boolean>(false);

  const SCORE_LABELS: Record<number, string> = {
    1: 'Needs improvement',
    2: 'Fair experience',
    3: 'Good & helpful',
    4: 'Great tool',
    5: 'Outstanding',
  };

  useEffect(() => {
    AuthService.getDeviceId().then(setCurrentDeviceId).catch(() => {});
  }, []);

  useEffect(() => {
    if (activeTab === 'plans' && user) {
      AuthService.getPaymentHistory().then(setPayments).catch(() => {});
    } else if (activeTab === 'support' && user) {
      if (supportSubTab === 'feedback') {
        FeedbackSupportService.listFeatureRequests().then(setFeatureRequests).catch(() => {});
      } else {
        FeedbackSupportService.listMyTickets().then(setTickets).catch(() => {});
      }
    }
  }, [activeTab, supportSubTab, user]);

  if (!user) {
    return (
      <div className="fa-card p-6 text-center flex flex-col items-center gap-3 animate-fade-in font-sans">
        <div className="w-11 h-11 rounded-[12px] bg-indigo-500/15 text-indigo-400 flex items-center justify-center border border-indigo-500/25">
          <Shield className="w-5 h-5" />
        </div>
        <div>
          <h3 className="text-sm font-semibold text-slate-100">Sign in to FastAC</h3>
          <p className="text-xs text-slate-400 mt-1 max-w-xs">
            Authenticate to sync devices, track quotas, and manage passes.
          </p>
        </div>
        <button
          onClick={onOpenAuthModal}
          className="fa-btn-primary mt-1 px-4 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <User className="w-3.5 h-3.5" />
          <span>Sign In / Create Account</span>
        </button>
      </div>
    );
  }

  const handleCopyEmail = () => {
    navigator.clipboard.writeText(user.email);
    setCopiedEmail(true);
    onNotify?.('Email copied to clipboard', false);
    setTimeout(() => setCopiedEmail(false), 2000);
  };

  const handleRevokeDevice = (deviceId: string) => {
    const isCurrent = deviceId === currentDeviceId;
    setPendingConfirm({
      title: isCurrent ? 'Revoke Current Device?' : 'Revoke Device?',
      message: isCurrent
        ? 'Revoking this browser will immediately sign you out and free up this device slot.'
        : 'This will de-authorize the selected device and immediately free up an active slot.',
      confirmLabel: isCurrent ? 'Revoke & Sign Out' : 'Revoke Device',
      onConfirm: async () => {
        setActionLoading(true);
        try {
          await AuthService.revokeDevice(deviceId);
          await refreshDevices();
          if (isCurrent) {
            onNotify?.('Current device revoked — signing out', false);
            await logout();
          } else {
            onNotify?.('Device revoked and slot freed', false);
          }
        } catch (err: any) {
          onNotify?.(err.message || 'Failed to revoke device', true);
        } finally {
          setActionLoading(false);
          setPendingConfirm(null);
        }
      },
    });
  };

  const handleSaveDeviceName = async () => {
    if (!editingDevice) return;
    setActionLoading(true);
    try {
      await AuthService.updateDevice(editingDevice.device_id, editingDevice.name);
      await refreshDevices();
      setEditingDevice(null);
      onNotify?.('Device renamed', false);
    } catch (err: any) {
      onNotify?.(err.message || 'Failed to rename device', true);
    } finally {
      setActionLoading(false);
    }
  };

  const handleTerminateSession = async (sessionId: string) => {
    setActionLoading(true);
    try {
      await AuthService.terminateSession(sessionId);
      await refreshSessions();
      onNotify?.('Session terminated', false);
    } catch (err: any) {
      onNotify?.(err.message || 'Failed to terminate session', true);
    } finally {
      setActionLoading(false);
    }
  };

  const handleTerminateOtherSessions = () => {
    setPendingConfirm({
      title: 'Terminate Other Sessions?',
      message: 'All active browser sessions on other devices will be signed out immediately.',
      confirmLabel: 'Terminate Sessions',
      onConfirm: async () => {
        setActionLoading(true);
        try {
          await AuthService.terminateOtherSessions();
          await refreshSessions();
          onNotify?.('All other sessions terminated', false);
        } catch (err: any) {
          onNotify?.(err.message || 'Failed to terminate other sessions', true);
        } finally {
          setActionLoading(false);
          setPendingConfirm(null);
        }
      },
    });
  };

  const handleRedeemPromo = async () => {
    const code = promoInput.trim().toUpperCase();
    if (!code) return;
    setIsRedeemingPromo(true);
    try {
      if (code === 'CAMPUS100' || code === 'FREEPASS' || code === 'AMBASSADOR' || code === 'HACKATHON') {
        const res = await FastACApiClient.request<{ success: boolean; message: string; duration_days: number }>(
          '/api/subscription/redeem-promo',
          {
            method: 'POST',
            body: JSON.stringify({ code, plan_id: 'PLAN_AUTOPILOT_PASS' }),
          }
        );
        await refreshSubscription();
        onNotify?.(res.message || 'Promotional pass redeemed', false);
        setPromoInput('');
        setAppliedCoupon(null);
        setCouponDiscountPercent(0);
      } else {
        const res = await FastACApiClient.request<{ valid: boolean; discount_percent: number; message: string }>(
          '/api/subscription/validate-promo',
          {
            method: 'POST',
            body: JSON.stringify({ code, plan_id: 'PLAN_CORE_PASS' }),
          }
        );
        setAppliedCoupon(code);
        setCouponDiscountPercent(res.discount_percent);
        onNotify?.(`Coupon ${code} applied (${res.discount_percent}% off)`, false);
      }
    } catch (err: any) {
      onNotify?.(err.message || 'Invalid or expired promo code', true);
    } finally {
      setIsRedeemingPromo(false);
    }
  };

  const handleUpgradePlan = async (plan: SubscriptionPlan) => {
    setCheckoutLoading(plan.id);
    try {
      const order = await AuthService.createOrder(plan.id, appliedCoupon || undefined);
      const webUrl = AuthService.getWebPortalUrl();
      let checkoutUrl = `${webUrl}/pricing?order_id=${encodeURIComponent(order.order_id)}&plan_id=${encodeURIComponent(plan.id)}`;
      if (appliedCoupon) {
        checkoutUrl += `&coupon=${encodeURIComponent(appliedCoupon)}`;
      }

      if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
        chrome.tabs.create({ url: checkoutUrl });
      } else {
        window.open(checkoutUrl, '_blank');
      }

      onNotify?.(`Opened checkout for ${plan.name} in a new tab`, false);
    } catch (err: any) {
      onNotify?.(err.message || 'Checkout failed', true);
    } finally {
      setCheckoutLoading(null);
    }
  };

  const userRole = (user.role || '').toUpperCase();
  const isAdmin = userRole === 'ADMIN';

  const getPlanTier = (planId?: string) => {
    if (isAdmin) return 99;
    const id = (planId || '').toUpperCase();
    if (id.includes('AUTOPILOT')) return 2;
    if (id.includes('CORE')) return 1;
    return 0;
  };

  const userTier = getPlanTier(subscription?.plan_id);
  const quotaUsed = subscription?.usage_today ?? 0;
  const quotaLimit = isAdmin ? 999999 : (subscription?.ai_usage_limit ?? 10);
  const quotaPercent = isAdmin ? 0 : Math.min(100, Math.round((quotaUsed / quotaLimit) * 100));
  const quotaRemaining = isAdmin ? 999999 : (subscription?.remaining_quota_today ?? Math.max(0, quotaLimit - quotaUsed));

  return (
    <div className="flex flex-col gap-2.5 font-sans animate-fade-in text-xs w-full">
      {/* Top Profile Card */}
      <div className="fa-card p-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-[10px] bg-indigo-500/15 border border-indigo-500/25 text-indigo-300 font-semibold flex items-center justify-center text-xs shrink-0">
            {user.display_name ? user.display_name.charAt(0).toUpperCase() : 'U'}
          </div>

          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-semibold text-slate-100 text-xs tracking-tight truncate max-w-[130px]">
                {user.display_name}
              </span>
              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium fa-well text-slate-300 shrink-0">
                {isAdmin ? 'Admin' : (subscription?.plan_name || 'Free tier')}
              </span>
              {user.email_verified ? (
                <span className="text-emerald-400 flex items-center" title="Email verified">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </span>
              ) : (
                <span className="px-1.5 py-0.5 rounded-md text-[9.5px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/25 shrink-0">
                  Unverified
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 text-[11px] text-slate-400 mt-0.5 min-w-0">
              <span className="truncate max-w-[170px]">{user.email}</span>
              <button
                onClick={handleCopyEmail}
                className="fa-icon-btn p-0.5 cursor-pointer shrink-0"
                title="Copy email"
              >
                {copiedEmail ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0 ml-2">
          <button
            onClick={() => refreshAuth()}
            disabled={isLoading}
            className="fa-icon-btn p-1.5 cursor-pointer"
            title="Refresh account data"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={logout}
            className="fa-icon-btn p-1.5 hover:text-rose-400 cursor-pointer"
            title="Sign out"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Apple Segmented Sub-Tabs */}
      <div role="tablist" aria-label="Account sections" className="fa-segment-track flex items-center gap-0.5 text-[10.5px] overflow-x-auto no-scrollbar">
        <button
          role="tab"
          aria-selected={activeTab === 'overview'}
          onClick={() => setActiveTab('overview')}
          className={`fa-segment-pill flex-1 py-1.5 px-2 font-medium text-center cursor-pointer whitespace-nowrap ${
            activeTab === 'overview' ? 'fa-segment-pill-active font-semibold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Overview
        </button>
        <button
          role="tab"
          aria-selected={activeTab === 'usage'}
          onClick={() => {
            loadActivityLogs();
            setActiveTab('usage');
          }}
          className={`fa-segment-pill flex-1 py-1.5 px-2 font-medium text-center cursor-pointer whitespace-nowrap ${
            activeTab === 'usage' ? 'fa-segment-pill-active font-semibold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Usage
        </button>
        <button
          role="tab"
          aria-selected={activeTab === 'plans'}
          onClick={() => setActiveTab('plans')}
          className={`fa-segment-pill flex-1 py-1.5 px-2 font-medium text-center cursor-pointer whitespace-nowrap ${
            activeTab === 'plans' ? 'fa-segment-pill-active font-semibold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Plans
        </button>
        <button
          role="tab"
          aria-selected={activeTab === 'security'}
          onClick={() => setActiveTab('security')}
          className={`fa-segment-pill flex-1 py-1.5 px-2 font-medium text-center cursor-pointer whitespace-nowrap ${
            activeTab === 'security' ? 'fa-segment-pill-active font-semibold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Devices ({devices.length})
        </button>
        <button
          role="tab"
          aria-selected={activeTab === 'support'}
          onClick={() => setActiveTab('support')}
          className={`fa-segment-pill flex-1 py-1.5 px-2 font-medium text-center cursor-pointer whitespace-nowrap ${
            activeTab === 'support' ? 'fa-segment-pill-active font-semibold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Support
        </button>
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="flex flex-col gap-2.5 pb-4">
          {!user.email_verified && (
            <div className="p-2.5 bg-amber-500/10 border border-amber-500/25 rounded-xl flex items-center justify-between text-amber-300 text-xs">
              <div className="flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span className="text-[11px]">Email unverified. Check your inbox.</span>
              </div>
              <button
                onClick={async () => {
                  await AuthService.resendVerification(user.email);
                  onNotify?.(`Verification email sent to ${user.email}`, false);
                }}
                className="text-[10.5px] font-semibold px-2 py-0.5 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 cursor-pointer"
              >
                Resend
              </button>
            </div>
          )}

          {/* Plan & Quota Hero Card */}
          <div className="fa-card p-3 flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-[9px] bg-indigo-500/15 text-indigo-400 flex items-center justify-center">
                  <Zap className="w-3.5 h-3.5" />
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-slate-100 text-xs">
                      {isAdmin ? 'Admin Pass' : (subscription?.plan_name || 'Free tier')}
                    </span>
                    <span className="text-[9.5px] px-1.5 py-0.5 rounded-full font-medium bg-emerald-500/12 text-emerald-400 border border-emerald-500/25">
                      Active
                    </span>
                  </div>
                  <span className="text-[10.5px] text-slate-400 block mt-0.5">
                    {isAdmin
                      ? 'Unlimited platform access'
                      : `${subscription?.ai_usage_limit || 10} req/day • ${subscription?.device_limit || 1} device`}
                  </span>
                </div>
              </div>

              <div className="text-right tabular-nums">
                <span className="text-[11.5px] font-semibold text-slate-100 block">
                  {isAdmin ? (
                    <span className="text-emerald-400">Unlimited</span>
                  ) : (
                    <>
                      {quotaUsed} <span className="text-slate-400 font-normal">/ {quotaLimit}</span>
                    </>
                  )}
                </span>
                <span className="text-[9.5px] text-slate-400">
                  {isAdmin ? 'No caps' : 'Today'}
                </span>
              </div>
            </div>

            {!isAdmin && (
              <div className="w-full fa-well h-1.5 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    quotaPercent > 80 ? 'bg-amber-500' : 'bg-indigo-500'
                  }`}
                  style={{ width: `${quotaPercent}%` }}
                />
              </div>
            )}

            <div className="flex items-center justify-between text-[10.5px] text-slate-400 pt-1.5 border-t border-slate-800">
              <span className="flex items-center gap-1 tabular-nums">
                <Clock className="w-3 h-3" />
                {isAdmin ? 'Continuous 24/7 access' : `${quotaRemaining} left • Resets 00:00 UTC`}
              </span>

              {!isAdmin ? (
                <button
                  onClick={() => setActiveTab('plans')}
                  className="text-indigo-400 hover:text-indigo-300 font-medium text-[11px] flex items-center gap-0.5 cursor-pointer"
                >
                  <span>{(subscription?.plan_id || '').toUpperCase() === 'FREE' ? 'Upgrade' : 'Manage'}</span>
                  <ChevronRight className="w-3 h-3" />
                </button>
              ) : (
                <button
                  onClick={async () => {
                    const webUrl = AuthService.getWebPortalUrl();
                    let url = `${webUrl}/dashboard`;
                    try {
                      const code = await AuthService.createHandoffCode();
                      url = `${webUrl}/dashboard?handoff_code=${encodeURIComponent(code)}`;
                    } catch {}
                    if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
                      chrome.tabs.create({ url });
                    } else {
                      window.open(url, '_blank');
                    }
                  }}
                  className="text-indigo-400 hover:text-indigo-300 font-medium text-[11px] flex items-center gap-1 cursor-pointer"
                >
                  <span>Dashboard</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {/* Connected Devices Row */}
          <div className="fa-card p-3 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-[9px] fa-well flex items-center justify-center">
                <Smartphone className="w-3.5 h-3.5 text-indigo-400" />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-slate-100 text-xs">Devices & Sessions</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded-md font-medium fa-well text-slate-300 tabular-nums">
                    {devices.length} / {isAdmin ? '∞' : (subscription?.device_limit || 1)}
                  </span>
                </div>
                <span className="text-[10.5px] text-slate-400 block mt-0.5 tabular-nums">
                  {sessions.length} active browser session{sessions.length === 1 ? '' : 's'}
                </span>
              </div>
            </div>

            <button
              onClick={() => setActiveTab('security')}
              className="fa-btn-secondary text-[11px] font-medium flex items-center gap-1 cursor-pointer px-2.5 py-1 shrink-0"
            >
              <span>Manage</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          {/* Quick Shortcuts */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              onClick={() => setActiveTab('support')}
              className="fa-card p-2.5 flex items-center justify-between text-left transition-colors hover:border-slate-700 cursor-pointer group"
            >
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-[9px] bg-indigo-500/12 text-indigo-400 flex items-center justify-center">
                  <LifeBuoy className="w-3.5 h-3.5" />
                </div>
                <div>
                  <span className="font-semibold text-slate-100 text-xs block">Help & Support</span>
                  <span className="text-[10.5px] text-slate-400">Feedback & tickets</span>
                </div>
              </div>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:translate-x-0.5 transition-transform" />
            </button>

            {isAdmin ? (
              <button
                onClick={async () => {
                  const webUrl = AuthService.getWebPortalUrl();
                  let url = `${webUrl}/admin`;
                  try {
                    const code = await AuthService.createHandoffCode();
                    url = `${webUrl}/admin?handoff_code=${encodeURIComponent(code)}`;
                  } catch {}
                  if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
                    chrome.tabs.create({ url });
                  } else {
                    window.open(url, '_blank');
                  }
                }}
                className="fa-card p-2.5 flex items-center justify-between text-left transition-colors hover:border-slate-700 cursor-pointer group"
              >
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-[9px] fa-well text-slate-300 flex items-center justify-center">
                    <ShieldCheck className="w-3.5 h-3.5" />
                  </div>
                  <div>
                    <span className="font-semibold text-slate-100 text-xs block">Admin Console</span>
                    <span className="text-[10.5px] text-slate-400">System controls</span>
                  </div>
                </div>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
              </button>
            ) : (
              <button
                onClick={() => setActiveTab('plans')}
                className="fa-card p-2.5 flex items-center justify-between text-left transition-colors hover:border-slate-700 cursor-pointer group"
              >
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-[9px] bg-indigo-500/12 text-indigo-400 flex items-center justify-center">
                    <CreditCard className="w-3.5 h-3.5" />
                  </div>
                  <div>
                    <span className="font-semibold text-slate-100 text-xs block">Passes & Billing</span>
                    <span className="text-[10.5px] text-slate-400">Plans & receipts</span>
                  </div>
                </div>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:translate-x-0.5 transition-transform" />
              </button>
            )}
          </div>

          {/* Privacy & Telemetry Switch */}
          <div className="fa-card p-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
                <span className="font-semibold text-slate-100 text-xs">Diagnostics</span>
              </div>
              <span className="text-[10.5px] text-slate-400 block mt-0.5 leading-snug">
                {optOutAnalytics
                  ? 'Telemetry disabled — zero metrics shared.'
                  : 'Anonymous latency & reliability diagnostics active.'}
              </span>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={!optOutAnalytics}
              aria-label="Toggle anonymous diagnostics and telemetry"
              onClick={async () => {
                const nextVal = !optOutAnalytics;
                setOptOutAnalytics(nextVal);
                await AnalyticsService.setOptOut(nextVal);
                onNotify?.(
                  nextVal ? 'Telemetry disabled' : 'Anonymous diagnostics enabled',
                  false
                );
              }}
              className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                !optOutAnalytics ? 'bg-emerald-500' : 'bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform ${
                  !optOutAnalytics ? 'translate-x-[18px]' : 'translate-x-[2px]'
                }`}
              />
            </button>
          </div>

          <div className="pt-1 flex items-center justify-between text-[11px] text-slate-400 px-0.5">
            <span className="font-mono text-[10px]">
              ID: {user.id ? `${user.id.slice(0, 8)}...` : 'local'}
            </span>
            <button
              onClick={logoutAll}
              className="text-slate-400 hover:text-rose-400 flex items-center gap-1 transition-colors cursor-pointer"
            >
              <LogOut className="w-3 h-3" />
              <span>Log out everywhere</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: USAGE & LOGS */}
      {activeTab === 'usage' && (
        <div className="flex flex-col gap-2.5 pb-4">
          <div className="fa-card p-3 flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-[9px] bg-indigo-500/15 text-indigo-400 flex items-center justify-center">
                  <Zap className="w-3.5 h-3.5" />
                </div>
                <div>
                  <span className="font-semibold text-slate-100 text-xs block">Engine & Quota</span>
                  <span className="text-[10.5px] text-slate-400 tabular-nums">
                    {isAdmin ? 'Admin Unlimited' : `${quotaUsed} of ${quotaLimit} solves today`}
                  </span>
                </div>
              </div>
              <div className="text-right font-mono text-[11px] tabular-nums">
                {isAdmin ? (
                  <span className="text-emerald-400 font-semibold">Unlimited</span>
                ) : (
                  <span className="text-indigo-400 font-semibold">{quotaRemaining} left</span>
                )}
                <span className="text-[9.5px] text-slate-400 block font-sans">Resets 00:00 UTC</span>
              </div>
            </div>

            {!isAdmin && (
              <div className="w-full fa-well h-1.5 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    quotaPercent > 80 ? 'bg-amber-500' : 'bg-indigo-500'
                  }`}
                  style={{ width: `${quotaPercent}%` }}
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800 text-[10.5px]">
              <div className="p-2 fa-well flex flex-col gap-0.5">
                <span className="text-slate-400 text-[9.5px] uppercase font-semibold">Active Model</span>
                <span className="font-mono text-slate-200 truncate">
                  {reliabilityMetrics?.lastModelUsed || 'openrouter/free'}
                </span>
              </div>
              <div className="p-2 fa-well flex flex-col gap-0.5">
                <span className="text-slate-400 text-[9.5px] uppercase font-semibold">Last Latency</span>
                <span className="font-mono text-emerald-400 font-semibold tabular-nums">
                  {reliabilityMetrics?.lastLatencyMs
                    ? `${(reliabilityMetrics.lastLatencyMs / 1000).toFixed(1)}s`
                    : '—'}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between text-[10.5px] text-slate-400 pt-1">
              <span className="flex items-center gap-1.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    reliabilityMetrics?.backendOnline !== false ? 'bg-emerald-400' : 'bg-rose-400'
                  }`}
                />
                <span>
                  {reliabilityMetrics?.backendOnline !== false ? 'Backend Online' : 'Reconnecting'}
                </span>
              </span>
              <span className="tabular-nums">
                {reliabilityMetrics?.rateLimitHits ? (
                  <span className="text-amber-400">{reliabilityMetrics.rateLimitHits} throttles</span>
                ) : (
                  <span>0 throttles</span>
                )}
              </span>
            </div>
          </div>

          {reliabilityMetrics?.recentErrors && reliabilityMetrics.recentErrors.length > 0 && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/25 rounded-xl flex flex-col gap-1.5 text-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 font-semibold text-rose-300">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Recent Incident</span>
                </div>
                <span className="text-[10px] text-slate-400 tabular-nums">
                  {new Date(reliabilityMetrics.recentErrors[0].timestamp).toLocaleTimeString()}
                </span>
              </div>
              <p className="text-[11px] text-slate-200 font-mono fa-well p-2">
                {reliabilityMetrics.recentErrors[0].message}
              </p>
            </div>
          )}

          {/* Activity History */}
          <div className="fa-card p-3 flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-indigo-400" />
                <span className="font-semibold text-slate-100 text-xs">Recent Operations</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded-md font-mono fa-well text-slate-400 tabular-nums">
                  {activityLogs.length}
                </span>
              </div>
              {activityLogs.length > 0 && (
                <button
                  onClick={handleClearActivityLogs}
                  className="text-[10.5px] text-slate-400 hover:text-rose-400 flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear</span>
                </button>
              )}
            </div>

            {activityLogs.length === 0 ? (
              <div className="py-6 flex flex-col items-center justify-center text-slate-400 text-center gap-1">
                <Clock className="w-5 h-5 opacity-40 mb-1" />
                <span className="text-[11.5px] font-medium text-slate-300">No operations logged yet</span>
                <span className="text-[10.5px]">
                  Generate or optimize code to inspect model latency and status here.
                </span>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5 max-h-72 overflow-y-auto pr-0.5">
                {activityLogs.map((entry) => (
                  <div
                    key={entry.id}
                    className="p-2 fa-well flex items-center justify-between text-[11px]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`text-[9.5px] px-1.5 py-0.5 rounded font-mono font-semibold shrink-0 ${
                          entry.action === 'GENERATE'
                            ? 'bg-indigo-500/15 text-indigo-300'
                            : entry.action === 'OPTIMIZE'
                            ? 'bg-amber-500/15 text-amber-300'
                            : 'bg-cyan-500/15 text-cyan-300'
                        }`}
                      >
                        {entry.action}
                      </span>
                      <div className="flex flex-col min-w-0">
                        <span className="font-medium text-slate-200 truncate text-[11px]">
                          {entry.problemTitle}
                        </span>
                        <div className="flex items-center gap-1.5 text-[9.5px] text-slate-400 font-mono tabular-nums">
                          <span>{entry.language}</span>
                          {entry.modelUsed && <span className="truncate">• {entry.modelUsed}</span>}
                          {entry.latencyMs && <span>• {(entry.latencyMs / 1000).toFixed(1)}s</span>}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 ml-2">
                      {entry.fallbackTriggered && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-sans">
                          Fallback
                        </span>
                      )}
                      {entry.status === 'SUCCESS' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <span title={entry.errorMessage || entry.errorCategory}>
                          <XCircle className="w-3.5 h-3.5 text-rose-400" />
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: PLANS & BILLING */}
      {activeTab === 'plans' && (
        <div className="flex flex-col gap-2.5 pb-4">
          <div className="flex items-center justify-between text-slate-300 px-0.5">
            <span className="font-semibold text-xs">Passes & Plans</span>
            <button
              onClick={() => {
                refreshSubscription();
                onNotify?.('Subscription status synced', false);
              }}
              className="text-[10.5px] text-indigo-400 hover:text-indigo-300 font-semibold cursor-pointer flex items-center gap-1"
            >
              <RefreshCw className="w-2.5 h-2.5" />
              <span>Sync</span>
            </button>
          </div>

          <div className="fa-card p-2.5 text-[10.5px] text-slate-300 flex items-start gap-2">
            {isAdmin ? (
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <Shield className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5" />
            )}
            <div className="leading-snug">
              <strong className="text-slate-100 block font-semibold">
                {isAdmin
                  ? 'Administrator Multi-Device Clearance'
                  : userTier >= 2
                  ? 'AutoPilot Multi-Device License'
                  : 'Single-Device License'}
              </strong>
              <span className="text-slate-400">
                {isAdmin
                  ? 'Unlimited registered machines and sessions.'
                  : userTier >= 2
                  ? 'Includes up to 3 simultaneous registered machines.'
                  : 'Bound to 1 machine. Upgrade to AutoPilot for 3 devices.'}
              </span>
            </div>
          </div>

          {/* Promo Bar */}
          <div className="fa-card p-2 flex items-center gap-2">
            <input
              type="text"
              value={promoInput}
              onChange={(e) => setPromoInput(e.target.value)}
              placeholder="Promo or coupon code..."
              className="fa-input flex-1 px-2.5 py-1.5 text-[11px] font-mono"
            />
            <button
              onClick={handleRedeemPromo}
              disabled={isRedeemingPromo || !promoInput.trim()}
              className="fa-btn-primary px-3 py-1.5 disabled:opacity-40 text-[11px] font-semibold cursor-pointer shrink-0"
            >
              {isRedeemingPromo ? 'Applying...' : 'Apply'}
            </button>
          </div>

          {appliedCoupon && (
            <div className="p-2 bg-emerald-500/10 border border-emerald-500/25 rounded-xl text-[10.5px] text-emerald-300 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  Coupon <strong>{appliedCoupon}</strong> ({couponDiscountPercent}% off)
                </span>
              </span>
              <button
                onClick={() => {
                  setAppliedCoupon(null);
                  setCouponDiscountPercent(0);
                }}
                className="underline cursor-pointer"
              >
                Remove
              </button>
            </div>
          )}

          {/* Plan Cards */}
          <div className="flex flex-col gap-2">
            {plans.map((p) => {
              const isCurrent = subscription?.plan_id === p.id;
              const planTier = getPlanTier(p.id);
              const basePrice = p.price / 100;
              const discountedPrice =
                couponDiscountPercent > 0 && p.price > 0
                  ? Math.round(basePrice * (1 - couponDiscountPercent / 100))
                  : basePrice;

              return (
                <div
                  key={p.id}
                  className={`fa-card p-3 flex flex-col gap-2 ${
                    isCurrent ? 'border-indigo-500/50' : ''
                  }`}
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-slate-100 text-xs">{p.name}</span>
                        {isCurrent && (
                          <span className="px-1.5 py-0.5 rounded-md text-[9.5px] font-semibold bg-indigo-500/15 text-indigo-300">
                            Current
                          </span>
                        )}
                      </div>
                      <span className="text-[10.5px] text-slate-400 block mt-0.5 leading-snug">
                        {p.description}
                      </span>
                    </div>

                    <div className="text-right shrink-0 ml-2 tabular-nums">
                      <span className="text-sm font-semibold text-slate-100">
                        {p.price === 0 ? 'Free' : `₹${discountedPrice}`}
                      </span>
                      {p.price > 0 && (
                        <span className="text-[9.5px] text-slate-400 block">
                          /{p.billing_interval || 'day'}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 text-[10.5px] text-slate-400 pt-1.5 border-t border-slate-800 tabular-nums">
                    <span>✓ {p.ai_usage_limit} req/day</span>
                    <span>✓ {p.device_limit} device</span>
                    <span>✓ {p.concurrent_session_limit} session</span>
                  </div>

                  <div>
                    {isAdmin ? (
                      <div className="w-full py-1.5 bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Included with Admin Pass</span>
                      </div>
                    ) : isCurrent ? (
                      <div className="w-full py-1.5 bg-indigo-500/12 border border-indigo-500/25 text-indigo-300 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Active plan</span>
                      </div>
                    ) : p.price === 0 || p.id === 'FREE' || planTier === 0 ? (
                      <div className="w-full py-1.5 fa-well text-slate-400 text-xs font-medium flex items-center justify-center">
                        <span>{userTier > 0 ? 'Included Baseline' : 'Current Plan'}</span>
                      </div>
                    ) : userTier >= planTier ? (
                      <div className="w-full py-1.5 fa-well text-slate-400 text-xs font-medium flex items-center justify-center">
                        <span>Included with your Plan</span>
                      </div>
                    ) : (
                      <button
                        onClick={() => handleUpgradePlan(p)}
                        disabled={checkoutLoading === p.id}
                        className="fa-btn-primary w-full py-1.5 disabled:opacity-45 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        {checkoutLoading === p.id ? (
                          <>
                            <RefreshCw className="w-3 h-3 animate-spin" />
                            <span>Opening checkout...</span>
                          </>
                        ) : (
                          <>
                            <Zap className="w-3 h-3" />
                            <span>Upgrade to {p.name}</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Billing History */}
          <div className="pt-2 border-t border-slate-800 flex flex-col gap-2">
            <div className="flex items-center gap-1.5 text-slate-200 font-semibold text-xs">
              <CreditCard className="w-3.5 h-3.5 text-indigo-400" />
              <span>Billing History</span>
            </div>

            {payments.length === 0 ? (
              <div className="fa-well p-3 text-center text-slate-400 text-xs">
                No past transactions.
              </div>
            ) : (
              payments.map((p) => (
                <div key={p.id} className="fa-card p-2.5 flex items-center justify-between">
                  <div>
                    <span className="font-semibold text-slate-100 block text-xs tabular-nums">
                      ₹{p.amount / 100} ({p.currency})
                    </span>
                    <span className="text-[10px] text-slate-400 block truncate max-w-[150px] font-mono">
                      {p.provider_order_id}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-500/15 text-emerald-300">
                      {p.payment_status}
                    </span>
                    <span className="text-[10px] text-slate-400 block mt-0.5 tabular-nums">
                      {new Date(p.created_at).toLocaleDateString()}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 4: DEVICES & SECURITY */}
      {activeTab === 'security' && (
        <div className="flex flex-col gap-2.5 pb-4">
          <div className="fa-card p-2.5 text-[10.5px] text-slate-400 flex items-start gap-2">
            <Info className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5" />
            <span className="leading-snug">
              Devices are bound to your pass. Revoking a device frees up its slot immediately.
            </span>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-slate-200 px-0.5">
              <span className="font-semibold text-xs flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5 text-indigo-400" />
                <span>Registered Devices</span>
              </span>
              <span className="text-[10.5px] text-slate-400 tabular-nums">
                {devices.length} / {isAdmin ? '∞' : (subscription?.device_limit || 1)}
              </span>
            </div>

            {devices.map((d) => {
              const isCurrentDevice = Boolean(currentDeviceId && d.device_id === currentDeviceId);

              return (
                <div
                  key={d.id}
                  className={`fa-card p-2.5 flex flex-col gap-1.5 ${
                    isCurrentDevice ? 'border-emerald-500/35' : ''
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className={`w-7 h-7 rounded-[9px] flex items-center justify-center shrink-0 ${
                          isCurrentDevice
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'fa-well text-slate-300'
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                      </div>

                      {editingDevice?.id === d.id ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            value={editingDevice.name}
                            onChange={(e) => setEditingDevice({ ...editingDevice, name: e.target.value })}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveDeviceName();
                              if (e.key === 'Escape') setEditingDevice(null);
                            }}
                            className="fa-input px-2 py-0.5 text-xs"
                            autoFocus
                          />
                          <button
                            onClick={handleSaveDeviceName}
                            disabled={actionLoading}
                            className="text-indigo-400 text-[10.5px] font-medium hover:underline cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            onClick={() => setEditingDevice(null)}
                            className="text-slate-400 text-[10.5px] hover:underline cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-semibold text-slate-100 text-xs truncate">
                            {d.device_name}
                          </span>
                          {isCurrentDevice && (
                            <span className="px-1.5 py-0.5 rounded-md text-[9.5px] font-medium bg-emerald-500/15 text-emerald-300 shrink-0">
                              This device
                            </span>
                          )}
                          <button
                            onClick={() =>
                              setEditingDevice({ id: d.id, device_id: d.device_id, name: d.device_name })
                            }
                            className="fa-icon-btn p-1 cursor-pointer shrink-0"
                            title="Rename device"
                          >
                            <Edit2 className="w-2.5 h-2.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    <button
                      onClick={() => handleRevokeDevice(d.device_id)}
                      disabled={actionLoading}
                      className="fa-btn-secondary px-2 py-1 text-[10.5px] font-medium hover:text-rose-400 cursor-pointer flex items-center gap-1 shrink-0 ml-2"
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                      <span>Revoke</span>
                    </button>
                  </div>

                  <div className="text-[10px] text-slate-400 pl-9 tabular-nums">
                    {d.browser_name} • Last seen {new Date(d.last_seen_at).toLocaleDateString()}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-col gap-2 pt-2 border-t border-slate-800">
            <div className="flex items-center justify-between text-slate-200 px-0.5">
              <span className="font-semibold text-xs flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-indigo-400" />
                <span>Active Sessions</span>
              </span>
              {sessions.length > 1 && (
                <button
                  onClick={handleTerminateOtherSessions}
                  className="text-rose-400 hover:text-rose-300 text-[10.5px] font-medium hover:underline cursor-pointer"
                >
                  Terminate others
                </button>
              )}
            </div>

            {sessions.map((s) => (
              <div key={s.id} className="fa-card p-2.5 flex items-center justify-between">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-[9px] fa-well flex items-center justify-center shrink-0">
                    <Layers className="w-3.5 h-3.5 text-slate-300" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-slate-100 text-xs truncate">
                        {s.device_name || 'Chrome Browser'}
                      </span>
                      {s.is_current && (
                        <span className="px-1.5 py-0.5 bg-emerald-500/15 text-emerald-300 rounded text-[9.5px] font-semibold shrink-0">
                          Current
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-400 block tabular-nums">
                      Active: {new Date(s.last_seen_at).toLocaleTimeString()}
                    </span>
                  </div>
                </div>

                {!s.is_current && (
                  <button
                    onClick={() => handleTerminateSession(s.id)}
                    disabled={actionLoading}
                    className="px-2 py-1 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 border border-rose-500/25 rounded-lg text-[10.5px] font-medium transition-colors cursor-pointer shrink-0 ml-2"
                  >
                    Terminate
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: SUPPORT & FEEDBACK */}
      {activeTab === 'support' && (
        <div className="fa-card p-3 flex flex-col gap-3 pb-4">
          <div role="tablist" aria-label="Support options" className="fa-segment-track flex items-center gap-1 text-xs">
            <button
              role="tab"
              aria-selected={supportSubTab === 'feedback'}
              onClick={() => setSupportSubTab('feedback')}
              className={`fa-segment-pill flex-1 py-1.5 px-2 font-medium text-[11px] cursor-pointer flex items-center justify-center gap-1.5 ${
                supportSubTab === 'feedback'
                  ? 'fa-segment-pill-active font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Feedback</span>
            </button>
            <button
              role="tab"
              aria-selected={supportSubTab === 'tickets'}
              onClick={() => setSupportSubTab('tickets')}
              className={`fa-segment-pill flex-1 py-1.5 px-2 font-medium text-[11px] cursor-pointer flex items-center justify-center gap-1.5 ${
                supportSubTab === 'tickets'
                  ? 'fa-segment-pill-active font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <LifeBuoy className="w-3.5 h-3.5" />
              <span>Tickets ({tickets.length})</span>
            </button>
          </div>

          {supportSubTab === 'feedback' && (
            <div className="flex flex-col gap-3">
              <div className="fa-well p-3 flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-100 text-xs">Share Feedback</span>
                  <span className="text-[10.5px] text-amber-400 font-medium">
                    {SCORE_LABELS[hoverScore || feedbackScore] || 'Good'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <select
                    value={feedbackCategory}
                    onChange={(e: any) => setFeedbackCategory(e.target.value)}
                    className="fa-input p-1.5 text-xs cursor-pointer"
                  >
                    <option value="suggestion">Suggestion</option>
                    <option value="bug_report">Bug Report</option>
                    <option value="usability">Usability</option>
                    <option value="ai_quality">AI Quality</option>
                    <option value="general">General</option>
                  </select>

                  <div
                    className="flex items-center gap-1 cursor-pointer"
                    onMouseLeave={() => setHoverScore(null)}
                  >
                    {[1, 2, 3, 4, 5].map((star) => {
                      const active = (hoverScore || feedbackScore) >= star;
                      return (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setFeedbackScore(star)}
                          onMouseEnter={() => setHoverScore(star)}
                          className="p-0.5 hover:scale-110 transition-transform cursor-pointer"
                          title={`Rate ${star} / 5`}
                        >
                          <Star
                            className={`w-4 h-4 transition-colors ${
                              active ? 'text-amber-400 fill-amber-400' : 'text-slate-500 hover:text-amber-400/60'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                <input
                  type="text"
                  placeholder="Summary..."
                  value={feedbackTitle}
                  onChange={(e) => setFeedbackTitle(e.target.value)}
                  className="fa-input px-2.5 py-1.5 text-xs"
                />
                <textarea
                  placeholder="How can we make FastAC better?"
                  value={feedbackDesc}
                  onChange={(e) => setFeedbackDesc(e.target.value)}
                  rows={2}
                  className="fa-input p-2 text-xs resize-none"
                />
                <button
                  disabled={submittingFeedback}
                  onClick={async () => {
                    if (feedbackTitle.length < 3 || feedbackDesc.length < 10) {
                      onNotify?.('Title min 3 chars, description min 10 chars', true);
                      return;
                    }
                    setSubmittingFeedback(true);
                    try {
                      await FeedbackSupportService.submitFeedback({
                        category: feedbackCategory,
                        title: feedbackTitle,
                        description: feedbackDesc,
                        satisfaction_score: feedbackScore,
                      });
                      onNotify?.('Feedback submitted — thank you!', false);
                      setFeedbackTitle('');
                      setFeedbackDesc('');
                    } catch (err: any) {
                      onNotify?.(err.message || 'Failed to submit feedback', true);
                    } finally {
                      setSubmittingFeedback(false);
                    }
                  }}
                  className="fa-btn-primary py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
                >
                  {submittingFeedback ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                  <span>{submittingFeedback ? 'Sending...' : 'Submit Feedback'}</span>
                </button>
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="font-semibold text-slate-200 text-xs">Community Proposals</span>
                <button
                  onClick={() => setShowNewFrForm(!showNewFrForm)}
                  className="text-indigo-400 hover:text-indigo-300 flex items-center gap-1 text-[11px] font-medium cursor-pointer"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span>{showNewFrForm ? 'Cancel' : 'Propose Feature'}</span>
                </button>
              </div>

              {showNewFrForm && (
                <div className="p-3 bg-indigo-500/10 border border-indigo-500/25 rounded-xl flex flex-col gap-2">
                  <input
                    type="text"
                    placeholder="Feature title..."
                    value={newFrTitle}
                    onChange={(e) => setNewFrTitle(e.target.value)}
                    className="fa-input px-2.5 py-1.5 text-xs"
                  />
                  <select
                    value={newFrCategory}
                    onChange={(e) => setNewFrCategory(e.target.value)}
                    className="fa-input p-1.5 text-xs cursor-pointer"
                  >
                    <option value="ai_features">AI Autopilot & Code Generation</option>
                    <option value="editor_integration">Editor Integration & Clipboard</option>
                    <option value="project_intelligence">Multi-File Architecture</option>
                    <option value="ui_ux">UI & Themes</option>
                    <option value="performance">Speed & Latency</option>
                    <option value="other">Other</option>
                  </select>
                  <textarea
                    placeholder="Describe how this streamlines your workflow..."
                    value={newFrDesc}
                    onChange={(e) => setNewFrDesc(e.target.value)}
                    rows={2}
                    className="fa-input p-2 text-xs resize-none"
                  />
                  <button
                    disabled={submittingFr}
                    onClick={async () => {
                      if (newFrTitle.length < 5 || newFrDesc.length < 15) {
                        onNotify?.('Title min 5 chars, description min 15 chars', true);
                        return;
                      }
                      setSubmittingFr(true);
                      try {
                        await FeedbackSupportService.createFeatureRequest({
                          title: newFrTitle,
                          description: newFrDesc,
                          category: newFrCategory,
                        });
                        onNotify?.('Feature proposal published', false);
                        setNewFrTitle('');
                        setNewFrDesc('');
                        setShowNewFrForm(false);
                        const updated = await FeedbackSupportService.listFeatureRequests();
                        setFeatureRequests(updated);
                      } catch (err: any) {
                        onNotify?.(err.message || 'Failed to publish proposal', true);
                      } finally {
                        setSubmittingFr(false);
                      }
                    }}
                    className="fa-btn-primary py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{submittingFr ? 'Publishing...' : 'Publish Proposal'}</span>
                  </button>
                </div>
              )}

              <div className="flex flex-col gap-2">
                {featureRequests.map((fr) => (
                  <div key={fr.id} className="fa-well p-2.5 flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-slate-100 text-xs">{fr.title}</span>
                        <span className="px-1.5 py-0.5 bg-slate-800/80 text-slate-400 rounded text-[9.5px] font-medium">
                          {fr.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">{fr.description}</p>
                    </div>

                    <button
                      onClick={async () => {
                        try {
                          if (fr.has_voted) {
                            await FeedbackSupportService.unvoteFeatureRequest(fr.id);
                          } else {
                            await FeedbackSupportService.voteFeatureRequest(fr.id);
                          }
                          const updated = await FeedbackSupportService.listFeatureRequests();
                          setFeatureRequests(updated);
                        } catch (err: any) {
                          onNotify?.(err.message || 'Vote update failed', true);
                        }
                      }}
                      className={`px-2 py-1.5 rounded-lg flex items-center gap-1 font-semibold text-xs transition-colors cursor-pointer shrink-0 tabular-nums ${
                        fr.has_voted ? 'fa-btn-primary' : 'fa-btn-secondary'
                      }`}
                    >
                      <ThumbsUp className="w-3 h-3" />
                      <span>{fr.vote_count}</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {supportSubTab === 'tickets' && (
            <div className="flex flex-col gap-2.5">
              {!selectedUserTicket ? (
                <>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200 text-xs">Support Tickets</span>
                    <button
                      onClick={() => setShowNewTicketForm(!showNewTicketForm)}
                      className="text-indigo-400 hover:text-indigo-300 flex items-center gap-1 text-[11px] font-medium cursor-pointer"
                    >
                      <PlusCircle className="w-3.5 h-3.5" />
                      <span>{showNewTicketForm ? 'Cancel' : 'New Ticket'}</span>
                    </button>
                  </div>

                  {showNewTicketForm && (
                    <div className="fa-well p-3 flex flex-col gap-2">
                      <input
                        type="text"
                        placeholder="Subject..."
                        value={ticketSubject}
                        onChange={(e) => setTicketSubject(e.target.value)}
                        className="fa-input px-2.5 py-1.5 text-xs"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={ticketCategory}
                          onChange={(e) => setTicketCategory(e.target.value)}
                          className="fa-input p-1.5 text-xs cursor-pointer"
                        >
                          <option value="account_access">Account Access</option>
                          <option value="billing_payment">Billing & Payment</option>
                          <option value="ai_functionality">AI Generation</option>
                          <option value="editor_integration">Editor Integration</option>
                          <option value="bug_report">Bug Report</option>
                          <option value="general_support">General Support</option>
                        </select>
                        <select
                          value={ticketPriority}
                          onChange={(e: any) => setTicketPriority(e.target.value)}
                          className="fa-input p-1.5 text-xs cursor-pointer"
                        >
                          <option value="LOW">Low</option>
                          <option value="NORMAL">Normal</option>
                          <option value="HIGH">High</option>
                          <option value="URGENT">Urgent</option>
                        </select>
                      </div>
                      <textarea
                        placeholder="Describe the issue..."
                        value={ticketMessage}
                        onChange={(e) => setTicketMessage(e.target.value)}
                        rows={2}
                        className="fa-input p-2 text-xs resize-none"
                      />
                      <button
                        disabled={submittingTicket}
                        onClick={async () => {
                          if (ticketSubject.length < 5 || ticketMessage.length < 10) {
                            onNotify?.('Subject min 5 chars, message min 10 chars', true);
                            return;
                          }
                          setSubmittingTicket(true);
                          try {
                            const newT = await FeedbackSupportService.createTicket({
                              subject: ticketSubject,
                              category: ticketCategory,
                              priority: ticketPriority,
                              initial_message: ticketMessage,
                            });
                            onNotify?.('Support ticket created', false);
                            setTicketSubject('');
                            setTicketMessage('');
                            setShowNewTicketForm(false);
                            const updated = await FeedbackSupportService.listMyTickets();
                            setTickets(updated);
                            setSelectedUserTicket(newT);
                          } catch (err: any) {
                            onNotify?.(err.message || 'Failed to create ticket', true);
                          } finally {
                            setSubmittingTicket(false);
                          }
                        }}
                        className="fa-btn-primary py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
                      >
                        <Send className="w-3 h-3" />
                        <span>{submittingTicket ? 'Submitting...' : 'Submit Ticket'}</span>
                      </button>
                    </div>
                  )}

                  <div className="flex flex-col gap-2">
                    {tickets.length === 0 ? (
                      <div className="p-4 text-center text-slate-400 text-xs">
                        You have no active support tickets.
                      </div>
                    ) : (
                      tickets.map((t) => (
                        <div
                          key={t.id}
                          onClick={async () => {
                            const full = await FeedbackSupportService.getTicketDetails(t.id);
                            setSelectedUserTicket(full);
                          }}
                          className="fa-well p-2.5 hover:border-slate-700 cursor-pointer flex items-center justify-between transition-colors"
                        >
                          <div>
                            <span className="font-semibold text-slate-100 block text-xs">{t.subject}</span>
                            <span className="text-[10px] text-slate-400 block tabular-nums">
                              {t.priority} • {new Date(t.created_at).toLocaleDateString()}
                            </span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-medium ${
                              t.status === 'OPEN'
                                ? 'bg-amber-500/15 text-amber-300'
                                : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            {t.status.charAt(0).toUpperCase() + t.status.slice(1).toLowerCase()}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </>
              ) : (
                <div className="flex flex-col gap-2.5">
                  <button
                    onClick={() => setSelectedUserTicket(null)}
                    className="text-indigo-400 hover:text-indigo-300 text-xs flex items-center gap-1 self-start font-medium cursor-pointer"
                  >
                    ← Back to tickets
                  </button>

                  <div className="fa-well p-2.5">
                    <span className="font-semibold text-slate-100 text-xs block">
                      {selectedUserTicket.subject}
                    </span>
                    <span className="text-[10px] text-slate-400 block mt-0.5">
                      Status: <strong className="text-slate-200">{selectedUserTicket.status}</strong> •{' '}
                      {selectedUserTicket.priority}
                    </span>
                  </div>

                  <div className="flex flex-col gap-2 max-h-48 overflow-y-auto pr-1">
                    {selectedUserTicket.messages?.map((m) => (
                      <div
                        key={m.id}
                        className={`p-2.5 rounded-xl border ${
                          (m.sender_role || '').toUpperCase() === 'USER'
                            ? 'fa-well text-slate-200 self-end ml-4'
                            : 'bg-indigo-500/10 border-indigo-500/25 text-slate-100 self-start mr-4'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px] mb-1">
                          <span className="font-semibold">
                            {(m.sender_role || '').toUpperCase() === 'USER' ? 'You' : 'FastAC Support'}
                          </span>
                          <span className="text-slate-400 tabular-nums">
                            {new Date(m.created_at).toLocaleTimeString()}
                          </span>
                        </div>
                        <p className="text-xs whitespace-pre-wrap">{m.message_text}</p>
                      </div>
                    ))}
                  </div>

                  <div className="flex gap-1.5 pt-2 border-t border-slate-800">
                    <input
                      type="text"
                      placeholder="Reply to support..."
                      value={userReplyText}
                      onChange={(e) => setUserReplyText(e.target.value)}
                      className="fa-input flex-1 px-3 py-1.5 text-xs"
                    />
                    <button
                      disabled={sendingReply || !userReplyText.trim()}
                      onClick={async () => {
                        if (!userReplyText.trim()) return;
                        setSendingReply(true);
                        try {
                          await FeedbackSupportService.replyToTicket(selectedUserTicket.id, userReplyText);
                          setUserReplyText('');
                          const updated = await FeedbackSupportService.getTicketDetails(selectedUserTicket.id);
                          setSelectedUserTicket(updated);
                        } catch (err: any) {
                          onNotify?.(err.message || 'Failed to send reply', true);
                        } finally {
                          setSendingReply(false);
                        }
                      }}
                      className="fa-btn-primary px-3 py-1.5 font-semibold cursor-pointer disabled:opacity-45"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Non-Blocking In-App Confirmation Modal */}
      <ConfirmationModal
        isOpen={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || ''}
        message={pendingConfirm?.message || ''}
        confirmLabel={pendingConfirm?.confirmLabel || 'Confirm'}
        onConfirm={() => {
          pendingConfirm?.onConfirm();
        }}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  );
};
