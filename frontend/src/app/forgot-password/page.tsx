import { AuthScreen } from "@/components/auth-screen";

export const metadata = {
  title: "Forgot password",
  referrer: "no-referrer" as const,
  robots: { index: false, follow: false },
};

export default function Page() {
  return <AuthScreen mode="forgot-password" />;
}
