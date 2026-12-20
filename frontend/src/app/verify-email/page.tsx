import { AuthScreen } from "@/components/auth-screen";

export const metadata = {
  title: "Verify email",
  referrer: "no-referrer" as const,
  robots: { index: false, follow: false },
};

export default function Page() {
  return <AuthScreen mode="verify-email" />;
}
