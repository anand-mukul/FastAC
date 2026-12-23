import type { SubscriptionSummary, UserProfile } from '../types/auth';
import type { UserSettings } from './storage';

export interface AccountEntitlements {
  isAdmin: boolean;
  isPaid: boolean;
  hasCloudAccess: boolean;
  subscriptionLoaded: boolean;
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
  return { isAdmin, isPaid, hasCloudAccess: isAdmin || isPaid, subscriptionLoaded };
}

export function resetAiModeFields(): Pick<
  UserSettings,
  'aiMode' | 'activeProvider' | 'selectedModel' | 'aiModeOwnerUserId' | 'aiModeExplicit'
> {
  return {
    aiMode: 'managed',
    activeProvider: 'deepseek',
    selectedModel: 'deepseek-flash',
    aiModeOwnerUserId: undefined,
    aiModeExplicit: false,
  };
}

export function resolveAiModeForAccount(
  _current: Pick<UserSettings, 'aiMode' | 'activeProvider' | 'selectedModel' | 'aiModeOwnerUserId' | 'aiModeExplicit'>,
  user: UserProfile | null | undefined,
  subscription: SubscriptionSummary | null | undefined
): { patch: Partial<UserSettings> | null; entitlements: AccountEntitlements } {
  const entitlements = getAccountEntitlements(user, subscription);
  return { patch: null, entitlements };
}
