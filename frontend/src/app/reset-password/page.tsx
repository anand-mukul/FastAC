import { AuthScreen } from "@/components/auth-screen";

export const metadata = {
  title: "Reset password",
  referrer: "no-referrer" as const,
  robots: { index: false, follow: false },
};

export default function Page() {
  return <AuthScreen mode="reset-password" />;
}
