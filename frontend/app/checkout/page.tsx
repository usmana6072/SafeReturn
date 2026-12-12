import { CheckoutPage } from "../../components/checkout-page";

export const metadata = { title: "Checkout | SafeReturn", robots: { index: false, follow: false } };

export default function Checkout({ searchParams }: { searchParams: Promise<{ orderId?: string | string[] }> }) {
  return <CheckoutPage searchParams={searchParams} context="public" />;
}
