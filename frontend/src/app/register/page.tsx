import { AuthScreen } from "@/components/auth-screen";

export const metadata = {
  title: "Create account",
  referrer: "strict-origin-when-cross-origin" as const,
  robots: { index: false, follow: false },
};

export default function Page() {
  return <AuthScreen mode="register" />;
}
