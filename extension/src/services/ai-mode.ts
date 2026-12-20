import type { SubscriptionSummary, UserProfile } from '../types/auth';
import type { AIMode, UserSettings } from './storage';

export const FREE_PROVIDER = 'openrouter';
export const FREE_MODEL = 'openrouter/free';

export interface AccountEntitlements {
  isAdmin: boolean;
  isPaid: boolean;
  hasCloudAccess: boolean;
  hasByok: boolean;
  subscriptionLoaded: boolean;
}

export interface ReconcileResult {
  patch: Partial<UserSettings> | null;
  entitlements: AccountEntitlements;
}

export function getAccountEntitlements(
  user: UserProfile | null | undefined,
  subscription: SubscriptionSummary | null | undefined
): AccountEntitlements {
  const isAdmin = (user?.role || '').toUpperCase() === 'ADMIN';
  const subscriptionLoaded = subscription !== null && subscription !== undefined;
  const planId = (subscription?.plan_id || '').toUpperCase();
  const status = (subscription?.status || '').toUpperCase();
  const isActive = !status || status === 'ACTIVE';
  const isPaid =
    !isAdmin &&
    subscriptionLoaded &&
    isActive &&
    planId !== '' &&
    planId !== 'FREE' &&
    planId !== 'FREE_TIER';
  const hasCloudAccess = isAdmin || isPaid;
  const hasByok =
    isAdmin ||
    (isPaid &&
      (planId === 'PLAN_AUTOPILOT_PASS' ||
        (Array.isArray(subscription?.entitlements) && subscription.entitlements.includes('byok'))));

  return { isAdmin, isPaid, hasCloudAccess, hasByok, subscriptionLoaded };
}

export function resetAiModeFields(): Pick<
  UserSettings,
  'aiMode' | 'activeProvider' | 'selectedModel' | 'aiModeOwnerUserId' | 'aiModeExplicit'
> {
  return {
    aiMode: 'free',
    activeProvider: FREE_PROVIDER,
    selectedModel: FREE_MODEL,
    aiModeOwnerUserId: undefined,
    aiModeExplicit: false,
  };
}

function makePatchIfChanged(
  current: Pick<UserSettings, 'aiMode' | 'activeProvider' | 'selectedModel' | 'aiModeOwnerUserId' | 'aiModeExplicit'>,
  next: Partial<UserSettings>
): Partial<UserSettings> | null {
  const changed = (Object.keys(next) as (keyof UserSettings)[]).some(
    (key) => current[key as keyof typeof current] !== next[key]
  );
  return changed ? next : null;
}

/**
 * Computes the settings patch needed so entitlement drives the default AI mode
 * while preserving an explicit choice made by the same user (when still entitled).
 */
export function resolveAiModeForAccount(
  current: Pick<UserSettings, 'aiMode' | 'activeProvider' | 'selectedModel' | 'aiModeOwnerUserId' | 'aiModeExplicit'>,
  user: UserProfile | null | undefined,
  subscription: SubscriptionSummary | null | undefined
): ReconcileResult {
  const entitlements = getAccountEntitlements(user, subscription);

  if (!user?.id) {
    const target = resetAiModeFields();
    return { patch: makePatchIfChanged(current, target), entitlements };
  }

  // Wait for subscription before deciding for non-admins (fail-closed on transient fetch failure).
  if (!entitlements.isAdmin && !entitlements.subscriptionLoaded) {
    return { patch: null, entitlements };
  }

  const ownedByUser = current.aiModeOwnerUserId === user.id;
  const isExplicitForUser = ownedByUser && current.aiModeExplicit === true;
  const mode: AIMode = current.aiMode;

  if (!entitlements.hasCloudAccess) {
    // Free tier (or expired paid plan): enforce free mode; keep explicit free model choice for this user.
    const next: Partial<UserSettings> = {
      aiMode: 'free',
      activeProvider: FREE_PROVIDER,
      aiModeOwnerUserId: user.id,
      aiModeExplicit: isExplicitForUser && mode === 'free',
    };
    if (!isExplicitForUser || mode !== 'free' || !current.selectedModel) {
      next.selectedModel = FREE_MODEL;
    }
    return { patch: makePatchIfChanged(current, next), entitlements };
  }

  // Admin or active paid user.
  if (isExplicitForUser) {
    if (mode === 'byok' && !entitlements.hasByok) {
      return {
        patch: makePatchIfChanged(current, {
          aiMode: 'managed',
          aiModeOwnerUserId: user.id,
          aiModeExplicit: false,
        }),
        entitlements,
      };
    }
    return { patch: null, entitlements };
  }

  // Default to managed cloud for admins and active paid subscribers.
  return {
    patch: makePatchIfChanged(current, {
      aiMode: 'managed',
      aiModeOwnerUserId: user.id,
      aiModeExplicit: false,
    }),
    entitlements,
  };
}
