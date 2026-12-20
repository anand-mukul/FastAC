import { AuthScreen } from "@/components/auth-screen";

export const metadata = {
  title: "Sign in",
  referrer: "strict-origin-when-cross-origin" as const,
  robots: { index: false, follow: false },
};

export default function Page() {
  return <AuthScreen mode="login" />;
}
